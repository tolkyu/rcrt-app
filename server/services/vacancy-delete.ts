import {
  idempotencyKeySchema,
  IDEMPOTENCY_TTL_MS,
} from '../../lib/idempotency';
import type {
  DeleteVacancyInput,
  VacancyDeletePreview,
} from '../../lib/schemas/vacancy-delete';
import { writeAudit } from '../audit';
import { hasAnyGrant, requirePermission } from '../authz/can';
import {
  applicationReadWhere,
  applicationWriteWhere,
  candidateReadWhere,
} from '../authz/candidate-scope';
import type { AuthContext } from '../authz/context';
import {
  isDraftLike,
  mayDeleteVacancy,
  type DeletableVacancy,
} from '../authz/vacancy-delete';
import {
  findVisibleVacancyOrThrow,
  vacancyReadWhere,
} from '../authz/vacancy-scope';
import {
  loadAuthContext,
  type RequestContext,
} from '../context/request-context';
import { ACTIVE_APPLICATION_STAGES } from '../../lib/candidate-options';
import { rateLimitSecret } from '../config/runtime';
import type { DbExecutor } from '../db';
import { rejectReasonRefusal } from '../domain/pipeline/close-application';
import { planVacancyDelete } from '../domain/vacancy-delete/plan';
import { appendEvent } from '../events';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthenticatedError,
  ValidationError,
} from '../http/errors';
import { uuidOf } from '../http/params';
import {
  findOfferedRejectionReason,
  listOfferedRejectionReasons,
} from '../repositories/application';
import { claimIdempotencyKey } from '../repositories/idempotency';
import { updateVacancy } from '../repositories/vacancy';
import {
  findMaxStageRank,
  findVacancyForDelete,
  findVacancyDeleteReplay,
  hasApplicationPastNew,
  listRetainedCandidateIds,
  lockCandidatesInOrder,
  lockRetainedApplications,
  readDeleteSnapshot,
} from '../repositories/vacancy-delete';
import { requestHash } from '../security/idempotency';
import {
  matchesDeleteBaseline,
  sealDeleteBaseline,
} from '../security/vacancy-delete-baseline';
import { writeApplicationClose } from './shared/application-close-write';
import { lockAuthors } from './shared/lock-authors';
import { consumeVacancyWriteLimit } from './vacancy';

const OPERATION = 'vacancy.delete';
const DELETE_REASON = 'vacancy_deleted';

function admit(ctx: RequestContext) {
  requirePermission(ctx.auth, 'vacancy.read');
  if (!hasAnyGrant(ctx.auth, 'vacancy.delete')) throw new ForbiddenError();
}

function admitCurrent(ctx: RequestContext) {
  requirePermission(ctx.auth, 'vacancy.read');
  if (ctx.auth.mfaWithheld.has('vacancy.delete'))
    requirePermission(ctx.auth, 'vacancy.delete');
  admit(ctx);
}

async function assertMayDelete(
  db: DbExecutor,
  auth: AuthContext,
  row: DeletableVacancy,
) {
  if (!mayDeleteVacancy(auth, row, await findMaxStageRank(db, row.id)))
    throw new ForbiddenError();
  if (isDraftLike(row)) throw new ConflictError('VACANCY_IS_DRAFT');
}

const activeStages: ReadonlySet<string> = new Set(ACTIVE_APPLICATION_STAGES);

const accessOf = (auth: AuthContext) => ({
  read: applicationReadWhere(auth),
  write: applicationWriteWhere(auth, 'application.reject.recruiting'),
  candidateRead: candidateReadWhere(auth),
});

export async function previewVacancyDelete(
  ctx: RequestContext,
  rawId: string,
): Promise<VacancyDeletePreview> {
  admit(ctx);
  const id = uuidOf(rawId);
  if (!id) throw new NotFoundError();
  const row = await findVisibleVacancyOrThrow(ctx.auth, (scope) =>
    findVacancyForDelete(ctx.db, scope, id, false),
  );
  await assertMayDelete(ctx.db, ctx.auth, row);
  const [retained, rejectionReasons] = await Promise.all([
    readDeleteSnapshot(ctx.db, id, accessOf(ctx.auth)),
    listOfferedRejectionReasons(ctx.db),
  ]);
  if (retained.some(({ pastNew }) => pastNew))
    throw new ConflictError('VACANCY_HAS_ACTIVE_APPLICATIONS');
  return {
    vacancyVersion: row.version,
    baseline: sealDeleteBaseline(
      retained,
      { actorId: ctx.auth.userId, vacancyId: id },
      rateLimitSecret(),
    ),
    rejectionReasons,
    applications: retained
      .filter(({ stage, visible }) => stage === 'NEW' && visible)
      .map((item) => ({
        id: item.id,
        version: item.version,
        candidate: { id: item.candidateId, fullName: item.candidateName },
        owner: { id: item.ownerId, fullName: item.ownerName },
        decidable: item.decidable,
      })),
  };
}

async function reasonRefusals(
  db: DbExecutor,
  body: DeleteVacancyInput,
): Promise<ValidationError | null> {
  const errors: { path: string; code: string }[] = [];
  const known = new Map<
    string,
    Awaited<ReturnType<typeof findOfferedRejectionReason>>
  >();
  for (const [index, item] of body.applications.entries()) {
    if (item.decision.action !== 'REJECT') continue;
    const { reasonCode, comment } = item.decision;
    if (!known.has(reasonCode))
      known.set(reasonCode, await findOfferedRejectionReason(db, reasonCode));
    const reason = known.get(reasonCode) ?? null;
    const refused = rejectReasonRefusal(
      {
        exists: reason !== null,
        active: reason?.isActive ?? false,
        requiresComment: reason?.requiresComment ?? false,
      },
      comment,
    );
    if (refused)
      errors.push({
        path: `body.applications.${index}.decision.${refused.path === 'body.reasonCode' ? 'reasonCode' : 'comment'}`,
        code: refused.code,
      });
  }
  return errors.length ? new ValidationError(errors) : null;
}

export async function deleteVacancy(
  request: RequestContext,
  rawId: string,
  body: DeleteVacancyInput,
  rawKey: string,
): Promise<{ id: string }> {
  admit(request);
  const id = uuidOf(rawId);
  if (!id) throw new NotFoundError();
  const key = idempotencyKeySchema.parse(rawKey);
  const hash = requestHash({ vacancyId: id, ...body });
  const refreshed = await loadAuthContext(
    request.db,
    request.identity,
    request.clock,
    { meta: { ...request, background: true } },
  );
  if (refreshed.userId !== request.auth.userId)
    throw new UnauthenticatedError();
  const ctx = { ...request, auth: refreshed };
  admitCurrent(ctx);
  const now = ctx.clock.now();
  await consumeVacancyWriteLimit(ctx);

  const attemptDelete = async (tx: DbExecutor) => {
    const claim = await claimIdempotencyKey(tx, {
      userId: ctx.auth.userId,
      operation: OPERATION,
      key,
      requestHash: hash,
      resourceId: id,
      now,
      expiredBefore: new Date(now.getTime() - IDEMPOTENCY_TTL_MS),
    });
    if (claim.replayed) {
      if (claim.requestHash !== hash)
        throw new ConflictError('IDEMPOTENCY_KEY_REUSED');
      const { auth } = await lockAuthors(ctx, tx, []);
      admitCurrent({ ...ctx, auth });
      if (claim.resourceId !== id) throw new NotFoundError();
      const stored = await findVacancyDeleteReplay(tx, {
        id,
        actorId: auth.userId,
        scope: vacancyReadWhere(auth),
      });
      if (!stored) throw new NotFoundError();
      await assertMayDelete(tx, auth, stored);
      return { id };
    }

    const { auth } = await lockAuthors(ctx, tx, []);
    admitCurrent({ ...ctx, auth });
    const writeContext = { ...ctx, auth };
    const readable = vacancyReadWhere(auth);
    const first = await findVisibleVacancyOrThrow(auth, (scope) =>
      findVacancyForDelete(tx, scope, id, false),
    );
    await assertMayDelete(tx, auth, first);
    if (
      body.applications.some(({ decision }) => decision.action === 'REJECT') &&
      !hasAnyGrant(auth, 'application.reject.recruiting')
    )
      throw new ForbiddenError();
    const invalid = await reasonRefusals(tx, body);
    if (invalid) throw invalid;

    const locked = new Set(
      await lockCandidatesInOrder(tx, await listRetainedCandidateIds(tx, id)),
    );
    const row = await findVacancyForDelete(tx, readable, id, true);
    if (!row) throw new NotFoundError();
    await assertMayDelete(tx, auth, row);
    const retained = await lockRetainedApplications(tx, id, accessOf(auth));
    if (retained.some(({ pastNew }) => pastNew))
      throw new ConflictError('VACANCY_HAS_ACTIVE_APPLICATIONS');
    if (
      retained.some(({ candidateId }) => !locked.has(candidateId)) ||
      !matchesDeleteBaseline(
        body.baseline,
        retained,
        { actorId: auth.userId, vacancyId: id },
        rateLimitSecret(),
      )
    )
      throw new ConflictError('STALE_STATE');

    const plan = planVacancyDelete(
      retained.filter(({ stage }) => activeStages.has(stage)),
      body,
    );
    if (plan.refusal) throw new ConflictError(plan.refusal);
    if (row.version !== body.expectedVersion)
      throw new ConflictError('STALE_STATE');

    for (const close of plan.closes)
      await writeApplicationClose(writeContext, tx, {
        id: close.applicationId,
        storedVersion: close.storedVersion,
        expectedVersion: close.storedVersion,
        stage: 'REJECTED',
        reasonCode: close.reasonCode,
        comment: close.comment,
        now,
      });

    const applied = await updateVacancy(
      tx,
      id,
      { status: row.status, version: row.version },
      {
        deletedAt: now,
        deletedBy: auth.userId,
        deleteReason: DELETE_REASON,
      },
      now,
    );
    if (!applied) throw new ConflictError('STALE_STATE');
    await appendEvent(tx, writeContext, {
      type: 'vacancy.deleted',
      subjectType: 'vacancy',
      subjectId: id,
      verticalId: row.verticalId,
      vacancyId: id,
      payload: {},
    });
    await writeAudit(tx, writeContext, {
      action: 'vacancy.deleted',
      entityType: 'vacancy',
      entityId: id,
      before: { status: row.status },
      after: { deleted: true },
    });
    return { id };
  };

  return ctx.db.transaction(attemptDelete);
}
