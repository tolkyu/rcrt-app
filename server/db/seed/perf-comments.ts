import { sql } from 'drizzle-orm';
import type { drizzle } from 'drizzle-orm/postgres-js';
import type * as schema from '../schema';

type Tx = Parameters<
  Parameters<ReturnType<typeof drizzle<typeof schema>>['transaction']>[0]
>[0];

export const PERF_COMMENTS = { total: 30_000, hotApplication: 200, notes: 50 };

export async function seedPerfComments(
  tx: Tx,
  verticalIds: readonly string[],
): Promise<void> {
  const verticals = sql.join(
    verticalIds.map((id) => sql`${id}::uuid`),
    sql`, `,
  );
  const others = PERF_COMMENTS.total - PERF_COMMENTS.hotApplication;
  await tx.execute(sql`
    with target as (
      select id, owner_id, team_lead_id, created_at,
        row_number() over (order by id) as position
      from app.application
      where vertical_id in (${verticals}) and deleted_at is null
        and team_lead_id is not null
      order by id limit ${Math.ceil(others / 3) + 1}
    ), planned as (
      select t.id as application_id, t.created_at, t.owner_id, t.team_lead_id, n
      from target t cross join lateral generate_series(1,
        case when t.position = 1 then ${PERF_COMMENTS.hotApplication}::int else 3 end) n
    ), numbered as (
      select *, row_number() over (order by application_id, n) as seq
      from planned order by seq limit ${PERF_COMMENTS.total}
    )
    insert into app.comment
      (id, application_id, author_id, created_at, version, deleted_at, deleted_by)
    select md5('perf:comment:' || seq)::uuid, application_id,
      case when n % 2 = 0 then team_lead_id else owner_id end,
      created_at + n * interval '1 minute',
      case when seq % 20 = 0 or seq % 50 = 1 then 2 else 1 end,
      case when seq % 50 = 1 then created_at + (n + 1) * interval '1 minute' end,
      case when seq % 50 = 1 then
        case when n % 2 = 0 then team_lead_id else owner_id end end
    from numbered`);
  await tx.execute(sql`
    insert into app.comment_revision (comment_id, revision_no, body, written_at)
    select c.id, r.no, 'Коментар для навантажувальної перевірки, редакція ' || r.no,
      c.created_at + (r.no - 1) * interval '1 minute'
    from app.comment c
    join app.application a on a.id = c.application_id
    cross join lateral generate_series(1,
      case when c.version = 2 and c.deleted_at is null then 2 else 1 end) r(no)
    where a.vertical_id in (${verticals})`);
  await tx.execute(sql`
    insert into app.comment_mention (comment_id, user_id, added_at)
    select c.id,
      case when c.author_id = a.owner_id then a.team_lead_id else a.owner_id end,
      c.created_at
    from app.comment c join app.application a on a.id = c.application_id
    where a.vertical_id in (${verticals})
      and ('x' || substr(md5(c.id::text), 1, 6))::bit(24)::int % 6 = 0`);
  await tx.execute(sql`
    with target as (
      select candidate_id, owner_id, created_at,
        row_number() over (order by id) as position
      from app.application
      where vertical_id in (${verticals}) and deleted_at is null
      order by id limit 3000
    )
    insert into app.private_note
      (candidate_id, author_id, body, created_at, updated_at, deleted_at)
    select candidate_id, owner_id, 'Нотатка для навантажувальної перевірки',
      created_at + n * interval '1 minute', created_at + n * interval '1 minute',
      case when position % 10 = 0 then created_at + interval '1 day' end
    from target cross join lateral generate_series(1,
      case when position = 1 then ${PERF_COMMENTS.notes}::int else 1 end) n`);
}
