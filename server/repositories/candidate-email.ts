import { and, count, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { CANDIDATE_EMAIL_TYPES } from '../../lib/interview-options';
import type { DbExecutor } from '../db';
import {
  application,
  appUser,
  candidate,
  interview,
  notificationDelivery,
} from '../db/schema';

const LIST_LIMIT = 50;

const isLetterOf = (applicationId: string) =>
  and(
    eq(notificationDelivery.applicationId, applicationId),
    eq(notificationDelivery.recipientKind, 'CANDIDATE'),
    inArray(notificationDelivery.type, [...CANDIDATE_EMAIL_TYPES]),
  );

export async function findLetterAccess(
  db: DbExecutor,
  applicationId: string,
  scopes: {
    readonly read: SQL;
    readonly write: SQL;
    readonly userId: string;
  },
) {
  const [row] = await db
    .select({
      canWrite: sql<boolean>`coalesce(${scopes.write}, false)`,
      sourced: sql<boolean>`coalesce(${application.sourcerId} = ${scopes.userId}, false)`,
    })
    .from(application)
    .where(and(eq(application.id, applicationId), scopes.read))
    .limit(1);
  return row ?? null;
}

export async function listApplicationLetters(
  db: DbExecutor,
  applicationId: string,
) {
  return db
    .select({
      id: notificationDelivery.id,
      interviewId: notificationDelivery.entityId,
      type: notificationDelivery.type,
      status: notificationDelivery.status,
      reasonCode: notificationDelivery.reasonCode,
      lastErrorCode: notificationDelivery.lastErrorCode,
      revision: notificationDelivery.revision,
      createdAt: notificationDelivery.createdAt,
      sentAt: notificationDelivery.sentAt,
      manualSentOn: notificationDelivery.manualSentOn,
      manualById: appUser.id,
      manualByName: appUser.fullName,
      interviewStatus: interview.status,
      interviewRevision: interview.scheduleRevision,
      startsAt: interview.scheduledAt,
    })
    .from(notificationDelivery)
    .innerJoin(interview, eq(interview.id, notificationDelivery.entityId))
    .leftJoin(appUser, eq(appUser.id, notificationDelivery.manualBy))
    .where(isLetterOf(applicationId))
    .orderBy(
      desc(notificationDelivery.createdAt),
      desc(notificationDelivery.revision),
      sql`coalesce(substring(${notificationDelivery.dedupeKey} from ':r([0-9]+)$')::int, 0) desc`,
    )
    .limit(LIST_LIMIT);
}
export type LetterRow = Awaited<
  ReturnType<typeof listApplicationLetters>
>[number];

export async function countInterviewLetters(
  db: DbExecutor,
  letter: {
    readonly applicationId: string;
    readonly interviewId: string;
    readonly revision: number;
  },
): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(notificationDelivery)
    .where(
      and(
        isLetterOf(letter.applicationId),
        eq(notificationDelivery.entityId, letter.interviewId),
        eq(notificationDelivery.revision, letter.revision),
      ),
    );
  return row!.total;
}

export async function markDeliverySent(
  db: DbExecutor,
  id: string,
  mark: {
    readonly sentOn: string;
    readonly userId: string;
    readonly now: Date;
  },
): Promise<boolean> {
  const rows = await db
    .update(notificationDelivery)
    .set({
      status: 'SENT_MANUALLY',
      manualSentOn: mark.sentOn,
      manualBy: mark.userId,
      updatedAt: mark.now,
    })
    .where(
      and(
        eq(notificationDelivery.id, id),
        sql`${notificationDelivery.status} <> 'SENT_MANUALLY'`,
      ),
    )
    .returning({ id: notificationDelivery.id });
  return rows.length > 0;
}

export async function findLatestCancelledInterview(
  db: DbExecutor,
  applicationId: string,
) {
  const [row] = await db
    .select({
      status: interview.status,
      startsAt: interview.scheduledAt,
      candidateName: candidate.fullName,
    })
    .from(interview)
    .innerJoin(application, eq(application.id, interview.applicationId))
    .innerJoin(candidate, eq(candidate.id, application.candidateId))
    .where(
      and(
        eq(interview.applicationId, applicationId),
        eq(interview.kind, 'TL_INTERVIEW'),
      ),
    )
    .orderBy(desc(interview.createdAt), desc(interview.id))
    .limit(1);
  return row ?? null;
}
