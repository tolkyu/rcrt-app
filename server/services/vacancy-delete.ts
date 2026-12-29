import { formatVacancyNumber } from '../../lib/schemas/vacancy';
import {
  idempotencyKeySchema,
  IDEMPOTENCY_TTL_MS,
} from '../../lib/idempotency';
import {
  VACANCY_DELETE_ACTIVE_MAX,
  type DeleteVacancyInput,
  type VacancyDeletePreview,
} from '../../lib/schemas/vacancy-delete';
import { writeAudit } from '../audit';
import { can, hasAnyGrant, requirePermission } from '../authz/can';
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
  vacancyWorkWhere,
} from '../authz/vacancy-scope';
import {
  loadAuthContext,
  type RequestContext,
} from '../context/request-context';
import { ACTIVE_APPLICATION_STAGES } from '../../lib/candidate-options';
import { rateLimitSecret } from '../config/runtime';
import type { DbExecutor } from '../db';
import { rejectReasonRefusal } from '../domain/pipeline/close-application';
import {
  planVacancyDelete,
  stageDeltas,
  type PlannedMove,
} from '../domain/vacancy-delete/plan';
import { appendEvent, emitChanges, type ChangeDraft } from '../events';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthenticatedError,
  ValidationError,
} from '../http/errors';
import { uuidOf } from '../http/params';
import {
  ActiveApplicationInGroupError,
  findOfferedRejectionReason,
  listOfferedRejectionReasons,
  moveApplicationRows,
  touchCandidateActivity,
} from '../repositories/application';
import { listPartStates } from '../repositories/bonus-part';
import { claimIdempotencyKey } from '../repositories/idempotency';
import { supersedePendingChange } from '../repositories/bonus';
import { updateVacancy } from '../repositories/vacancy';
import {
  findMaxStageRank,
  findVacancyForDelete,
  findVacancyDeleteReplay,
  listMoveTargets,
  listRetainedCandidateIds,
  lockCandidatesInOrder,
  lockMoveTarget,
  lockRetainedApplications,
  readDeleteSnapshot,
} from '../repositories/vacancy-delete';
import { applyStageDeltas } from '../repositories/vacancy-stage-count';
import { requestHash } from '../security/idempotency';
import {
  matchesDeleteBaseline,
  sealDeleteBaseline,
} from '../security/vacancy-delete-baseline';
import { preloadedLookup } from './shared/addressees';
import { writeApplicationClose } from './shared/application-close-write';
import { fixedBonusFor } from './shared/fixed-bonus';
import { lockAuthors } from './shared/lock-authors';
import { syncBonusParts } from './shared/sync-bonus-parts';
import { mayAddToVacancy, vacancyRef } from './shared/vacancy-add-access';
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

async function readMoveTargets(
  db: DbExecutor,
  auth: AuthContext,
  source: {
    readonly id: string;
    readonly verticalId: string;
    readonly positionId: string | null;
  },
): Promise<VacancyDeletePreview['moveTargets']> {
  if (!source.positionId) return [];
  const rows = await listMoveTargets(db, {
    scope: vacancyWorkWhere(auth),
    sourceId: source.id,
    positionId: source.positionId,
    verticalId: source.verticalId,
  });
  return rows
    .filter((row) => can(auth, 'application.create', vacancyRef(row)))
    .map((row) => ({
      id: row.id,
      number: formatVacancyNumber(row.number),
      title: row.title,
      teamLead:
        row.teamLeadId && row.teamLeadName !== null
          ? { id: row.teamLeadId, fullName: row.teamLeadName }
          : null,
    }));
}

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
  const [retained, rejectionReasons, moveTargets] = await Promise.all([
    readDeleteSnapshot(ctx.db, id, accessOf(ctx.auth)),
    listOfferedRejectionReasons(ctx.db),
    readMoveTargets(ctx.db, ctx.auth, row),
  ]);
  if (retained.some(({ pastInWork }) => pastInWork))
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
      .filter(({ stage, visible }) => activeStages.has(stage) && visible)
      .map((item) => ({
        id: item.id,
        version: item.version,
        candidate: { id: item.candidateId, fullName: item.candidateName },
        owner: { id: item.ownerId, fullName: item.ownerName },
        decidable: item.decidable,
      })),
    moveTargets,
  };
}

const moveTargetIds = (body: DeleteVacancyInput) =>
  body.applications.flatMap(({ decision }) =>
    decision.action === 'MOVE' ? [decision.targetVacancyId] : [],
  );

type MoveTarget = NonNullable<Awaited<ReturnType<typeof lockMoveTarget>>>;

async function lockVacancies(
  tx: DbExecutor,
  auth: AuthContext,
  sourceId: string,
  body: DeleteVacancyInput,
) {
  const readable = vacancyReadWhere(auth);
  const targets = new Map<string, MoveTarget>();
  let source: Awaited<ReturnType<typeof findVacancyForDelete>> = null;
  for (const vacancyId of [
    ...new Set([sourceId, ...moveTargetIds(body)]),
  ].sort()) {
    if (vacancyId === sourceId) {
      source = await findVacancyForDelete(tx, readable, sourceId, true);
      continue;
    }
    const target = await lockMoveTarget(tx, readable, vacancyId);
    if (target) targets.set(vacancyId, target);
  }
  return { source, targets };
}

async function assertMoveTargets(
  tx: DbExecutor,
  auth: AuthContext,
  source: NonNullable<Awaited<ReturnType<typeof findVacancyForDelete>>>,
  targets: ReadonlyMap<string, MoveTarget>,
  body: DeleteVacancyInput,
) {
  const errors = body.applications.flatMap(({ decision }, index) => {
    if (decision.action !== 'MOVE') return [];
    const path = `body.applications.${index}.decision.targetVacancyId`;
    if (decision.targetVacancyId === source.id)
      return [{ path, code: 'invalid_target' }];
    const target = targets.get(decision.targetVacancyId);
    if (!target) return [{ path, code: 'unknown_vacancy' }];
    return target.positionId !== source.positionId ||
      target.verticalId !== source.verticalId
      ? [{ path, code: 'invalid_target' }]
      : [];
  });
  if (errors.length) throw new ValidationError(errors);
  const chosen = [...targets.values()];
  if (chosen.some(({ deletedAt }) => deletedAt !== null))
    throw new ConflictError('VACANCY_NOT_OPEN');
  const workScope = vacancyWorkWhere(auth);
  for (const target of chosen)
    if (!(await mayAddToVacancy(tx, auth, target, workScope)))
      throw new ForbiddenError();
  if (chosen.some(({ status }) => status !== 'OPEN'))
    throw new ConflictError('VACANCY_NOT_OPEN');
}

async function writeMoves(
  ctx: RequestContext,
  tx: DbExecutor,
  input: {
    readonly sourceId: string;
    readonly moves: readonly PlannedMove[];
    readonly targets: ReadonlyMap<string, MoveTarget>;
    readonly previous: ReadonlyMap<
      string,
      { readonly teamLeadId: string | null; readonly version: number }
    >;
    readonly now: Date;
    readonly changes: ChangeDraft[];
  },
) {
  const byTarget = new Map<string, PlannedMove[]>();
  for (const move of input.moves)
    byTarget.set(move.targetVacancyId, [
      ...(byTarget.get(move.targetVacancyId) ?? []),
      move,
    ]);
  const parts = await listPartStates(
    tx,
    input.moves.map(({ applicationId }) => applicationId),
  );
  const withParts = new Set(parts.map(({ applicationId }) => applicationId));
  const keepingTerms = new Set(
    parts
      .filter(({ state }) => state === 'EARNED' || state === 'PAID')
      .map(({ applicationId }) => applicationId),
  );
  for (const [targetVacancyId, moves] of byTarget) {
    const { teamLeadId } = input.targets.get(targetVacancyId)!;
    const ids = moves.map(({ applicationId }) => applicationId);
    const moveRows = (
      chosen: readonly string[],
      bonus: Parameters<typeof moveApplicationRows>[1]['bonus'],
    ) =>
      moveApplicationRows(tx, {
        ids: chosen,
        vacancyId: targetVacancyId,
        teamLeadId,
        now: input.now,
        bonus,
      }).catch((error: unknown) => {
        if (error instanceof ActiveApplicationInGroupError)
          throw new ConflictError('ACTIVE_APPLICATION_IN_GROUP');
        throw error;
      });
    const kept = ids.filter((id) => keepingTerms.has(id));
    const retermed = ids.filter((id) => !keepingTerms.has(id));
    const moved = [
      ...(kept.length ? await moveRows(kept, null) : []),
      ...(retermed.length
        ? await moveRows(
            retermed,
            await fixedBonusFor(tx, targetVacancyId, input.now),
          )
        : []),
    ];
    if (moved.length !== moves.length) throw new ConflictError('STALE_STATE');
    for (const id of ids.filter((item) => withParts.has(item)))
      await syncBonusParts(tx, ctx, id);
    await touchCandidateActivity(
      tx,
      moved.map(({ candidateId }) => candidateId),
      input.now,
    );
    for (const row of moved) {
      const envelope = {
        subjectType: 'application',
        subjectId: row.id,
        verticalId: row.verticalId,
        vacancyId: targetVacancyId,
        candidateId: row.candidateId,
        applicationId: row.id,
      };
      await appendEvent(tx, ctx, {
        ...envelope,
        type: 'application.vacancy_changed',
        payload: {
          fromVacancyId: input.sourceId,
          toVacancyId: targetVacancyId,
        },
      });
      const before = input.previous.get(row.id)!;
      if (teamLeadId && teamLeadId !== before.teamLeadId)
        await appendEvent(tx, ctx, {
          ...envelope,
          type: 'application.team_lead_changed',
          payload: {
            from: before.teamLeadId,
            to: teamLeadId,
            by: ctx.auth.userId,
          },
        });
      input.changes.push({
        entityType: 'application',
        entityId: row.id,
        kind: 'vacancy_changed',
        topic: { verticalId: row.verticalId },
      });
      await writeAudit(tx, ctx, {
        action: 'application.vacancy_changed',
        entityType: 'application',
        entityId: row.id,
        candidateId: row.candidateId,
        before: {
          vacancyId: input.sourceId,
          teamLeadId: before.teamLeadId,
          version: before.version,
        },
        after: {
          vacancyId: targetVacancyId,
          teamLeadId,
          version: row.version,
        },
      });
    }
  }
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
    const first = await findVisibleVacancyOrThrow(auth, (scope) =>
      findVacancyForDelete(tx, scope, id, false),
    );
    await assertMayDelete(tx, auth, first);
    if (
      body.applications.some(({ decision }) => decision.action === 'REJECT') &&
      !hasAnyGrant(auth, 'application.reject.recruiting')
    )
      throw new ForbiddenError();
    if (body.applications.length > VACANCY_DELETE_ACTIVE_MAX)
      throw new ConflictError('VACANCY_DELETE_TOO_MANY');
    const invalid = await reasonRefusals(tx, body);
    if (invalid) throw invalid;

    const locked = new Set(
      await lockCandidatesInOrder(tx, await listRetainedCandidateIds(tx, id)),
    );
    const { source: row, targets } = await lockVacancies(tx, auth, id, body);
    if (!row) throw new NotFoundError();
    await assertMayDelete(tx, auth, row);
    const retained = await lockRetainedApplications(tx, id, accessOf(auth));
    if (retained.some(({ pastInWork }) => pastInWork))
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

    const active = retained.filter(({ stage }) => activeStages.has(stage));
    const plan = planVacancyDelete(active, body);
    if (plan.refusal) throw new ConflictError(plan.refusal);
    if (row.version !== body.expectedVersion)
      throw new ConflictError('STALE_STATE');

    await assertMoveTargets(tx, auth, row, targets, body);
    if (
      plan.moves.length > 0 &&
      active.some(({ positionId }) => positionId !== row.positionId)
    )
      throw new Error('APPLICATION_POSITION_DRIFT');

    const changes: ChangeDraft[] = [
      {
        entityType: 'vacancy',
        entityId: id,
        kind: 'updated',
        topic: { verticalId: row.verticalId },
      },
    ];
    const findActive = await preloadedLookup(
      tx,
      row.verticalId,
      plan.closes.length > 0 ? active.map((item) => item.ownerId) : [],
    );
    for (const close of plan.closes)
      await writeApplicationClose(
        writeContext,
        tx,
        {
          id: close.applicationId,
          storedVersion: close.storedVersion,
          expectedVersion: close.storedVersion,
          fromStage: close.fromStage,
          stage: 'REJECTED',
          reasonCode: close.reasonCode,
          comment: close.comment,
          now,
          findActive,
        },
        async (_tx, _ctx, draft) => {
          changes.push(draft);
        },
      );

    await writeMoves(writeContext, tx, {
      sourceId: id,
      moves: plan.moves,
      targets,
      previous: new Map(active.map((item) => [item.id, item])),
      now,
      changes,
    });
    for (const { vacancyId, deltas } of stageDeltas(id, plan))
      await applyStageDeltas(tx, vacancyId, deltas);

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
    await supersedePendingChange(tx, { vacancyId: id }, auth.userId, now);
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
    await emitChanges(tx, writeContext, changes);
    return { id };
  };

  return ctx.db.transaction(attemptDelete);
}
