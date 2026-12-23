import {
  and,
  asc,
  eq,
  inArray,
  isNull,
  lt,
  lte,
  notInArray,
  sql,
} from 'drizzle-orm';
import {
  CANDIDATE_EMAIL_TYPES,
  CLOSED_APPLICATION_STAGES,
} from '../../lib/interview-options';
import type { DbExecutor } from '../db';
import {
  application,
  appUser,
  candidate,
  interview,
  notificationDelivery,
  vacancy,
} from '../db/schema';

const DUE_STATUSES = ['PENDING', 'RETRY'] as const;
const RECEIVED_STATUSES = ['SENT', 'DELIVERED', 'SENT_MANUALLY'] as const;

const letterColumns = {
  kind: interview.kind,
  status: interview.status,
  revision: interview.scheduleRevision,
  startsAt: interview.scheduledAt,
  durationMinutes: interview.durationMinutes,
  applicationId: application.id,
  candidateId: application.candidateId,
  vacancyId: application.vacancyId,
  verticalId: application.verticalId,
  applicationActive: sql<boolean>`${application.deletedAt} is null and ${notInArray(application.stage, [...CLOSED_APPLICATION_STAGES])}`,
  vacancyStatus: vacancy.status,
  vacancyDeleted: sql<boolean>`${vacancy.deletedAt} is not null`,
  candidateGone: sql<boolean>`${candidate.deletedAt} is not null or ${candidate.purgedAt} is not null`,
  hasEmail: sql<boolean>`${candidate.email} is not null`,
  hasConsent: sql<boolean>`${candidate.consentGivenOn} is not null`,
};

export async function readLetterContext(db: DbExecutor, interviewId: string) {
  const [row] = await db
    .select(letterColumns)
    .from(interview)
    .innerJoin(application, eq(application.id, interview.applicationId))
    .innerJoin(candidate, eq(candidate.id, application.candidateId))
    .innerJoin(vacancy, eq(vacancy.id, application.vacancyId))
    .where(eq(interview.id, interviewId));
  return row ?? null;
}

export async function readDeliveryFacts(db: DbExecutor, deliveryId: string) {
  const [row] = await db
    .select({
      ...letterColumns,
      interviewId: interview.id,
      deliveryStatus: notificationDelivery.status,
      deliveryRevision: notificationDelivery.revision,
      lease: notificationDelivery.nextAttemptAt,
      createdAt: notificationDelivery.createdAt,
      to: candidate.email,
      candidateName: candidate.fullName,
      meetUrl: interview.meetUrl,
      replyTo: appUser.email,
      recruiterActive: appUser.isActive,
    })
    .from(notificationDelivery)
    .innerJoin(interview, eq(interview.id, notificationDelivery.entityId))
    .innerJoin(application, eq(application.id, interview.applicationId))
    .innerJoin(candidate, eq(candidate.id, application.candidateId))
    .innerJoin(vacancy, eq(vacancy.id, application.vacancyId))
    .innerJoin(appUser, eq(appUser.id, application.ownerId))
    .where(eq(notificationDelivery.id, deliveryId));
  return row ?? null;
}

export async function insertDeliveries(
  db: DbExecutor,
  rows: (typeof notificationDelivery.$inferInsert)[],
) {
  return db
    .insert(notificationDelivery)
    .values(rows)
    .onConflictDoNothing({ target: notificationDelivery.dedupeKey })
    .returning({
      id: notificationDelivery.id,
      status: notificationDelivery.status,
      nextAttemptAt: notificationDelivery.nextAttemptAt,
    });
}

export type DeliveryTarget =
  | { readonly applicationId: string }
  | { readonly candidateId: string }
  | { readonly interviewId: string; readonly beforeRevision?: number };

function targetWhere(target: DeliveryTarget) {
  if ('applicationId' in target)
    return eq(notificationDelivery.applicationId, target.applicationId);
  if ('candidateId' in target)
    return eq(notificationDelivery.recipientCandidateId, target.candidateId);
  return and(
    eq(notificationDelivery.entityId, target.interviewId),
    target.beforeRevision === undefined
      ? undefined
      : lt(notificationDelivery.revision, target.beforeRevision),
  );
}

export async function cancelDeliveries(
  db: DbExecutor,
  target: DeliveryTarget,
  now: Date,
): Promise<number> {
  const rows = await db
    .update(notificationDelivery)
    .set({ status: 'CANCELLED', nextAttemptAt: null, updatedAt: now })
    .where(
      and(
        targetWhere(target),
        inArray(notificationDelivery.status, [...DUE_STATUSES]),
      ),
    )
    .returning({ id: notificationDelivery.id });
  return rows.length;
}

export async function lockDueDelivery(
  db: DbExecutor,
  options: { readonly now: Date; readonly first: readonly string[] },
) {
  const preferred = options.first.length
    ? [sql`${inArray(notificationDelivery.id, [...options.first])} desc`]
    : [];
  const [row] = await db
    .select({
      id: notificationDelivery.id,
      type: notificationDelivery.type,
      status: notificationDelivery.status,
      attempts: notificationDelivery.attempts,
      lastErrorCode: notificationDelivery.lastErrorCode,
    })
    .from(notificationDelivery)
    .where(
      and(
        eq(notificationDelivery.channel, 'EMAIL'),
        eq(notificationDelivery.recipientKind, 'CANDIDATE'),
        inArray(notificationDelivery.type, [...CANDIDATE_EMAIL_TYPES]),
        inArray(notificationDelivery.status, [...DUE_STATUSES]),
        lte(notificationDelivery.nextAttemptAt, options.now),
      ),
    )
    .orderBy(
      ...preferred,
      asc(notificationDelivery.nextAttemptAt),
      asc(notificationDelivery.id),
    )
    .limit(1)
    .for('update', { skipLocked: true });
  return row ?? null;
}

export async function updateDelivery(
  db: DbExecutor,
  id: string,
  values: Partial<typeof notificationDelivery.$inferInsert>,
  guard: { readonly lease: Date } | 'UNSENT',
): Promise<boolean> {
  const rows = await db
    .update(notificationDelivery)
    .set(values)
    .where(
      and(
        eq(notificationDelivery.id, id),
        guard === 'UNSENT'
          ? and(
              isNull(notificationDelivery.sentAt),
              notInArray(notificationDelivery.status, [...RECEIVED_STATUSES]),
            )
          : and(
              eq(notificationDelivery.nextAttemptAt, guard.lease),
              inArray(notificationDelivery.status, [...DUE_STATUSES]),
            ),
      ),
    )
    .returning({ id: notificationDelivery.id });
  return rows.length > 0;
}

export async function findLastReceivedLetter(
  db: DbExecutor,
  interviewId: string,
) {
  const [row] = await db
    .select({
      params: notificationDelivery.params,
      revision: notificationDelivery.revision,
    })
    .from(notificationDelivery)
    .where(
      and(
        eq(notificationDelivery.entityId, interviewId),
        inArray(notificationDelivery.status, [...RECEIVED_STATUSES]),
      ),
    )
    .orderBy(
      sql`coalesce(${notificationDelivery.sentAt}, ${notificationDelivery.updatedAt}) desc`,
      sql`${notificationDelivery.revision} desc`,
    )
    .limit(1);
  return row ? { ...row.params, revision: row.revision } : null;
}
