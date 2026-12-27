import { sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { POLYGRAPH_STATUSES } from '../../lib/polygraph-options';
import type { PolygraphQueueScopes } from '../authz/task-scope';
import type { DbExecutor } from '../db';
import {
  application,
  appUser,
  candidate,
  polygraph,
  vacancy,
} from '../db/schema';
import { openPolygraphStatusList } from './polygraph';

const exactInstant = (column: SQL) =>
  sql`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

const rowSchema = z.object({
  application_id: z.uuid(),
  candidate_id: z.uuid(),
  candidate_name: z.string().nullable(),
  vacancy_number: z.string(),
  vacancy_title: z.string(),
  status: z.enum(POLYGRAPH_STATUSES),
  scheduled_at: z.iso.datetime().nullable(),
  hr_name: z.string().nullable(),
  cursor: z.string(),
});
export type PolygraphQueueRow = z.output<typeof rowSchema>;

const liveVacancy = sql`exists (select 1 from ${vacancy}
  where ${vacancy.id} = ${application.vacancyId} and ${vacancy.deletedAt} is null)`;

const atPolygraph = (scopes: PolygraphQueueScopes, scope: SQL) =>
  sql`${scopes.read} and ${scopes.candidate} and ${scope}
    and ${application.stage} = 'POLYGRAPH' and ${liveVacancy}`;

function visibleAttempts(scopes: PolygraphQueueScopes, me: string): SQL {
  const either = [scopes.head, scopes.hr].filter((scope) => scope !== null);
  const arms = [
    sql`(${polygraph.status} = 'UNASSIGNED' and (${sql.join(either, sql` or `)}))`,
  ];
  if (scopes.head)
    arms.push(sql`(${polygraph.status} = 'PENDING_REVIEW' and ${scopes.head})`);
  if (scopes.hr)
    arms.push(sql`(${polygraph.hrUserId} = ${me} and ${scopes.hr})`);
  return sql`(${sql.join(arms, sql` or `)})`;
}

export function polygraphQueueSql(
  scopes: PolygraphQueueScopes,
  me: string,
  limit: number,
  cursor: string | undefined,
): SQL {
  const group = scopes.head
    ? sql`case when ${polygraph.status} = 'UNASSIGNED' then 0 else 1 end`
    : sql`0`;
  const time = sql`coalesce(${polygraph.scheduledAt}, 'infinity'::timestamptz)`;
  const [afterGroup, afterTime, afterEntry, afterId] = cursor?.split('_') ?? [];
  const after = cursor
    ? sql`and (${group}, ${time}, ${application.stageEnteredAt}, ${application.id})
        > (${Number(afterGroup)}::int, ${afterTime}::timestamptz, ${afterEntry}::timestamptz, ${afterId}::uuid)`
    : sql``;
  return sql`select page.application_id, page.candidate_id, page.candidate_name,
      ${vacancy.publicNo}::text as vacancy_number,
      ${vacancy.title} as vacancy_title, page.status,
      ${exactInstant(sql`page.scheduled_at`)} as scheduled_at,
      ${appUser.fullName} as hr_name,
      concat_ws('_', page.grp, coalesce(${exactInstant(sql`page.scheduled_at`)}, 'infinity'),
        ${exactInstant(sql`page.entered_at`)}, page.application_id) as cursor
    from (select ${application.id} as application_id, ${application.candidateId} as candidate_id,
        ${candidate.fullName} as candidate_name, ${application.vacancyId} as vacancy_id,
        ${polygraph.status} as status, ${polygraph.scheduledAt} as scheduled_at,
        ${polygraph.hrUserId} as hr_user_id, ${application.stageEnteredAt} as entered_at,
        ${group} as grp, ${time} as sort_at
      from ${polygraph}
      join ${application} on ${application.id} = ${polygraph.applicationId}
      join ${candidate} on ${candidate.id} = ${application.candidateId}
      where ${polygraph.status} in ${openPolygraphStatusList}
        and ${visibleAttempts(scopes, me)}
        and ${atPolygraph(scopes, sql`true`)} ${after}
      order by grp, sort_at, entered_at, application_id
      limit ${limit}) page
    join ${vacancy} on ${vacancy.id} = page.vacancy_id
    left join ${appUser} on ${appUser.id} = page.hr_user_id
    order by page.grp, page.sort_at, page.entered_at, page.application_id`;
}

export async function listPolygraphQueueRows(
  db: Pick<DbExecutor, 'execute'>,
  query: SQL,
): Promise<PolygraphQueueRow[]> {
  const rows = await db.execute(query);
  return rows.map((row) => rowSchema.parse(row));
}

export async function hasCandidatesAtPolygraph(
  db: Pick<DbExecutor, 'execute'>,
  scopes: PolygraphQueueScopes,
  scope: SQL,
): Promise<boolean> {
  const rows = await db.execute(sql`select exists (
    select 1 from ${application}
    join ${candidate} on ${candidate.id} = ${application.candidateId}
    where ${atPolygraph(scopes, scope)}) as found`);
  return rows[0]?.found === true;
}
