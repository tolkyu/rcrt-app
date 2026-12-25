import { randomUUID } from 'node:crypto';
import { and, isNull } from 'drizzle-orm';
import {
  IDEMPOTENCY_TTL_MS,
  idempotencyKeySchema,
} from '../../lib/idempotency';
import type { ApplicationDto } from '../../lib/schemas/application';
import type { ReactivateApplicationInput } from '../../lib/schemas/reactivate';
import { writeAudit } from '../audit';
import { hasAnyGrant, requirePermission } from '../authz/can';
import {
  applicationWriteWhere,
  candidateReadWhere,
} from '../authz/candidate-scope';
import type { AuthContext } from '../authz/context';
import { stageOrdinal, type VerticalId } from '../authz/types';
import { vacancyReadWhere, vacancyWorkWhere } from '../authz/vacancy-scope';
import type { RequestContext } from '../context/request-context';
import type { DbExecutor } from '../db';
import { application } from '../db/schema';
import {
  addToVacancyRefusal,
  chooseApplicationOwner,
} from '../domain/pipeline/add-to-vacancy';
import { canReactivateFrom } from '../domain/pipeline/reactivate';
import { transitionFor } from '../domain/pipeline/transitions';
import { appendEvent, emitChange } from '../events';
import {
  ConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '../http/errors';
import { uuidOf } from '../http/params';
import {
  findActiveInGroup,
  findAddTarget,
  findApplicationCreatedBy,
  findCandidateParties,
  findReadableCandidateVertical,
  lockReadableCandidate,
  touchCandidateActivity,
} from '../repositories/application';
import {
  clearHandoverOffer,
  findHandoverRefs,
  lockApplicationForHandover,
} from '../repositories/application-handover';
import {
  listGroupTeamLeadIds,
  lockRoutingVacancies,
} from '../repositories/application-routing';
import { claimIdempotencyKey } from '../repositories/idempotency';
import { requestHash } from '../security/idempotency';
import { refusalError } from './application-create';
import { assertPositionUsable } from './position';
import { consumeCandidateWriteLimit } from './shared/candidate-write';
import { toApplicationDto } from './shared/application-dto';
import { choiceView, chooseVacancy } from './shared/choose-vacancy';
import { insertPipelineApplication } from './shared/insert-pipeline-application';
import { lockAuthors } from './shared/lock-authors';
import { assertWarningsAcknowledged } from './shared/routing-facts';
import { mayAddToVacancy } from './shared/vacancy-add-access';

const REACTIVATE_OPERATION = 'application.reactivate';

const sourceScope = (auth: AuthContext) =>
  and(
    applicationWriteWhere(auth, 'application.reactivate'),
    isNull(application.deletedAt),
  )!;

export async function findReturnSource(
  db: DbExecutor,
  auth: AuthContext,
  sourceId: string,
) {
  if (!hasAnyGrant(auth, 'application.reactivate')) throw new NotFoundError();
  const refs = await findHandoverRefs(db, sourceId, sourceScope(auth));
  if (!refs) throw new NotFoundError();
  return refs;
}

async function peek(
  tx: DbExecutor,
  auth: AuthContext,
  sourceId: string,
  body: ReactivateApplicationInput,
) {
  const refs = await findReturnSource(tx, auth, sourceId);
  const parties = await findCandidateParties(tx, refs.candidateId);
  if (!parties) throw new NotFoundError();
  const target =
    'vacancyId' in body
      ? await findAddTarget(tx, vacancyReadWhere(auth), body.vacancyId)
      : null;
  if ('vacancyId' in body && !target) throw new NotFoundError();
  const positionId =
    'positionId' in body ? body.positionId : target?.positionId;
  const verticalId =
    target?.verticalId ??
    (await findReadableCandidateVertical(
      tx,
      candidateReadWhere(auth),
      refs.candidateId,
    ));
  if (!verticalId) throw new NotFoundError();
  const group = positionId ? { positionId, verticalId } : null;
  const teamLeads = new Set(group ? await listGroupTeamLeadIds(tx, group) : []);
  if (target?.teamLeadId) teamLeads.add(target.teamLeadId);
  return { refs, parties, target, group, teamLeads };
}

export async function reactivateApplication(
  ctx: RequestContext,
  applicationId: string,
  body: ReactivateApplicationInput,
  rawKey: string,
): Promise<ApplicationDto> {
  requirePermission(ctx.auth, 'application.read');
  if (!hasAnyGrant(ctx.auth, 'application.reactivate'))
    throw new NotFoundError();
  const sourceId = uuidOf(applicationId);
  if (!sourceId) throw new NotFoundError();
  const key = idempotencyKeySchema.parse(rawKey);
  const hash = requestHash({ sourceId, ...body });
  const now = ctx.clock.now();
  const successorId = randomUUID();
  await consumeCandidateWriteLimit(ctx, now);
  return ctx.db.transaction(async (tx) => {
    const claim = await claimIdempotencyKey(tx, {
      userId: ctx.auth.userId,
      operation: REACTIVATE_OPERATION,
      key,
      requestHash: hash,
      resourceId: successorId,
      now,
      expiredBefore: new Date(now.getTime() - IDEMPOTENCY_TTL_MS),
    });
    if (claim.replayed) {
      if (claim.requestHash !== hash)
        throw new ConflictError('IDEMPOTENCY_KEY_REUSED');
      const stored = await findApplicationCreatedBy(
        tx,
        claim.resourceId,
        ctx.auth.userId,
      );
      if (!stored) throw new NotFoundError();
      return toApplicationDto(stored);
    }

    const { refs, parties, target, group, teamLeads } = await peek(
      tx,
      ctx.auth,
      sourceId,
      body,
    );
    const authors = await lockAuthors(ctx, tx, [
      parties.sourcerId,
      parties.ownerId,
      refs.ownerId,
      ...(body.ownerId ? [body.ownerId] : []),
      ...teamLeads,
    ]);
    const candidateRow = await lockReadableCandidate(
      tx,
      candidateReadWhere(authors.auth),
      refs.candidateId,
    );
    if (!candidateRow) throw new NotFoundError();
    if (
      candidateRow.sourcerId !== parties.sourcerId ||
      candidateRow.ownerId !== parties.ownerId
    )
      throw new ConflictError('STALE_STATE');
    if ('positionId' in body && candidateRow.verticalId !== group?.verticalId)
      throw new ConflictError('STALE_STATE');
    if ('positionId' in body)
      await assertPositionUsable(
        { ...ctx, auth: authors.auth },
        tx,
        body.positionId,
        candidateRow.verticalId,
      );
    const locked = await lockRoutingVacancies(
      tx,
      refs.vacancyId,
      group,
      target?.id,
    );
    if (
      locked.some(
        (row) =>
          row.id !== refs.vacancyId &&
          row.teamLeadId &&
          !teamLeads.has(row.teamLeadId),
      )
    )
      throw new ConflictError('STALE_STATE');

    const source = await lockApplicationForHandover(tx, sourceId, {
      scope: sourceScope(authors.auth),
      skipLocked: false,
    });
    if (!source) throw new NotFoundError();
    if (
      source.candidateId !== refs.candidateId ||
      source.vacancyId !== refs.vacancyId ||
      source.version !== body.expectedVersion
    )
      throw new ConflictError('STALE_STATE');
    if (!canReactivateFrom(source.stage))
      throw new InvalidTransitionError('INVALID_TRANSITION');
    const activeInSource = source.positionId
      ? await findActiveInGroup(tx, candidateRow.id, source.positionId)
      : null;
    if (activeInSource)
      throw await refusalError(
        tx,
        authors.auth,
        'ACTIVE_APPLICATION_IN_GROUP',
        activeInSource.vacancyId,
      );

    const eligible = (userId: string) =>
      authors.isEligibleSourcer(userId, candidateRow.verticalId as VerticalId);
    const owner = chooseApplicationOwner({
      sourcerId: candidateRow.sourcerId,
      sourcerEligible: eligible(candidateRow.sourcerId),
      candidateOwnerId: candidateRow.ownerId,
      candidateOwnerEligible: eligible(candidateRow.ownerId),
      requestedOwnerId: body.ownerId,
      requestedOwnerEligible: body.ownerId ? eligible(body.ownerId) : false,
    });
    if (owner.kind === 'REFUSED')
      throw new ValidationError(
        [{ path: 'body.ownerId', code: owner.code }],
        owner.code === 'not_eligible'
          ? 'OWNER_NOT_ELIGIBLE'
          : 'VALIDATION_FAILED',
      );

    const { history, ...destination } =
      'vacancyId' in body
        ? await vacancyDestination(
            tx,
            authors.auth,
            body.vacancyId,
            candidateRow,
          )
        : await positionDestination(tx, ctx, body, {
            candidateRow,
            sourceVacancyId: source.vacancyId,
            lockedIds: locked.map((row) => row.id),
          });
    await assertWarningsAcknowledged(tx, ctx.clock, {
      candidateId: candidateRow.id,
      positionId: destination.positionId,
      verticalId: destination.verticalId,
      teamLeadId: destination.teamLeadId,
      acknowledged: body.acknowledged ?? [],
      history,
    });

    const transition = transitionFor('ADD_TO_VACANCY', null);
    if (!transition) throw new InvalidTransitionError('INVALID_TRANSITION');
    const created = await insertPipelineApplication(tx, ctx, {
      ...destination,
      id: successorId,
      candidateId: candidateRow.id,
      stage: transition.to,
      maxStageReached: stageOrdinal(transition.to) + 1,
      ownerId: owner.ownerId,
      sourcerId: candidateRow.sourcerId,
      reactivatedFromApplicationId: source.id,
      stageEnteredAt: now,
      lastActivityAt: now,
      createdBy: ctx.auth.userId,
      createdAt: now,
      updatedAt: now,
    });
    await clearHandoverOffer(tx, source.id);
    for (const [row, side] of [
      [source, 'FROM'],
      [created, 'TO'],
    ] as const)
      await appendEvent(tx, ctx, {
        type: 'application.reactivated',
        subjectType: 'application',
        subjectId: row.id,
        verticalId: row.verticalId,
        vacancyId: row.vacancyId,
        candidateId: row.candidateId,
        applicationId: row.id,
        payload: { side },
      });
    await emitChange(tx, ctx, {
      entityType: 'application',
      entityId: source.id,
      kind: 'reactivated',
      topic: { verticalId: source.verticalId },
    });
    await writeAudit(tx, ctx, {
      action: 'application.reactivated',
      entityType: 'application',
      entityId: source.id,
      candidateId: source.candidateId,
      before: { stage: source.stage },
      after: { sourceType: created.sourceType },
    });
    await touchCandidateActivity(tx, candidateRow.id, now);
    return toApplicationDto(created);
  });
}

interface LockedCandidate {
  readonly id: string;
  readonly verticalId: string;
}

async function vacancyDestination(
  tx: DbExecutor,
  auth: AuthContext,
  vacancyId: string,
  candidateRow: LockedCandidate,
) {
  const row = await findAddTarget(tx, vacancyReadWhere(auth), vacancyId);
  if (!row) throw new NotFoundError();
  if (!(await mayAddToVacancy(tx, auth, row, vacancyWorkWhere(auth))))
    throw new ForbiddenError();
  const existing = row.positionId
    ? await findActiveInGroup(tx, candidateRow.id, row.positionId)
    : null;
  const refusal = addToVacancyRefusal({
    vacancyStatus: row.status,
    vacancyVerticalId: row.verticalId,
    candidateVerticalId: candidateRow.verticalId,
    activeInGroup: existing !== null,
  });
  if (refusal) throw await refusalError(tx, auth, refusal, existing?.vacancyId);
  return {
    vacancyId: row.id,
    verticalId: row.verticalId,
    positionId: row.positionId,
    teamLeadId: row.teamLeadId,
    sourceType: 'DIRECT' as const,
    history: undefined,
  };
}

async function positionDestination(
  tx: DbExecutor,
  ctx: RequestContext,
  body: { readonly positionId: string; readonly expectedVacancyId: string },
  facts: {
    readonly candidateRow: LockedCandidate;
    readonly sourceVacancyId: string;
    readonly lockedIds: readonly string[];
  },
) {
  const { candidateRow } = facts;
  const group = {
    positionId: body.positionId,
    verticalId: candidateRow.verticalId,
  };
  const existing = await findActiveInGroup(
    tx,
    candidateRow.id,
    body.positionId,
  );
  if (existing)
    throw await refusalError(
      tx,
      ctx.auth,
      'ACTIVE_APPLICATION_IN_GROUP',
      existing.vacancyId,
    );
  const { choice, history } = await chooseVacancy(
    tx,
    ctx.clock,
    {
      ...group,
      candidateId: candidateRow.id,
      vacancyId: facts.sourceVacancyId,
    },
    facts.lockedIds,
  );
  if (!choice) throw new ConflictError('ROUTING_NO_VACANCY');
  if (choice.id !== body.expectedVacancyId)
    throw new ConflictError('ROUTING_CHOICE_CHANGED', [], choiceView(choice));
  return {
    vacancyId: choice.id,
    verticalId: choice.verticalId,
    positionId: choice.positionId,
    teamLeadId: choice.teamLeadId,
    sourceType: 'POSITION' as const,
    history,
  };
}
