import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GET } from '../../app/api/v1/applications/[applicationId]/probation/route';
import { probationViewSchema } from '../../lib/schemas/probation';
import { boardQuerySchema } from '../../lib/schemas/application-board';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { demoApplicationId } from '../../server/db/seed/candidates';
import { DEMO_USERS, DEMO_VERTICALS, demoId } from '../../server/db/seed/index';
import { fixedClock } from '../../server/domain/clock';
import { listApplicationBoard } from '../../server/services/application-board';
import { getApplicationProbation } from '../../server/services/probation-read';
import { offerFixtures, terms } from './offer-fixtures';
import { allowHandMadeApplications } from '../support/hand-made-applications';
import {
  apiRequest,
  createRouteDatabase,
  signInIdentity,
} from './route-session';

const holder = vi.hoisted(() => ({
  db: undefined as unknown,
  identity: null as unknown,
}));

vi.mock('../../server/context/app', () => ({
  appContextDependencies: {
    db: () => holder.db,
    clock: { now: () => new Date('2026-11-16T08:00:00Z') },
    verifyIdentity: async () => holder.identity,
  },
}));

const ADMIN = 'admin@demo';
const HEAD = 'head.recruiter.gambling@demo';
const REC1 = 'recruiter1.gambling@demo';
const REC2 = 'recruiter2.gambling@demo';
const RECC = 'recruiter.crypto@demo';
const HEAD_HR = 'head.hr@demo';
const HR = 'hr@demo';
const VASYL = 'vasyl.tl@demo';
const TARAS = 'taras.tl@demo';
const TL_CRYPTO = 'tl.crypto@demo';
const FINANCE = 'finance@demo';

const IHOR = demoApplicationId('ihor-bondarenko', 0);
const OLHA = demoApplicationId('olha-kovalchuk', 0);
const DENYS = demoApplicationId('denys-hryhorenko', 0);
const FAIL_COMMENT =
  'Не виконав план першого місяця після двох зустрічей з тімлідом.';
const TODAY = '2026-11-16T08:00:00Z';

let db: Awaited<ReturnType<typeof createRouteDatabase>>;
let atOffer: string;

type Roles = readonly { role: string; verticalId: string | null }[];

function context(email: string, at = TODAY, roles?: Roles): RequestContext {
  return {
    requestId: randomUUID(),
    ip: null,
    userAgent: null,
    mutationId: null,
    identity: {
      authUserId: randomUUID(),
      sessionId: randomUUID(),
      aal: 'aal2',
    },
    auth: buildAuthContext({
      userId: demoId(`user:${email}`) as UserId,
      roles: roles ?? DEMO_USERS.find((u) => u.email === email)!.roles,
      aal: 'aal2',
      timezone: 'Europe/Kyiv',
    }),
    db: drizzle(db.runtime, { schema }),
    clock: fixedClock(new Date(at)),
  };
}

const view = async (email: string, id: string, at?: string, roles?: Roles) =>
  probationViewSchema.parse(
    await getApplicationProbation(context(email, at, roles), id),
  );
const actionsOf = async (
  email: string,
  id: string,
  at?: string,
  roles?: Roles,
) => (await view(email, id, at, roles)).actions;
const offered = (
  action: string,
  commentRequired = false,
  disabledFrom: string | null = null,
) => ({ action, commentRequired, disabledFrom });
const notFound = (email: string, id: string) =>
  expect(view(email, id)).rejects.toMatchObject({ status: 404 });

beforeAll(async () => {
  process.env.APP_URL = 'http://localhost:3000';
  db = await createRouteDatabase();
  await allowHandMadeApplications(db.admin);
  holder.db = drizzle(db.runtime, { schema });
  await db.admin`update app.app_user set activated_at = now()
    where id = ${demoId('user:vasyl.tl@demo')}`;
  const [row] = await db.admin<{ id: string }[]>`
    select a.id from app.application a
    join app.vacancy v on v.id = a.vacancy_id
    join app.candidate c on c.id = a.candidate_id
    where a.stage = 'OFFER' and a.vertical_id = ${DEMO_VERTICALS.gambling}
      and v.status = 'OPEN' and c.deleted_at is null and a.deleted_at is null
    order by a.id limit 1`;
  atOffer = row!.id;
  const fix = await offerFixtures(db.admin);
  await db.admin`insert into app.offer ${db.admin({
    ...terms,
    ...fix.sent,
    probation_days: 60,
    application_id: atOffer,
    version_no: 1,
    created_by: fix.userId,
    status: 'ACCEPTED',
    accepted_at: '2026-11-10T10:00:00Z',
    confirmed_start_date: '2026-11-20',
    answered_on: '2026-11-10',
  })}`;
}, 300_000);
afterAll(() => db.drop());

describe('probation view readers [PROB-01, ADR-030 §7, §9]', () => {
  it.each([
    [ADMIN, [offered('pass'), offered('fail'), offered('correct', true)]],
    [HEAD_HR, [offered('pass'), offered('fail')]],
    [VASYL, [offered('pass'), offered('fail')]],
    [HR, []],
    [HEAD, []],
    [REC1, []],
  ])('%s reads the day 35 probation with own actions', async (email, list) => {
    const result = await view(email, IHOR);
    expect(result.probation).toEqual({
      status: 'ACTIVE',
      startDate: '2026-10-13',
      days: 90,
      plannedEndDate: '2027-01-10',
      actualEndDate: null,
      progress: { day: 35, length: 90, daysLeft: 55, phase: 'RUNNING' },
    });
    expect(result).toMatchObject({
      plannedFirstDay: null,
      plannedDays: null,
      reason: null,
      comment: null,
      actions: list,
    });
    expect(JSON.stringify(result)).not.toMatch(/salary|amount|currency/i);
  });

  it.each([REC2, TARAS, TL_CRYPTO, RECC, FINANCE])(
    '%s gets 404',
    async (email) => {
      await notFound(email, IHOR);
    },
  );

  it('answers 404 for an unknown or malformed id', async () => {
    await notFound(ADMIN, randomUUID());
    await notFound(ADMIN, 'bad');
  });

  it('keeps each grant in its own scope: Head HR elsewhere gives no override here', async () => {
    const roles: Roles = [
      { role: 'TEAM_LEAD', verticalId: DEMO_VERTICALS.gambling },
      { role: 'HEAD_HR', verticalId: DEMO_VERTICALS.crypto },
    ];
    const early = '2026-10-23T08:00:00Z';
    expect(await actionsOf(VASYL, IHOR, early, roles)).toEqual([
      offered('pass', false, '2026-11-12'),
      offered('fail'),
    ]);
    expect(await actionsOf(HEAD_HR, IHOR, early)).toEqual([
      offered('pass', true),
      offered('fail'),
    ]);
    await expect(
      getApplicationProbation(context(TARAS, early, roles), IHOR),
    ).rejects.toMatchObject({ status: 404 });
  });

  it.each([
    ['2027-01-10T08:00:00Z', 'LAST_DAY', 0],
    ['2027-01-11T08:00:00Z', 'OVERDUE', 0],
  ])('reports the phase at %s', async (at, phase, daysLeft) => {
    const result = await view(VASYL, IHOR, at);
    expect(result.probation?.progress).toMatchObject({ phase, daysLeft });
  });

  it('after the end only Admin may still fail, with a comment', async () => {
    const late = '2027-01-11T08:00:00Z';
    expect(await actionsOf(VASYL, IHOR, late)).toEqual([offered('pass')]);
    expect(await actionsOf(ADMIN, IHOR, late)).toEqual([
      offered('pass'),
      offered('fail', true),
      offered('correct', true),
    ]);
  });
});

describe('closed probation [PROB-02..04, D283]', () => {
  it('shows a passed probation and offers undo to Admin for 7 days', async () => {
    const result = await view(ADMIN, OLHA, '2026-11-09T08:00:00Z');
    expect(result.probation).toMatchObject({
      status: 'PASSED',
      actualEndDate: '2026-11-06',
      progress: null,
    });
    expect(result).toMatchObject({
      reason: null,
      comment: null,
      actions: [offered('undo', true)],
    });
    expect(await actionsOf(ADMIN, OLHA)).toEqual([]);
    expect(await actionsOf(VASYL, OLHA, '2026-11-09T08:00:00Z')).toEqual([]);
  });

  it.each([ADMIN, HEAD, REC2, HEAD_HR, HR, VASYL])(
    '%s reads the reason and comment of a failed probation',
    async (email) => {
      expect(await view(email, DENYS)).toMatchObject({
        probation: { status: 'FAILED', actualEndDate: '2026-11-05' },
        reason: {
          code: 'PROBATION_REQUIREMENTS_NOT_MET',
          label: 'Не відповідає вимогам',
        },
        comment: FAIL_COMMENT,
      });
    },
  );

  it.each([REC1, TARAS, FINANCE])(
    '%s does not read the failed probation',
    async (email) => {
      await notFound(email, DENYS);
    },
  );

  it('withholds undo while the person has another active application for the position', async () => {
    const at = '2026-11-09T08:00:00Z';
    expect(await actionsOf(ADMIN, DENYS, at)).toEqual([offered('undo', true)]);
    const [other] = await db.admin<{ id: string }[]>`insert into app.application
      (candidate_id, vacancy_id, vertical_id, position_id, stage, max_stage_reached,
        owner_id, sourcer_id, source_type, stage_entered_at, last_activity_at, created_by,
        bonus_amount_minor, bonus_scheme, bonus_fixed_at)
      select a.candidate_id, v.id, a.vertical_id, a.position_id, 'NEW', 1,
        a.owner_id, a.sourcer_id, 'DIRECT', now(), now(), a.owner_id,
        terms.amount, case when terms.amount is not null then p.bonus_scheme end, now()
      from app.application a join app.vacancy v on v.position_id = a.position_id
        and v.vertical_id = a.vertical_id and v.id <> a.vacancy_id and v.status = 'OPEN'
      join app.position p on p.id = v.position_id
      cross join lateral (select case when p.bonus_scheme is null then null
        when v.bonus_override then v.bonus_amount_minor
        else p.bonus_amount_minor end as amount) terms
      where a.id = ${DENYS} order by v.id limit 1 returning id`;
    expect(await actionsOf(ADMIN, DENYS, at)).toEqual([]);
    await db.admin`update app.application set deleted_at = now(),
      deleted_by = ${demoId(`user:${ADMIN}`)}, delete_reason = 'test'
      where id = ${other!.id}`;
  });
});

describe('before the first day [PROB-01, D284]', () => {
  it.each([
    [ADMIN, ['confirmFirstDay', 'noShow']],
    [HEAD_HR, ['confirmFirstDay', 'noShow']],
    [HR, ['confirmFirstDay', 'noShow']],
    [HEAD, ['noShow']],
  ])('%s sees the accepted offer without a probation', async (email, list) => {
    const result = await view(email, atOffer, '2026-11-20T08:00:00Z');
    expect(result).toMatchObject({
      plannedFirstDay: '2026-11-20',
      plannedDays: expect.any(Number),
      probation: null,
      reason: null,
      comment: null,
    });
    expect(result.actions.map(({ action }) => action)).toEqual(list);
  });

  it('offers no «did not come» before the planned day', async () => {
    expect(await actionsOf(HR, atOffer)).toEqual([offered('confirmFirstDay')]);
  });

  it('flags a vacancy whose places are all taken', async () => {
    const [before] = await db.admin<{ id: string; headcount: number }[]>`
      select v.id, v.headcount from app.vacancy v
      join app.application a on a.vacancy_id = v.id where a.id = ${IHOR}`;
    expect((await view(ADMIN, IHOR)).placesTaken).toBe(false);
    await db.admin`update app.vacancy set headcount = 1 where id = ${before!.id}`;
    expect((await view(ADMIN, IHOR)).placesTaken).toBe(true);
    await db.admin`update app.vacancy set headcount = ${before!.headcount}
      where id = ${before!.id}`;
  });

  it('reads the no-show reason and comment', async () => {
    await db.admin`update app.application set stage = 'REJECTED',
      closed_at = ${TODAY}, closed_by = ${demoId(`user:${HR}`)},
      closed_from_stage = 'OFFER', closed_reason_code = 'FIRST_DAY_NO_SHOW'
      where id = ${atOffer}`;
    await db.admin`with event as (
      insert into app.entity_event (occurred_at, actor_kind, actor_id, type,
        vertical_id, vacancy_id, candidate_id, application_id, subject_type,
        subject_id, payload)
      select ${TODAY}::timestamptz, 'USER', ${demoId(`user:${HR}`)}::uuid,
        'application.stage_changed', a.vertical_id, a.vacancy_id, a.candidate_id,
        a.id, 'application', a.id::text,
        '{"v":1,"from":"OFFER","to":"REJECTED","via":"FIRST_DAY_NO_SHOW"}'::jsonb
      from app.application a where a.id = ${atOffer} returning id)
      insert into app.entity_event_pii (event_id, data)
      select id, '{"comment":"Не відповідає на дзвінки"}'::jsonb from event`;
    expect(await view(HR, atOffer)).toMatchObject({
      probation: null,
      reason: { code: 'FIRST_DAY_NO_SHOW', label: 'Не вийшов на роботу' },
      comment: 'Не відповідає на дзвінки',
      actions: [],
    });
  });
});

describe('board probation progress [PROB-01]', () => {
  it('adds progress to probation cards only and nothing without a row', async () => {
    const read = async () =>
      (
        await listApplicationBoard(
          context(ADMIN),
          boardQuerySchema.parse({ verticalId: DEMO_VERTICALS.gambling }),
        )
      ).columns.flatMap(({ items }) => items);
    const cards = await read();
    expect(cards.find(({ id }) => id === IHOR)?.probation).toEqual({
      day: 35,
      length: 90,
      daysLeft: 55,
      phase: 'RUNNING',
    });
    expect(
      cards.filter((card) => card.stage !== 'PROBATION' && card.probation),
    ).toEqual([]);
    await db.admin.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`delete from app.probation where application_id = ${IHOR}`;
    });
    expect((await read()).find(({ id }) => id === IHOR)).not.toHaveProperty(
      'probation',
    );
    expect(await view(ADMIN, IHOR)).toMatchObject({
      probation: null,
      actions: [],
    });
  });
});

describe('probation route [ADR-030 §4]', () => {
  const get = (id: string) =>
    GET(apiRequest('GET', `/applications/${id}/probation`), {
      params: Promise.resolve({ applicationId: id }),
    });

  it('answers the view and never lets it be cached', async () => {
    holder.identity = await signInIdentity(db, VASYL);
    const response = await get(OLHA);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(probationViewSchema.parse(await response.json()).probation).not.toBe(
      null,
    );
  });

  it('answers 404 to Finance and to another Team Lead', async () => {
    for (const email of [FINANCE, TARAS]) {
      holder.identity = await signInIdentity(db, email);
      expect((await get(OLHA)).status).toBe(404);
    }
  });

  it('answers 404 for a deleted candidate', async () => {
    holder.identity = await signInIdentity(db, VASYL);
    await db.admin`update app.candidate set deleted_at = now(),
      deleted_by = ${demoId(`user:${ADMIN}`)}, delete_reason = 'test'
      where id = (select candidate_id from app.application where id = ${OLHA})`;
    expect((await get(OLHA)).status).toBe(404);
  });
});
