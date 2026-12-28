import { and, desc, eq, sql, type SQL } from 'drizzle-orm';
import type { HistoryEventType } from '../../lib/candidate-history';
import type { HistoryCursor } from '../security/candidate-cursor';
import type { DbExecutor } from '../db';
import { appUser, entityEvent } from '../db/schema';
import { movedVacancyNumber } from './vacancy-history';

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
    .where(
      and(
        scope,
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
