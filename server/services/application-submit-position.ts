import { randomUUID } from 'node:crypto';
import { and } from 'drizzle-orm';
import {
  IDEMPOTENCY_TTL_MS,
  idempotencyKeySchema,
} from '../../lib/idempotency';
import type { ApplicationDto } from '../../lib/schemas/application';
import type {
  RoutingPreview,
  RoutingPreviewQuery,
  SubmitToPositionInput,
} from '../../lib/schemas/routing-submit';
import { hasAnyGrant, requirePermission } from '../authz/can';
import type { AuthContext } from '../authz/context';
import {
  candidatePoolVisibleWhere,
  candidateReadWhere,
} from '../authz/candidate-scope';
import { stageOrdinal, type VerticalId } from '../authz/types';
import { addsApplicationsIn } from '../authz/vacancy-scope';
import type { RequestContext } from '../context/request-context';
import { chooseApplicationOwner } from '../domain/pipeline/add-to-vacancy';
import { canReactivateFrom } from '../domain/pipeline/reactivate';
import { transitionFor } from '../domain/pipeline/transitions';
import type { DbExecutor } from '../db';
import {
  ConflictError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '../http/errors';
import {
  findActiveInGroup,
  findApplicationCreatedBy,
  findCandidateParties,
  findReadableCandidateVertical,
  lockReadableCandidate,
  touchCandidateActivity,
} from '../repositories/application';
import { claimIdempotencyKey } from '../repositories/idempotency';
import {
  listGroupTeamLeadIds,
  lockRoutingVacancies,
} from '../repositories/application-routing';
import { requestHash } from '../security/idempotency';
import { refusalError } from './application-create';
import { findReturnSource } from './application-reactivate';
import { assertPositionUsable } from './position';
import { choiceView, chooseVacancy } from './shared/choose-vacancy';
import { consumeCandidateWriteLimit } from './shared/candidate-write';
import { toApplicationDto } from './shared/application-dto';
import { insertPipelineApplication } from './shared/insert-pipeline-application';
import { lockAuthors } from './shared/lock-authors';
import {
  assertWarningsAcknowledged,
  warningsFor,
} from './shared/routing-facts';

const SUBMIT_OPERATION = 'application.submit_to_position';

function requireSubmitter(auth: AuthContext) {
  requirePermission(auth, 'application.read');
  if (!hasAnyGrant(auth, 'application.create')) throw new NotFoundError();
}

const candidateScope = (auth: AuthContext) =>
  and(candidateReadWhere(auth), candidatePoolVisibleWhere(auth))!;

function assertCreatesIn(auth: AuthContext, verticalId: string) {
  if (!addsApplicationsIn(auth, verticalId)) throw new NotFoundError();
}

async function assertGroupFree(
  db: DbExecutor,
  auth: AuthContext,
  candidateId: string,
  positionId: string,
) {
  const existing = await findActiveInGroup(db, candidateId, positionId);
  if (existing)
    throw await refusalError(
      db,
      auth,
      'ACTIVE_APPLICATION_IN_GROUP',
      existing.vacancyId,
    );
}

export async function previewRouting(
  ctx: RequestContext,
  query: RoutingPreviewQuery,
): Promise<RoutingPreview> {
  requireSubmitter(ctx.auth);
  const { candidateId, positionId, sourceApplicationId } = query;
  const verticalId = await findReadableCandidateVertical(
    ctx.db,
    sourceApplicationId
      ? candidateReadWhere(ctx.auth)
      : candidateScope(ctx.auth),
    candidateId,
  );
  if (!verticalId) throw new NotFoundError();
  assertCreatesIn(ctx.auth, verticalId);
  await assertPositionUsable(ctx, ctx.db, positionId, verticalId);
  const source = sourceApplicationId
    ? await findReturnSource(ctx.db, ctx.auth, sourceApplicationId)
    : null;
  if (source) {
    if (source.candidateId !== candidateId) throw new NotFoundError();
    if (!canReactivateFrom(source.stage))
      throw new InvalidTransitionError('INVALID_TRANSITION');
    if (source.positionId && source.positionId !== positionId)
      await assertGroupFree(ctx.db, ctx.auth, candidateId, source.positionId);
  }
  await assertGroupFree(ctx.db, ctx.auth, candidateId, positionId);
  const { choice, history } = await chooseVacancy(ctx.db, ctx.clock, {
    candidateId,
    vacancyId: source?.vacancyId ?? null,
    verticalId,
    positionId,
  });
  if (!choice) return { choice: null, warnings: [] };
  const warnings = await warningsFor(ctx.db, ctx.clock, {
    candidateId,
    positionId,
    verticalId,
    teamLeadId: choice.teamLeadId,
    acknowledged: [],
    history,
  });
  return {
    choice: choiceView(choice),
    warnings: warnings.map((warning) => warning.code),
  };
}

export async function submitToPosition(
  ctx: RequestContext,
  body: SubmitToPositionInput,
  rawKey: string,
): Promise<ApplicationDto> {
  requireSubmitter(ctx.auth);
  const key = idempotencyKeySchema.parse(rawKey);
  const hash = requestHash(body);
  const now = ctx.clock.now();
  const applicationId = randomUUID();
  await consumeCandidateWriteLimit(ctx, now);
  return ctx.db.transaction(async (tx) => {
    const claim = await claimIdempotencyKey(tx, {
      userId: ctx.auth.userId,
      operation: SUBMIT_OPERATION,
      key,
      requestHash: hash,
      resourceId: applicationId,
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

    const [parties, verticalId] = await Promise.all([
      findCandidateParties(tx, body.candidateId),
      findReadableCandidateVertical(
        tx,
        candidateScope(ctx.auth),
        body.candidateId,
      ),
    ]);
    if (!parties || !verticalId) throw new NotFoundError();
    const group = { positionId: body.positionId, verticalId };
    const teamLeads = new Set(await listGroupTeamLeadIds(tx, group));
    const authors = await lockAuthors(ctx, tx, [
      parties.sourcerId,
      parties.ownerId,
      ...(body.ownerId ? [body.ownerId] : []),
      ...teamLeads,
    ]);
    const candidateRow = await lockReadableCandidate(
      tx,
      candidateScope(authors.auth),
      body.candidateId,
    );
    if (!candidateRow) throw new NotFoundError();
    assertCreatesIn(authors.auth, candidateRow.verticalId);
    if (
      candidateRow.sourcerId !== parties.sourcerId ||
      candidateRow.ownerId !== parties.ownerId
    )
      throw new ConflictError('STALE_STATE');
    await assertPositionUsable(
      { ...ctx, auth: authors.auth },
      tx,
      body.positionId,
      candidateRow.verticalId,
    );
    if (candidateRow.verticalId !== verticalId)
      throw new ConflictError('STALE_STATE');
    const locked = await lockRoutingVacancies(tx, null, group);
    if (locked.some((row) => row.teamLeadId && !teamLeads.has(row.teamLeadId)))
      throw new ConflictError('STALE_STATE');
    await assertGroupFree(tx, authors.auth, candidateRow.id, body.positionId);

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

    const { choice, history } = await chooseVacancy(
      tx,
      ctx.clock,
      {
        candidateId: candidateRow.id,
        vacancyId: null,
        verticalId,
        positionId: body.positionId,
      },
      locked.map((row) => row.id),
    );
    if (!choice) throw new ConflictError('ROUTING_NO_VACANCY');
    if (choice.id !== body.expectedVacancyId)
      throw new ConflictError('ROUTING_CHOICE_CHANGED', [], choiceView(choice));
    await assertWarningsAcknowledged(tx, ctx.clock, {
      candidateId: candidateRow.id,
      positionId: body.positionId,
      verticalId,
      teamLeadId: choice.teamLeadId,
      acknowledged: body.acknowledged ?? [],
      history,
    });

    const transition = transitionFor('ADD_TO_VACANCY', null);
    if (!transition) throw new InvalidTransitionError('INVALID_TRANSITION');
    const created = await insertPipelineApplication(tx, ctx, {
      id: applicationId,
      candidateId: candidateRow.id,
      vacancyId: choice.id,
      verticalId: choice.verticalId,
      positionId: choice.positionId,
      teamLeadId: choice.teamLeadId,
      stage: transition.to,
      maxStageReached: stageOrdinal(transition.to) + 1,
      ownerId: owner.ownerId,
      sourcerId: candidateRow.sourcerId,
      sourceType: 'POSITION',
      stageEnteredAt: now,
      lastActivityAt: now,
      createdBy: ctx.auth.userId,
      createdAt: now,
      updatedAt: now,
    });
    await touchCandidateActivity(tx, candidateRow.id, now);
    return toApplicationDto(created);
  });
}
