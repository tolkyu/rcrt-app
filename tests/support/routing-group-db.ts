import { positionNameKey } from '../../lib/position-name';
import { formatVacancyNumber } from '../../lib/schemas/vacancy';
import { DEMO_VERTICALS, demoId } from '../../server/db/seed';
import { withOwner } from './vacancy-request-db';

const TITLE = 'Медіабаєр — Google';
const LEAD_EMAIL = 'e2e-r14.lead@fixture.test';
const OPENED_AT = '2026-11-02T09:00:00Z';

type Email =
  | 'recruiter1.gambling@demo'
  | 'recruiter2.gambling@demo'
  | 'vasyl.tl@demo'
  | 'taras.tl@demo';

const userId = (email: Email | 'head.recruiter.gambling@demo') =>
  demoId(`user:${email}`);

export const removeRoutingGroup = () =>
  withOwner(async (sql) => {
    const positions = sql`select id from app.position where name_key = ${positionNameKey(TITLE)}`;
    const vacancies = sql`select id from app.vacancy where position_id in (${positions})`;
    await sql`delete from app.vacancy_stage_count where vacancy_id in (${vacancies})`;
    await sql`delete from app.vacancy_recruiter where vacancy_id in (${vacancies})`;
    await sql`delete from app.vacancy where position_id in (${positions})`;
    await sql`delete from app.position where name_key = ${positionNameKey(TITLE)}`;
    await sql`delete from app.user_role where user_id in (select id from app.app_user where email = ${LEAD_EMAIL})`;
    await sql`delete from app.app_user where email = ${LEAD_EMAIL}`;
    await sql`update app.vertical set auto_routing_enabled = true where id = ${DEMO_VERTICALS.gambling}`;
  });

export const switchRoutingOff = () =>
  withOwner(
    (sql) =>
      sql`update app.vertical set auto_routing_enabled = false where id = ${DEMO_VERTICALS.gambling}`,
  );

/** Own position, so the seeded vacancies never enter the group and the four rows are always the same. */
export const addRoutingGroup = () =>
  withOwner(async (sql) => {
    const head = userId('head.recruiter.gambling@demo');
    const [position] = await sql<{ id: string }[]>`
      insert into app.position (vertical_id, name, name_key, created_by)
      values (${DEMO_VERTICALS.gambling}, ${TITLE}, ${positionNameKey(TITLE)}, ${head})
      returning id`;
    const [inactive] = await sql<{ id: string }[]>`
      insert into app.app_user (email, full_name, activated_at, is_active, deactivated_at)
      values (${LEAD_EMAIL}, 'Ігор Бондаренко', ${OPENED_AT}, false, ${OPENED_AT})
      returning id`;
    await sql`
      insert into app.user_role (user_id, role, vertical_id)
      values (${inactive!.id}, 'TEAM_LEAD', ${DEMO_VERTICALS.gambling})`;

    const add = async (
      order: number,
      teamLeadId: string | null,
      recruiter: Email,
      override: number | null = null,
    ) => {
      const createdAt = `2026-11-0${order}T09:00:00Z`;
      const [row] = await sql<{ id: string; publicNo: string }[]>`
        insert into app.vacancy (
          vertical_id, position_id, title, team_lead_id, recruiter_initiated, status,
          headcount, tl_priority_override, opened_at, created_by, created_at, updated_at
        ) values (
          ${DEMO_VERTICALS.gambling}, ${position!.id}, ${TITLE}, ${teamLeadId},
          ${teamLeadId === null}, 'OPEN', 1, ${override}, ${OPENED_AT}, ${head},
          ${createdAt}, ${createdAt}
        ) returning id, public_no::text as "publicNo"`;
      await sql`
        insert into app.vacancy_recruiter (vacancy_id, user_id, assigned_by, assigned_at)
        values (${row!.id}, ${userId(recruiter)}, ${head}, ${OPENED_AT})`;
      return {
        id: row!.id,
        number: formatVacancyNumber(BigInt(row!.publicNo)),
      };
    };

    const present = await add(
      1,
      userId('taras.tl@demo'),
      'recruiter1.gambling@demo',
      0,
    );
    const full = await add(
      2,
      userId('vasyl.tl@demo'),
      'recruiter2.gambling@demo',
    );
    const own = await add(3, null, 'recruiter1.gambling@demo');
    const idle = await add(4, inactive!.id, 'recruiter1.gambling@demo');
    await sql`
      insert into app.vacancy_stage_count (vacancy_id, stage, count)
      values (${full.id}, 'PROBATION', 1)`;
    return { present, full, own, idle };
  });
