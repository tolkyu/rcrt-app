import { and, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { HistoryEventType } from '../../lib/candidate-history';
import type { HistoryCursor } from '../security/candidate-cursor';
import type { DbExecutor } from '../db';
import {
  appUser,
  application,
  entityEvent,
  entityEventPii,
  rejectionReason,
} from '../db/schema';
import { movedVacancyNumber, notProbationCompanion } from './vacancy-history';

export function candidateEventsQuery(
  db: DbExecutor,
  input: {
    readonly scope: SQL;
    readonly types: readonly HistoryEventType[];
    readonly vacancyReadable: SQL;
    readonly declineReasonReadable: SQL;
    readonly offerFileReadable: SQL;
    readonly cursor: HistoryCursor | null;
    readonly limit: number;
  },
) {
  const { scope, types, vacancyReadable, cursor, limit } = input;
  const { declineReasonReadable, offerFileReadable } = input;
  return db
    .select({
      id: entityEvent.id,
      type: entityEvent.type,
      occurredAt: entityEvent.occurredAt,
      applicationId: entityEvent.applicationId,
      payload: entityEvent.payload,
      declineReasonReadable: sql<boolean>`${declineReasonReadable}`,
      offerFileReadable: sql<boolean>`${offerFileReadable}`,
      teamLeadFrom: sql<
        string | null
      >`case when ${entityEvent.type} = 'application.team_lead_changed' then (select u.full_name from ${appUser} u where u.id::text = ${entityEvent.payload}->>'from') end`,
      teamLeadTo: sql<
        string | null
      >`case when ${entityEvent.type} = 'application.team_lead_changed' then (select u.full_name from ${appUser} u where u.id::text = ${entityEvent.payload}->>'to') end`,
      comment: sql<
        string | null
      >`case when ${entityEvent.type} like 'probation.%' or ${entityEvent.type} = 'application.force_moved' or ${entityEvent.payload}->>'via' = 'FIRST_DAY_NO_SHOW' then ${entityEventPii.data}->>'comment' end`,
      reason: sql<
        string | null
      >`case when ${entityEvent.type} = 'probation.failed' then (select r.label_uk from ${rejectionReason} r where r.code = ${entityEvent.payload}->>'reasonCode') end`,
      movedFrom: movedVacancyNumber(vacancyReadable, 'fromVacancyId'),
      movedTo: movedVacancyNumber(vacancyReadable, 'toVacancyId'),
      actor: {
        id: appUser.id,
        fullName: appUser.fullName,
        isActive: appUser.isActive,
      },
    })
    .from(entityEvent)
    .leftJoin(appUser, eq(appUser.id, entityEvent.actorId))
    .leftJoin(entityEventPii, eq(entityEventPii.eventId, entityEvent.id))
    .where(
      and(
        scope,
        notProbationCompanion,
        sql`${entityEvent.type} in (${sql.join(
          types.map((type) => sql`${type}`),
          sql`, `,
        )})`,
        cursor
          ? sql`(${entityEvent.occurredAt}, ${entityEvent.id}) < (${cursor.occurredAt.toISOString()}::timestamptz, ${cursor.eventId.toString()}::bigint)`
          : undefined,
      ),
    )
    .orderBy(desc(entityEvent.occurredAt), desc(entityEvent.id))
    .limit(limit);
}

export function candidateStageEventsQuery(
  db: DbExecutor,
  candidateId: string,
  applicationReadable: SQL,
) {
  const to = sql<string | null>`${entityEvent.payload}->>'to'`;
  return db
    .selectDistinctOn([entityEvent.applicationId, entityEvent.type, to], {
      id: entityEvent.id,
      applicationId: entityEvent.applicationId,
      type: sql<
        | 'application.created'
        | 'application.stage_changed'
        | 'application.force_moved'
      >`${entityEvent.type}`,
      occurredAt: entityEvent.occurredAt,
      to,
      sourceType: sql<string | null>`${entityEvent.payload}->>'sourceType'`,
      actor: {
        id: appUser.id,
        fullName: appUser.fullName,
        isActive: appUser.isActive,
      },
    })
    .from(application)
    .innerJoin(entityEvent, eq(entityEvent.applicationId, application.id))
    .leftJoin(appUser, eq(appUser.id, entityEvent.actorId))
    .where(
      and(
        eq(application.candidateId, candidateId),
        applicationReadable,
        inArray(entityEvent.type, [
          'application.created',
          'application.stage_changed',
          'application.force_moved',
        ]),
        eq(entityEvent.sensitivity, 'GENERAL'),
      ),
    )
    .orderBy(
      entityEvent.applicationId,
      entityEvent.type,
      to,
      desc(entityEvent.occurredAt),
      desc(entityEvent.id),
    );
}
