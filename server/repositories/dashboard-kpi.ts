import { sql, type SQL } from 'drizzle-orm';
import { ACTIVE_APPLICATION_STAGES } from '../../lib/candidate-options';
import {
  dashboardKpiSchema,
  type DashboardKpi,
} from '../../lib/schemas/dashboard';
import type { DbExecutor } from '../db';
import { application, candidate, entityEvent, vacancy } from '../db/schema';

export interface DashboardKpiScopes {
  readonly now: Date;
  readonly application: SQL;
  readonly candidate: SQL | null;
  readonly vacancy: SQL | null;
}

const KYIV = sql`'Europe/Kyiv'`;
const none = sql`null::integer`;

const stages = (list: readonly string[]) =>
  sql.join(
    list.map((stage) => sql`${stage}`),
    sql`, `,
  );

export async function readDashboardKpi(
  db: Pick<DbExecutor, 'execute'>,
  scopes: DashboardKpiScopes,
): Promise<DashboardKpi> {
  const { application: readable, candidate: candidateReadable } = scopes;
  const nowText = scopes.now.toISOString();
  const monthStart = sql`(date_trunc('month', ${nowText}::timestamptz at time zone ${KYIV}) at time zone ${KYIV})`;
  const monthEnd = sql`((date_trunc('month', ${nowText}::timestamptz at time zone ${KYIV}) + interval '1 month') at time zone ${KYIV})`;
  const visible = candidateReadable
    ? sql`from ${application} join ${candidate} on ${candidate.id} = ${application.candidateId} where ${readable} and ${candidateReadable}`
    : null;
  const rows = await db.execute(sql`select
    ${
      visible
        ? sql`(select count(distinct ${application.candidateId})::integer ${visible} and ${application.stage} in (${stages(ACTIVE_APPLICATION_STAGES)}))`
        : none
    } as "candidates",
    ${
      scopes.vacancy
        ? sql`(select count(*)::integer from ${vacancy} where ${vacancy.deletedAt} is null and ${scopes.vacancy})`
        : none
    } as "openVacancies",
    ${
      visible
        ? sql`(select count(distinct ${application.candidateId})::integer ${visible} and ${application.stage} = 'TL_INTERVIEW')`
        : none
    } as "interviews",
    ${
      visible
        ? sql`(select count(distinct ${entityEvent.applicationId})::integer from ${entityEvent}
            join ${application} on ${application.id} = ${entityEvent.applicationId}
            join ${candidate} on ${candidate.id} = ${application.candidateId}
            where ${entityEvent.type} = 'application.stage_changed'
              and ${entityEvent.payload}->>'from' = 'OFFER'
              and ${entityEvent.payload}->>'to' = 'PROBATION'
              and ${entityEvent.occurredAt} >= ${monthStart}
              and ${entityEvent.occurredAt} < ${monthEnd}
              and ${readable} and ${candidateReadable})`
        : none
    } as "startedThisMonth"`);
  return dashboardKpiSchema.parse(rows[0]);
}
