import { randomUUID } from 'node:crypto';
import { and } from 'drizzle-orm';
import {
  IDEMPOTENCY_TTL_MS,
  idempotencyKeySchema,
} from '../../lib/idempotency';
import { kyivDate } from '../../lib/kyiv-date';
import type { ApplicationDto } from '../../lib/schemas/application';
import type {
  RouteToNextTeamLeadInput,
  RoutingOptions,
} from '../../lib/schemas/routing';
import { hasAnyGrant, requirePermission } from '../authz/can';
import {
  applicationReadWhere,
  applicationWriteWhere,
  routesForAnyOwner,
} from '../authz/candidate-scope';
import type { VerticalId } from '../authz/types';
import type { AuthContext } from '../authz/context';
import type { RequestContext } from '../context/request-context';
import type { DbExecutor } from '../db';
import { chooseApplicationOwner } from '../domain/pipeline/add-to-vacancy';
import { rankGroup } from '../domain/routing/rank';
import { emitChange } from '../events';
import { ConflictError, NotFoundError, ValidationError } from '../http/errors';
import {
  findApplicationCreatedBy,
  findCandidateParties,
} from '../repositories/application';
import {
  findApplicationForHandover,
  findHandoverRefs,
  lockApplicationForHandover,
  markOfferTaken,
} from '../repositories/application-handover';
import {
  findRoutingCandidate,
  isGroupTaken,
  listVacancyLabels,
} from '../repositories/application-routing';
import { claimIdempotencyKey } from '../repositories/idempotency';
import { onlyPublished } from '../repositories/routing-group';
import { findEligibleSourcers } from '../repositories/sourcer-eligibility';
import { requestHash } from '../security/idempotency';
import {
  assertLockedRefs,
  lockHandoverTargets,
  peekParties,
} from './application-handover';
import { loadRouting, routeToSuccessor } from './application-routing';
import { toApplicationDto } from './shared/application-dto';
import { consumeCandidateWriteLimit } from './shared/candidate-write';
import { lockAuthors } from './shared/lock-authors';

const OPERATION = 'application.route_next';

type OfferRow = NonNullable<
  Awaited<ReturnType<typeof findApplicationForHandover>>
>;

const routeScope = (auth: AuthContext) =>
  and(
    applicationReadWhere(auth),
    applicationWriteWhere(auth, 'application.route'),
  )!;

function requireRouteGrant(auth: AuthContext) {
  requirePermission(auth, 'application.read');
  if (!hasAnyGrant(auth, 'application.route')) throw new NotFoundError();
}

function openOffer(auth: AuthContext, row: OfferRow, ownerEligible: boolean) {
  if (row.routed) throw new ConflictError('ALREADY_PASSED_ON');
  if (row.handoverOffer === null || row.positionId === null)
    throw new ConflictError('ROUTING_OFFER_UNAVAILABLE');
  const forHead = row.handoverOffer === 'PICK_HEAD' || !ownerEligible;
  if (forHead && !routesForAnyOwner(auth, row.verticalId))
    throw new NotFoundError();
  return { offer: row.handoverOffer, positionId: row.positionId, forHead };
}

async function assertGroupFree(
  db: DbExecutor,
  row: OfferRow,
  candidate: Awaited<ReturnType<typeof findRoutingCandidate>>,
) {
  if (
    !candidate ||
    candidate.deletedAt !== null ||
    candidate.mergedIntoId !== null ||
    candidate.verticalId !== row.verticalId ||
    (await isGroupTaken(db, row.id))
  )
    throw new ConflictError('ROUTING_OFFER_UNAVAILABLE');
  return candidate;
}

export async function listRoutingOptions(
  ctx: RequestContext,
  applicationId: string,
): Promise<RoutingOptions> {
  requireRouteGrant(ctx.auth);
  const row = await findApplicationForHandover(
    ctx.db,
    applicationId,
    routeScope(ctx.auth),
  );
  if (!row) throw new NotFoundError();
  const sourcers = await findEligibleSourcers(ctx.db, [row.verticalId]);
  const eligible = (userId: string) => sourcers.some(({ id }) => id === userId);
  const { offer, positionId, forHead } = openOffer(
    ctx.auth,
    row,
    eligible(row.ownerId),
  );
  const candidate = await assertGroupFree(
    ctx.db,
    row,
    await findRoutingCandidate(ctx.db, row.candidateId),
  );
  const { input } = await loadRouting(ctx.db, { ...row, positionId });
  const published = onlyPublished(input.vacancies);
  const ranked = rankGroup(
    { ...input, vacancies: published },
    { now: () => ctx.clock.now() },
  );
  const labels = await listVacancyLabels(
    ctx.db,
    ranked.map(({ id }) => id),
  );
  const fallback = eligible(row.ownerId)
    ? row.ownerId
    : ([candidate.sourcerId, candidate.ownerId].find(eligible) ?? null);
  const rejectedOn = (vacancyId: string) => {
    const lead = input.vacancies.find(({ id }) => id === vacancyId)?.teamLeadId;
    const dates = input.rejections
      .filter(({ teamLeadId }) => teamLeadId === lead)
      .map(({ rejectedAt }) => kyivDate(rejectedAt));
    return dates.sort().at(-1) ?? null;
  };
  return {
    offer,
    version: row.version,
    items: ranked.map(({ id, priority, skip }) => {
      const label = labels.find((item) => item.id === id)!;
      return {
        vacancyId: id,
        publicNo: Number(label.publicNo),
        title: label.title,
        teamLeadName: label.teamLeadName,
        priority,
        skip,
        rejectedOn: skip === 'REJECTED_RECENTLY' ? rejectedOn(id) : null,
      };
    }),
    owner: forHead
      ? {
          defaultOwnerId: fallback,
          items:
            fallback === null
              ? sourcers.map(({ id, fullName }) => ({ id, fullName }))
              : [],
        }
      : null,
  };
}

export async function routeToNextTeamLead(
  ctx: RequestContext,
  applicationId: string,
  body: RouteToNextTeamLeadInput,
  rawKey: string,
): Promise<ApplicationDto> {
  requireRouteGrant(ctx.auth);
  const key = idempotencyKeySchema.parse(rawKey);
  const hash = requestHash({ applicationId, ...body });
  const now = ctx.clock.now();
  const successorId = randomUUID();
  await consumeCandidateWriteLimit(ctx, now);
  return ctx.db.transaction(async (tx) => {
    const claim = await claimIdempotencyKey(tx, {
      userId: ctx.auth.userId,
      operation: OPERATION,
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

    const refs = await findHandoverRefs(
      tx,
      applicationId,
      routeScope(ctx.auth),
    );
    if (!refs) throw new NotFoundError();
    const parties = await findCandidateParties(tx, refs.candidateId);
    if (!parties) throw new NotFoundError();
    const { group, userIds } = await peekParties(tx, refs);
    const involved = [
      ...userIds,
      parties.sourcerId,
      parties.ownerId,
      ...(body.ownerId ? [body.ownerId] : []),
    ];
    const authors = await lockAuthors(ctx, tx, involved);
    requireRouteGrant(authors.auth);
    const targets = await lockHandoverTargets(tx, refs, group);
    if (!targets) throw new NotFoundError();
    const row = await lockApplicationForHandover(tx, applicationId, {
      scope: routeScope(authors.auth),
      skipLocked: false,
    });
    if (!row) throw new NotFoundError();
    const eligible = (userId: string) =>
      authors.isEligibleSourcer(userId, row.verticalId as VerticalId);
    const { positionId } = openOffer(authors.auth, row, eligible(row.ownerId));
    assertLockedRefs(row, {
      refs,
      userIds: [ctx.auth.userId, ...involved],
      targets,
    });
    if (row.version !== body.expectedVersion)
      throw new ConflictError('STALE_STATE');
    const candidate = await assertGroupFree(tx, row, targets.candidate);
    if (
      candidate.sourcerId !== parties.sourcerId ||
      candidate.ownerId !== parties.ownerId
    )
      throw new ConflictError('STALE_STATE');

    const { input } = await loadRouting(
      tx,
      { ...row, positionId },
      targets.vacancies.map(({ id }) => id),
    );
    const target = input.vacancies.find(({ id }) => id === body.vacancyId);
    const ranked = rankGroup(input, { now: () => now }).find(
      ({ id }) => id === body.vacancyId,
    );
    if (!target?.teamLeadId || !ranked || ranked.skip !== null)
      throw new ConflictError('VACANCY_NOT_ELIGIBLE');

    const ownerId = chosenOwner(row, candidate, body.ownerId, eligible);
    if (!(await markOfferTaken(tx, row.id)))
      throw new ConflictError('STALE_STATE');
    const successor = await routeToSuccessor(
      tx,
      ctx,
      { ...row, ownerId },
      {
        vacancyId: target.id,
        fromTeamLeadId: row.teamLeadId!,
        toTeamLeadId: target.teamLeadId,
        positionId,
      },
      now,
      { id: successorId, actorId: ctx.auth.userId },
    );
    await emitChange(tx, ctx, {
      entityType: 'application',
      entityId: row.id,
      kind: 'updated',
      topic: { verticalId: row.verticalId },
    });
    return toApplicationDto(successor);
  });
}

function chosenOwner(
  row: OfferRow,
  candidate: { readonly sourcerId: string; readonly ownerId: string },
  requested: string | undefined,
  eligible: (userId: string) => boolean,
): string {
  const ownerEligible = eligible(row.ownerId);
  const choice = chooseApplicationOwner({
    sourcerId: ownerEligible ? row.ownerId : candidate.sourcerId,
    sourcerEligible: ownerEligible || eligible(candidate.sourcerId),
    candidateOwnerId: candidate.ownerId,
    candidateOwnerEligible: eligible(candidate.ownerId),
    requestedOwnerId: requested,
    requestedOwnerEligible: requested ? eligible(requested) : false,
  });
  if (choice.kind === 'REFUSED')
    throw new ValidationError(
      [{ path: 'body.ownerId', code: choice.code }],
      choice.code === 'not_eligible'
        ? 'OWNER_NOT_ELIGIBLE'
        : 'VALIDATION_FAILED',
    );
  return choice.ownerId;
}
