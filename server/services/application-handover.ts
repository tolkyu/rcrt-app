import type { ApplicationDto } from '../../lib/schemas/application';
import { requirePermission } from '../authz/can';
import { applicationReadWhere } from '../authz/candidate-scope';
import type { RequestContext, SystemContext } from '../context/request-context';
import type { DbExecutor } from '../db';
import { appendEvent, emitChange } from '../events';
import { ConflictError, NotFoundError } from '../http/errors';
import {
  findHandoverRefs,
  lockApplicationForHandover,
  markHandedOver,
} from '../repositories/application-handover';
import { findReadableApplication } from '../repositories/application';
import {
  listGroupTeamLeadIds,
  lockRoutingCandidate,
  lockRoutingVacancies,
} from '../repositories/application-routing';
import { planRouting, routeToSuccessor } from './application-routing';
import { addressees } from './shared/addressees';
import { toApplicationDto } from './shared/application-dto';
import { consumeCandidateWriteLimit } from './shared/candidate-write';
import { lockAuthors, lockParties } from './shared/lock-authors';

type HandoverRow = NonNullable<
  Awaited<ReturnType<typeof lockApplicationForHandover>>
>;

export const systemContextOf = (
  ctx: Pick<
    RequestContext,
    'requestId' | 'ip' | 'userAgent' | 'mutationId' | 'clock'
  >,
  db: DbExecutor,
): SystemContext => ({
  auth: null,
  db,
  clock: ctx.clock,
  requestId: ctx.requestId,
  ip: ctx.ip,
  userAgent: ctx.userAgent,
  mutationId: ctx.mutationId,
});

export type HandoverRefs = NonNullable<
  Awaited<ReturnType<typeof findHandoverRefs>>
>;

export async function peekParties(tx: DbExecutor, refs: HandoverRefs) {
  const group = refs.positionId
    ? { positionId: refs.positionId, verticalId: refs.verticalId }
    : null;
  const teamLeadIds = group ? await listGroupTeamLeadIds(tx, group) : [];
  return { group, userIds: [refs.ownerId, ...teamLeadIds] };
}

export async function lockHandoverTargets(
  tx: DbExecutor,
  refs: HandoverRefs,
  group: Awaited<ReturnType<typeof peekParties>>['group'],
) {
  const candidate = await lockRoutingCandidate(tx, refs.candidateId);
  if (!candidate) return null;
  const vacancies = await lockRoutingVacancies(tx, refs.vacancyId, group);
  if (!vacancies.some(({ id }) => id === refs.vacancyId)) return null;
  return { candidate, vacancies };
}

export function assertLockedRefs(
  row: HandoverRow,
  locked: {
    readonly refs: HandoverRefs;
    readonly userIds: readonly string[];
    readonly targets: NonNullable<
      Awaited<ReturnType<typeof lockHandoverTargets>>
    >;
  },
) {
  const { refs, userIds, targets } = locked;
  if (
    row.candidateId !== refs.candidateId ||
    row.vacancyId !== refs.vacancyId ||
    row.positionId !== refs.positionId ||
    row.ownerId !== refs.ownerId ||
    targets.vacancies.some(
      ({ id, teamLeadId }) =>
        id !== row.vacancyId &&
        teamLeadId !== null &&
        !userIds.includes(teamLeadId),
    )
  )
    throw new ConflictError('STALE_STATE');
}

async function completeHandover(
  tx: DbExecutor,
  system: SystemContext,
  row: HandoverRow,
  locked: {
    readonly refs: HandoverRefs;
    readonly userIds: readonly string[];
    readonly parties: Pick<
      Awaited<ReturnType<typeof lockParties>>,
      'isEligibleSourcer'
    >;
    readonly targets: NonNullable<
      Awaited<ReturnType<typeof lockHandoverTargets>>
    >;
  },
  now: Date,
): Promise<boolean> {
  if (
    row.stage !== 'REJECTED' ||
    row.deletedAt !== null ||
    row.handoverAt !== null ||
    row.handoverDueAt === null ||
    row.handoverDueAt.getTime() > now.getTime()
  )
    return false;
  const { parties, targets } = locked;
  assertLockedRefs(row, locked);
  const plan = await planRouting(
    tx,
    row,
    {
      candidate: targets.candidate,
      lockedVacancyIds: targets.vacancies.map(({ id }) => id),
      isEligibleSourcer: parties.isEligibleSourcer,
    },
    now,
  );
  const marked = await markHandedOver(tx, row.id, now, {
    routed: plan.target !== null,
    handoverOffer: plan.offer,
  });
  if (!marked) return false;
  const recipients = await addressees(tx, {
    verticalId: row.verticalId,
    actorId: row.closedBy,
    userIds: [row.ownerId],
  });
  await appendEvent(tx, system, {
    type: 'application.handed_over',
    subjectType: 'application',
    subjectId: row.id,
    verticalId: row.verticalId,
    vacancyId: row.vacancyId,
    candidateId: row.candidateId,
    applicationId: row.id,
    payload: recipients,
  });
  await emitChange(tx, system, {
    entityType: 'application',
    entityId: row.id,
    kind: 'handed_over',
    topic: { verticalId: row.verticalId },
  });
  if (plan.target) await routeToSuccessor(tx, system, row, plan.target, now);
  return true;
}

export async function finalizeHandover(
  ctx: RequestContext,
  applicationId: string,
): Promise<ApplicationDto> {
  requirePermission(ctx.auth, 'application.read');
  const now = ctx.clock.now();
  await consumeCandidateWriteLimit(ctx, now);
  return ctx.db.transaction(async (tx) => {
    const refs = await findHandoverRefs(
      tx,
      applicationId,
      applicationReadWhere(ctx.auth),
    );
    if (!refs) throw new NotFoundError();
    const { group, userIds } = await peekParties(tx, refs);
    const { auth, ...eligibility } = await lockAuthors(ctx, tx, userIds);
    const readable = applicationReadWhere(auth);
    const targets = await lockHandoverTargets(tx, refs, group);
    if (!targets) throw new NotFoundError();
    const row = await lockApplicationForHandover(tx, applicationId, {
      scope: readable,
      skipLocked: false,
    });
    if (!row) throw new NotFoundError();
    await completeHandover(
      tx,
      systemContextOf(ctx, tx),
      row,
      {
        refs,
        userIds: [ctx.auth.userId, ...userIds],
        parties: eligibility,
        targets,
      },
      now,
    );
    const stored = await findReadableApplication(tx, readable, applicationId);
    if (!stored) throw new NotFoundError();
    return toApplicationDto(stored);
  });
}

export async function finalizeDueHandover(
  system: SystemContext,
  applicationId: string,
): Promise<boolean> {
  const now = system.clock.now();
  return system.db.transaction(async (tx) => {
    const refs = await findHandoverRefs(tx, applicationId, null);
    if (!refs) return false;
    const { group, userIds } = await peekParties(tx, refs);
    const parties = await lockParties(tx, userIds);
    const targets = await lockHandoverTargets(tx, refs, group);
    if (!targets) return false;
    const row = await lockApplicationForHandover(tx, applicationId, {
      scope: null,
      skipLocked: true,
    });
    if (!row) return false;
    return completeHandover(
      tx,
      { ...system, db: tx },
      row,
      { refs, userIds, parties, targets },
      now,
    );
  });
}
