import { writeAudit } from '../../audit';
import type { RequestContext } from '../../context/request-context';
import type { DbExecutor } from '../../db';
import {
  attemptAfterEntry,
  attemptAfterExit,
  type StageEntry,
} from '../../domain/polygraph/entry';
import { appendEvent } from '../../events';
import type { LockedApplication } from '../../repositories/application-transition';
import {
  insertEnteredAttempt,
  lockLatestAttempt,
  updateAttempt,
} from '../../repositories/polygraph';
import { addressees } from './addressees';

const subjectOf = (locked: LockedApplication, attemptId: string) => ({
  subjectType: 'polygraph',
  subjectId: attemptId,
  verticalId: locked.verticalId,
  vacancyId: locked.vacancyId,
  candidateId: locked.candidateId,
  applicationId: locked.id,
});

const auditOf = (
  locked: LockedApplication,
  attempt: { readonly id: string; readonly attemptNo: number },
  fields: readonly string[],
) => ({
  entityType: 'polygraph' as const,
  entityId: attempt.id,
  candidateId: locked.candidateId,
  details: { attemptNo: attempt.attemptNo, fields: [...fields] },
});

export async function cancelOpenAttempt(
  tx: DbExecutor,
  ctx: RequestContext,
  locked: LockedApplication,
  now: Date,
) {
  const latest = await lockLatestAttempt(tx, locked.id);
  const facts = latest && { ...latest, result: null };
  const exit = attemptAfterExit(facts, now, ctx.clock);
  if (!latest || !exit) return null;
  await updateAttempt(tx, latest.id, exit, now);
  await appendEvent(tx, ctx, {
    type: 'polygraph.cancelled',
    ...subjectOf(locked, latest.id),
    payload: { polygraphId: latest.id, attemptNo: latest.attemptNo },
  });
  await writeAudit(tx, ctx, {
    action: 'polygraph.cancelled',
    ...auditOf(locked, latest, ['status', 'cancelled_at']),
  });
  return { hrUserId: latest.hrUserId, status: latest.status };
}

export type Reentry =
  | { readonly type: 'offerMoveBack' }
  | { readonly type: 'undoReject'; readonly closedAt: Date };

export async function reenterAttempt(
  tx: DbExecutor,
  ctx: RequestContext,
  step: {
    readonly locked: LockedApplication;
    readonly now: Date;
    readonly isEligibleHr: (userId: string) => boolean;
  },
  reentry: Reentry,
): Promise<void> {
  const { locked, now } = step;
  const latest = await lockLatestAttempt(tx, locked.id);
  const entry: StageEntry = {
    ...reentry,
    hrEligible: !!latest?.hrUserId && step.isEligibleHr(latest.hrUserId),
  };
  const next = attemptAfterEntry(latest && { ...latest, result: null }, entry, {
    now: () => now,
  });
  if (!next) return;
  const created = await insertEnteredAttempt(tx, locked.id, next, now);
  if (next.status === 'UNASSIGNED') return;
  const ref = { polygraphId: created.id, attemptNo: created.attemptNo };
  const to = async (userId: string) =>
    addressees(tx, {
      verticalId: locked.verticalId,
      actorId: ctx.auth.userId,
      userIds: [userId],
    });
  await appendEvent(tx, ctx, {
    type: 'polygraph.assigned',
    ...subjectOf(locked, created.id),
    payload: {
      ...ref,
      hrUserId: next.hrUserId,
      ...(await to(next.hrUserId)),
    },
  });
  await writeAudit(tx, ctx, {
    action: 'polygraph.assigned',
    ...auditOf(locked, created, ['hr_user_id']),
  });
  if (next.status !== 'SCHEDULED') return;
  await appendEvent(tx, ctx, {
    type: 'polygraph.scheduled',
    ...subjectOf(locked, created.id),
    payload: {
      ...ref,
      scheduledAt: next.scheduledAt.toISOString(),
      ...(await to(locked.ownerId)),
    },
  });
  await writeAudit(tx, ctx, {
    action: 'polygraph.scheduled',
    ...auditOf(locked, created, ['scheduled_at', 'city', 'address']),
  });
}
