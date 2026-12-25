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
import { formatVacancyNumber } from '../../lib/schemas/vacancy';
import { hasAnyGrant, requirePermission } from '../authz/can';
import type { AuthContext } from '../authz/context';
import {
  candidatePoolVisibleWhere,
  candidateReadWhere,
} from '../authz/candidate-scope';
import { stageOrdinal, type VerticalId } from '../authz/types';
import type { RequestContext } from '../context/request-context';
import { chooseApplicationOwner } from '../domain/pipeline/add-to-vacancy';
import { transitionFor } from '../domain/pipeline/transitions';
import { nextVacancy } from '../domain/routing/rank';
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
import { listRoutingGroup } from '../repositories/routing-group';
import {
  findCooldownDays,
  findVacancyChoice,
  listGroupTeamLeads,
  lockGroupVacancies,
} from '../repositories/routing-submit';
import { listTlRejections } from '../repositories/tl-rejection';
import { requestHash } from '../security/idempotency';
import { refusalError } from './application-create';
import { assertPositionUsable } from './position';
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
  const covered = (auth.grants.get('application.create') ?? []).some(
    (grant) =>
      grant.scope.kind === 'GLOBAL' ||
      (grant.verticalIds !== 'ALL' &&
        grant.verticalIds.includes(verticalId as VerticalId)),
  );
  if (!covered) throw new NotFoundError();
}

async function chooseVacancy(
  db: DbExecutor,
  ctx: RequestContext,
  group: { positionId: string; verticalId: string },
  candidateId: string,
  lockedIds?: ReadonlySet<string>,
) {
  const [vacancies, rejections, cooldownDays] = await Promise.all([
    listRoutingGroup(db, group),
    listTlRejections(db, { candidateId, positionId: group.positionId }),
    findCooldownDays(db),
  ]);
  const next = nextVacancy(
    {
      vacancies: lockedIds
        ? vacancies.filter((row) => lockedIds.has(row.id))
        : vacancies,
      rejections,
      cooldownDays,
      sourceVacancyId: null,
    },
    ctx.clock,
  );
  if (!next) return null;
  const choice = await findVacancyChoice(db, next.id);
  if (!choice) throw new ConflictError('STALE_STATE');
  return choice;
}

type Choice = NonNullable<Awaited<ReturnType<typeof chooseVacancy>>>;

const choiceView = (choice: Choice) => ({
  vacancyId: choice.id,
  number: formatVacancyNumber(choice.publicNo),
  title: choice.title,
  teamLeadName: choice.teamLeadName,
});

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
  const { candidateId, positionId } = query;
  const verticalId = await findReadableCandidateVertical(
    ctx.db,
    candidateScope(ctx.auth),
    candidateId,
  );
  if (!verticalId) throw new NotFoundError();
  assertCreatesIn(ctx.auth, verticalId);
  await assertPositionUsable(ctx, ctx.db, positionId, verticalId);
  await assertGroupFree(ctx.db, ctx.auth, candidateId, positionId);
  const choice = await chooseVacancy(
    ctx.db,
    ctx,
    { positionId, verticalId },
    candidateId,
  );
  if (!choice) return { choice: null, warnings: [] };
  const warnings = await warningsFor(ctx.db, ctx.clock, {
    candidateId,
    positionId,
    teamLeadId: choice.teamLeadId,
    acknowledged: [],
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

    const [parties, peeked] = await Promise.all([
      findCandidateParties(tx, body.candidateId),
      listGroupTeamLeads(tx, body.positionId),
    ]);
    if (!parties) throw new NotFoundError();
    const teamLeads = new Set(
      peeked.flatMap((row) => (row.teamLeadId ? [row.teamLeadId] : [])),
    );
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
    const locked = await lockGroupVacancies(tx, body.positionId);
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

    const choice = await chooseVacancy(
      tx,
      ctx,
      {
        positionId: body.positionId,
        verticalId: candidateRow.verticalId,
      },
      candidateRow.id,
      new Set(locked.map((row) => row.id)),
    );
    if (!choice) throw new ConflictError('ROUTING_NO_VACANCY');
    if (choice.id !== body.expectedVacancyId)
      throw new ConflictError('ROUTING_CHOICE_CHANGED', [], choiceView(choice));
    await assertWarningsAcknowledged(tx, ctx.clock, {
      candidateId: candidateRow.id,
      positionId: body.positionId,
      teamLeadId: choice.teamLeadId,
      acknowledged: body.acknowledged ?? [],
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
