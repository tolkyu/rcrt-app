import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { CreateBonusChangeInput } from '../../lib/schemas/bonus';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { fixedClock } from '../../server/domain/clock';
import { changeBonus, listPositionBonuses } from '../../server/services/bonus';
import {
  approveBonusChange,
  declineBonusChange,
  listBonusChangeRequests,
  withdrawBonusChange,
} from '../../server/services/bonus-requests';
import { fillIfFull } from '../../server/services/shared/vacancy-fill';
import { getVacancyBonus } from '../../server/services/vacancy-bonus';
import {
  deleteVacancy,
  previewVacancyDelete,
} from '../../server/services/vacancy-delete';
import { listVacancyHistoryPage } from '../../server/services/vacancy-history';
import { changeVacancyStatus } from '../../server/services/vacancy-status';
import { listMyTasks } from '../../server/services/tasks';
import { allowAnyDecisionTime } from '../support/bonus-decided-at';
import {
  createVacancyWorld,
  type VacancyWorld,
} from '../support/vacancy-world';
import { createTemporaryDatabase } from './temporary-database';

let database: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let client: ReturnType<typeof postgres>;
let db: RequestContext['db'];
let world: VacancyWorld;
let vacancyId: string;

const NOW = new Date('2026-12-29T10:00:00Z');
const AMOUNT = '100000';

beforeAll(async () => {
  database = await createTemporaryDatabase(async (admin) => {
    await admin`create schema auth`;
    await admin`create table auth.sessions (id uuid primary key, user_id uuid not null, not_after timestamptz, created_at timestamptz not null default now())`;
  });
  await allowAnyDecisionTime(database.admin);
  client = postgres(database.source.DATABASE_URL, { max: 4, prepare: false });
  db = drizzle(client, { schema });
  world = await createVacancyWorld(database.admin);
  await database.admin`update app.app_user set activated_at = ${NOW.toISOString()}
    where id = ${world.users.admin}`;
  await database.admin`insert into app.user_role (user_id, role)
    values (${world.users.admin}, 'ADMIN')`;
}, 120_000);
afterAll(async () => {
  await client.end();
  await database.drop();
});
beforeEach(async () => {
  await database.admin`update app.bonus_change set status = 'SUPERSEDED',
    decided_by = ${world.users.admin}, decided_at = ${NOW.toISOString()}
    where status = 'PENDING'`;
  await database.admin`update app.position
    set bonus_amount_minor = 100000, bonus_scheme = 'SPLIT_30_70'
    where id in (${world.positions.p1}, ${world.positions.p2})`;
  vacancyId = await world.addVacancy({}, [world.users.recA]);
});

type Name = keyof VacancyWorld['users'];
type Aal = 'aal1' | 'aal2';
type Roles = readonly { role: string; verticalId: string | null }[];
type Kind = 'POSITION' | 'VACANCY';

function context(
  name: Name = 'head',
  {
    aal = 'aal2',
    roles,
    now = NOW,
  }: { aal?: Aal; roles?: Roles; now?: Date } = {},
): RequestContext {
  return {
    identity: { authUserId: randomUUID(), sessionId: randomUUID(), aal },
    auth: buildAuthContext({
      userId: world.users[name] as UserId,
      roles: roles ?? world.roles[name],
      aal,
      timezone: 'Europe/Kyiv',
    }),
    db,
    clock: fixedClock(now),
    requestId: randomUUID(),
    ip: null,
    userAgent: null,
    mutationId: null,
  };
}
const admin = () => context('admin');
const otherHead = () =>
  context('recC', {
    roles: [{ role: 'HEAD_RECRUITER', verticalId: world.verticals.v2 }],
  });
const secondHead = () =>
  context('recB', {
    roles: [{ role: 'HEAD_RECRUITER', verticalId: world.verticals.v1 }],
  });

const targetId = (kind: Kind) =>
  kind === 'POSITION' ? world.positions.p1 : vacancyId;

function input(
  kind: Kind,
  amountMinor = '150000',
  patch: Record<string, unknown> = {},
): CreateBonusChangeInput {
  return {
    target: { type: kind, id: targetId(kind) },
    mode: 'SET',
    amountMinor,
    reason: 'Термінова вакансія',
    expected:
      kind === 'POSITION'
        ? { override: false, amountMinor: AMOUNT, scheme: 'SPLIT_30_70' }
        : { override: false, amountMinor: null, scheme: null },
    ...patch,
  } as CreateBonusChangeInput;
}

const file = (
  body: CreateBonusChangeInput,
  ctx: RequestContext = context(),
  key: string = randomUUID(),
) => changeBonus(ctx, body, key);

async function row(id: string) {
  const [found] = await database.admin`
    select status, scheme, decided_by, decline_reason, amount_minor::text as amount
    from app.bonus_change where id = ${id}`;
  return { ...found };
}

async function terms(kind: Kind) {
  const [found] =
    kind === 'POSITION'
      ? await database.admin`select bonus_amount_minor::text as amount,
          bonus_scheme as scheme, version from app.position
          where id = ${world.positions.p1}`
      : await database.admin`select bonus_override as override,
          bonus_amount_minor::text as amount, version from app.vacancy
          where id = ${vacancyId}`;
  return { ...found };
}

const events = async (changeId: string) =>
  (
    await database.admin`
      select e.type, e.sensitivity, e.payload, p.data as pii
      from app.entity_event e
      left join app.entity_event_pii p on p.event_id = e.id
      where e.payload->>'changeId' = ${changeId} order by e.id`
  ).map((event) => ({ ...event }));

const auditActions = async (entityId: string) =>
  (
    await database.admin`select action from app.audit_log
      where entity_id = ${entityId} and action like 'bonus.%' order by id`
  ).map(({ action }) => action as string);

const KINDS = ['POSITION', 'VACANCY'] as const;

describe('a Head Recruiter files a request [BONUS-17, D302]', () => {
  it.each(KINDS)('keeps the current amount of a %s', async (kind) => {
    const before = await terms(kind);
    const made = await file(input(kind));

    expect(made).toMatchObject({
      status: 'PENDING',
      scheme: null,
      amountMinor: '150000',
      decidedAt: null,
      declineReason: null,
    });
    expect(await terms(kind)).toEqual(before);
    expect(await events(made.id)).toEqual([
      {
        type: 'bonus.change_requested',
        sensitivity: 'BONUS',
        payload: {
          v: expect.anything(),
          changeId: made.id,
          targetType: kind,
          targetId: targetId(kind),
          mode: 'SET',
          amountMinor: '150000',
          recipientUserIds: [world.users.admin],
        },
        pii: { reason: 'Термінова вакансія' },
      },
    ]);
    expect(await auditActions(targetId(kind))).toContain(
      'bonus.change_requested',
    );
  });

  it.each(['REMOVE', 'INHERIT'] as const)('accepts %s', async (mode) => {
    if (mode === 'INHERIT')
      await database.admin`update app.vacancy set bonus_override = true,
        bonus_amount_minor = 90000 where id = ${vacancyId}`;
    const made = await file({
      target: { type: 'VACANCY', id: vacancyId },
      mode,
      reason: 'Причина',
      expected: {
        override: mode === 'INHERIT',
        amountMinor: mode === 'INHERIT' ? '90000' : null,
        scheme: null,
      },
    });
    expect(made).toMatchObject({ status: 'PENDING', mode, amountMinor: null });
  });

  it.each(KINDS)('refuses a second open request for a %s', async (kind) => {
    await file(input(kind));
    await expect(
      file(input(kind, '170000'), secondHead()),
    ).rejects.toMatchObject({ status: 409, code: 'BONUS_REQUEST_PENDING' });
  });

  it.each(KINDS)('lets one of two concurrent %s requests in', async (kind) => {
    const results = await Promise.allSettled([
      file(input(kind)),
      file(input(kind, '170000'), secondHead()),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect(
      results.find((result) => result.status === 'rejected'),
    ).toMatchObject({ reason: { code: 'BONUS_REQUEST_PENDING' } });
  });

  it('replays one key once and re-checks the right on replay', async () => {
    const key = randomUUID();
    const first = await file(input('VACANCY'), context(), key);
    expect(await file(input('VACANCY'), context(), key)).toEqual(first);
    await expect(
      file(input('VACANCY'), context('head', { roles: [] }), key),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      file(input('VACANCY', '170000'), context(), key),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
  });

  const refused: readonly [string, () => CreateBonusChangeInput, object][] = [
    [
      'a scheme',
      () => input('POSITION', '150000', { scheme: 'FULL' }),
      { status: 400, code: 'SCHEME_NOT_ALLOWED' },
    ],
    [
      'other expected values',
      () =>
        input('POSITION', '150000', {
          expected: { override: false, amountMinor: null, scheme: null },
        }),
      { status: 409, code: 'STALE_STATE' },
    ],
    [
      'the current amount',
      () => input('POSITION', AMOUNT),
      { status: 409, code: 'NOTHING_CHANGED' },
    ],
  ];
  it.each(refused)('refuses %s', async (_name, body, error) => {
    await expect(file(body())).rejects.toMatchObject(error);
  });

  it('refuses a filled vacancy and hides a draft', async () => {
    vacancyId = await world.addVacancy({ status: 'FILLED', closed_at: NOW });
    await expect(file(input('VACANCY'))).rejects.toMatchObject({
      status: 409,
      code: 'VACANCY_NOT_OPEN',
    });
    vacancyId = await world.addVacancy({ status: 'DRAFT', opened_at: null });
    await expect(file(input('VACANCY'))).rejects.toMatchObject({
      status: 404,
    });
  });

  it('refuses a vacancy of a position without a scheme', async () => {
    await database.admin`update app.position
      set bonus_amount_minor = null, bonus_scheme = null
      where id = ${world.positions.p1}`;
    await expect(file(input('VACANCY'))).rejects.toMatchObject({
      code: 'POSITION_SCHEME_MISSING',
    });
  });

  it('applies the two month limit when the request is sent', async () => {
    await file(input('VACANCY'), admin());
    await expect(
      file(
        input('VACANCY', '170000', {
          expected: { override: true, amountMinor: '150000', scheme: null },
        }),
      ),
    ).rejects.toMatchObject({
      code: 'BONUS_CHANGE_TOO_SOON',
      details: { nextChangeOn: '2027-02-28' },
    });
  });

  const outsiders: readonly [string, () => RequestContext, number][] = [
    ['a Head Recruiter of another vertical', otherHead, 404],
    ['an unassigned Recruiter', () => context('recB'), 404],
    ['Finance', () => context('finance'), 404],
    ['a Team Lead', () => context('tlA'), 404],
    ['HR', () => context('hr'), 404],
    [
      'Head HR',
      () =>
        context('hr', {
          roles: [{ role: 'HEAD_HR', verticalId: world.verticals.v1 }],
        }),
      404,
    ],
    ['a user without a role', () => context('nobody'), 404],
    ['an Admin without TOTP', () => context('admin', { aal: 'aal1' }), 401],
  ];
  it.each(outsiders)('refuses %s', async (_name, actor, status) => {
    await expect(file(input('VACANCY'), actor())).rejects.toMatchObject({
      status,
    });
  });

  it('answers 403 to the assigned Recruiter and 404 to an outsider on a position', async () => {
    await expect(file(input('VACANCY'), context('recA'))).rejects.toMatchObject(
      { status: 403 },
    );
    await expect(file(input('POSITION'), otherHead())).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe('the Admin decides [BONUS-17, BONUS-18]', () => {
  it.each(KINDS)('applies an approved %s request', async (kind) => {
    const before = await terms(kind);
    const made = await file(input(kind));
    const done = await approveBonusChange(admin(), made.id, {});

    expect(done).toMatchObject({
      status: 'APPROVED',
      decidedAt: NOW.toISOString(),
    });
    expect(await terms(kind)).toEqual({
      ...before,
      amount: '150000',
      ...(kind === 'VACANCY' && { override: true }),
    });
    expect((await events(made.id)).map(({ type }) => type)).toEqual([
      'bonus.change_requested',
      `${kind.toLowerCase()}.bonus_changed`,
      'bonus.change_approved',
    ]);
    expect((await events(made.id))[2]).toMatchObject({
      pii: null,
      payload: { recipientUserIds: [world.users.head] },
    });
    expect(await auditActions(targetId(kind))).toContain(
      'bonus.change_approved',
    );
  });

  it('picks the scheme of a position that has none', async () => {
    await database.admin`update app.position
      set bonus_amount_minor = null, bonus_scheme = null
      where id = ${world.positions.p1}`;
    const made = await file(
      input('POSITION', '150000', {
        expected: { override: false, amountMinor: null, scheme: null },
      }),
    );
    await expect(
      approveBonusChange(admin(), made.id, {}),
    ).rejects.toMatchObject({
      status: 400,
      errors: [{ path: 'body.scheme', code: 'scheme_required' }],
    });
    await approveBonusChange(admin(), made.id, { scheme: 'FULL' });
    expect(await terms('POSITION')).toMatchObject({
      amount: '150000',
      scheme: 'FULL',
    });
    expect(await row(made.id)).toMatchObject({ scheme: 'FULL' });
  });

  it('refuses a scheme on a vacancy request', async () => {
    const made = await file(input('VACANCY'));
    await expect(
      approveBonusChange(admin(), made.id, { scheme: 'FULL' }),
    ).rejects.toMatchObject({ status: 400, code: 'SCHEME_NOT_ALLOWED' });
  });

  it.each(KINDS)('refuses a stale %s request', async (kind) => {
    const made = await file(input(kind));
    if (kind === 'POSITION')
      await database.admin`update app.position set bonus_amount_minor = 120000
        where id = ${world.positions.p1}`;
    else
      await database.admin`update app.vacancy set bonus_override = true
        where id = ${vacancyId}`;
    await expect(
      approveBonusChange(admin(), made.id, {}),
    ).rejects.toMatchObject({ status: 409, code: 'BONUS_REQUEST_STALE' });
    expect(await row(made.id)).toMatchObject({ status: 'PENDING' });
  });

  it('applies the two month limit again at approval', async () => {
    const made = await file(input('VACANCY'));
    await database.admin`insert into app.bonus_change (vertical_id, vacancy_id,
      mode, base_override, reason, status, requested_by, requested_at,
      decided_by, decided_at)
      values (${world.verticals.v1}, ${vacancyId}, 'REMOVE', false, 'Раніше',
        'APPROVED', ${world.users.admin}, ${NOW.toISOString()},
        ${world.users.admin}, ${NOW.toISOString()})`;
    await expect(
      approveBonusChange(admin(), made.id, {}),
    ).rejects.toMatchObject({ code: 'BONUS_CHANGE_TOO_SOON' });
  });

  it('keeps a deactivated author’s request decidable', async () => {
    const made = await file(input('VACANCY'));
    await database.admin`update app.app_user set is_active = false,
      deactivated_at = ${NOW.toISOString()} where id = ${world.users.head}`;
    expect(await approveBonusChange(admin(), made.id, {})).toMatchObject({
      status: 'APPROVED',
    });
    await database.admin`update app.app_user set is_active = true,
      deactivated_at = null where id = ${world.users.head}`;
  });

  it.each(KINDS)('declines a %s request with a comment', async (kind) => {
    const before = await terms(kind);
    const made = await file(input(kind));
    const done = await declineBonusChange(admin(), made.id, {
      reason: 'Бюджет вичерпано',
    });
    expect(done).toMatchObject({
      status: 'DECLINED',
      declineReason: 'Бюджет вичерпано',
    });
    expect(await terms(kind)).toEqual(before);
    expect((await events(made.id))[1]).toMatchObject({
      type: 'bonus.change_declined',
      pii: { reason: 'Бюджет вичерпано' },
      payload: { recipientUserIds: [world.users.head] },
    });
    expect(await auditActions(targetId(kind))).toContain(
      'bonus.change_declined',
    );
  });

  it.each(KINDS)('lets the author withdraw a %s request', async (kind) => {
    const made = await file(input(kind));
    expect(await withdrawBonusChange(context(), made.id)).toMatchObject({
      status: 'WITHDRAWN',
    });
    expect((await events(made.id))[1]).toMatchObject({
      type: 'bonus.change_withdrawn',
      pii: null,
    });
    expect(await auditActions(targetId(kind))).toContain(
      'bonus.change_withdrawn',
    );
    expect((await file(input(kind))).status).toBe('PENDING');
  });

  it.each(KINDS)('cannot decide a %s request twice', async (kind) => {
    const made = await file(input(kind));
    await withdrawBonusChange(context(), made.id);
    for (const again of [
      () => approveBonusChange(admin(), made.id, {}),
      () => declineBonusChange(admin(), made.id, { reason: 'Ні' }),
      () => withdrawBonusChange(context(), made.id),
    ])
      await expect(again()).rejects.toMatchObject({
        status: 409,
        code: 'BONUS_REQUEST_DECIDED',
      });
  });

  const races: readonly [string, (id: string) => Promise<unknown>][] = [
    ['a second approval', (id) => approveBonusChange(admin(), id, {})],
    ['a withdrawal', (id) => withdrawBonusChange(context(), id)],
    ['a decline', (id) => declineBonusChange(admin(), id, { reason: 'Ні' })],
  ];
  it.each(races)('lets one win: approval against %s', async (_name, other) => {
    for (const kind of KINDS) {
      const made = await file(input(kind));
      const results = await Promise.allSettled([
        approveBonusChange(admin(), made.id, {}),
        other(made.id),
      ]);
      expect(results.map((result) => result.status).sort()).toEqual([
        'fulfilled',
        'rejected',
      ]);
      expect(
        results.find((result) => result.status === 'rejected'),
      ).toMatchObject({ reason: { code: 'BONUS_REQUEST_DECIDED' } });
      const applied = (await events(made.id)).filter(
        ({ type }) => type === `${kind.toLowerCase()}.bonus_changed`,
      );
      expect(applied.length).toBe(
        (await row(made.id)).status === 'APPROVED' ? 1 : 0,
      );
    }
  });

  const decisions = {
    approve: (ctx: RequestContext, id: string) =>
      approveBonusChange(ctx, id, {}),
    decline: (ctx: RequestContext, id: string) =>
      declineBonusChange(ctx, id, { reason: 'Ні' }),
    withdraw: withdrawBonusChange,
  };
  const actors: readonly [string, () => RequestContext, number, number][] = [
    ['the author', () => context(), 403, 200],
    ['another Head of the vertical', secondHead, 403, 403],
    ['a Head of another vertical', otherHead, 404, 404],
    ['the assigned Recruiter', () => context('recA'), 404, 404],
    ['Finance', () => context('finance'), 404, 404],
    ['a Team Lead', () => context('tlA'), 404, 404],
    ['HR', () => context('hr'), 404, 404],
    ['nobody', () => context('nobody'), 404, 404],
    [
      'the author without a role',
      () => context('head', { roles: [] }),
      404,
      404,
    ],
    [
      'an Admin without TOTP',
      () => context('admin', { aal: 'aal1' }),
      401,
      401,
    ],
  ];
  describe.each(KINDS)('rights on a %s request', (kind) => {
    it.each(actors)('%s', async (_name, actor, decide, withdraw) => {
      for (const [action, run] of Object.entries(decisions)) {
        const status = action === 'withdraw' ? withdraw : decide;
        if (status === 200) continue;
        const made = await file(input(kind));
        await expect(run(actor(), made.id)).rejects.toMatchObject({ status });
        expect(await row(made.id)).toMatchObject({ status: 'PENDING' });
        await withdrawBonusChange(context(), made.id);
      }
    });
  });

  it('answers 404 for an unknown or malformed id', async () => {
    for (const id of [randomUUID(), 'no'])
      await expect(approveBonusChange(admin(), id, {})).rejects.toMatchObject({
        status: 404,
      });
  });
});

describe('a direct Admin change supersedes [BONUS-17]', () => {
  it.each(KINDS)('closes the open %s request', async (kind) => {
    const made = await file(input(kind));
    const direct = await file(input(kind, '170000'), admin());
    expect(await row(made.id)).toMatchObject({
      status: 'SUPERSEDED',
      decided_by: world.users.admin,
    });
    expect((await events(direct.id))[0]).toMatchObject({
      payload: { supersededChangeId: made.id },
    });
    await expect(
      approveBonusChange(admin(), made.id, {}),
    ).rejects.toMatchObject({ code: 'BONUS_REQUEST_DECIDED' });
  });

  it.each(KINDS)('races an approval safely on a %s', async (kind) => {
    const made = await file(input(kind));
    const [approval, direct] = await Promise.allSettled([
      approveBonusChange(admin(), made.id, {}),
      file(input(kind, '170000'), admin()),
    ]);
    const status = (await row(made.id)).status;
    if (approval.status === 'fulfilled') {
      expect(status).toBe('APPROVED');
      expect(direct).toMatchObject({ reason: { code: 'STALE_STATE' } });
    } else {
      expect(status).toBe('SUPERSEDED');
      expect(direct.status).toBe('fulfilled');
    }
  });
});

describe('the queue and pendingChange [BONUS-17, D302]', () => {
  const list = (ctx: RequestContext, query = {}) =>
    listBonusChangeRequests(ctx, query);

  it('gives the Admin all verticals and a Head the own one', async () => {
    const mine = await file(input('VACANCY'));
    const other = await file(
      {
        target: { type: 'POSITION', id: world.positions.p2 },
        mode: 'SET',
        amountMinor: '150000',
        reason: 'Ринок',
        expected: {
          override: false,
          amountMinor: AMOUNT,
          scheme: 'SPLIT_30_70',
        },
      },
      otherHead(),
    );
    const ids = async (ctx: RequestContext) =>
      (await list(ctx, { status: 'PENDING' })).items.map(({ id }) => id);
    expect((await ids(admin())).sort()).toEqual([mine.id, other.id].sort());
    expect(await ids(context())).toEqual([mine.id]);
    const [item] = (await list(context(), { status: 'PENDING' })).items;
    expect(item).toMatchObject({
      own: true,
      requestedByName: 'Користувач head',
      targetName: `Вакансія ${world.tag}`,
      base: { override: false, amountMinor: null, scheme: 'SPLIT_30_70' },
    });
  });

  it('pages newest first in a fixed order, ties by id', async () => {
    await database.admin`insert into app.bonus_change (vertical_id, position_id,
      mode, base_override, reason, status, requested_by, requested_at,
      decided_by, decided_at)
      select ${world.verticals.v1}, ${world.positions.p1}, 'REMOVE', false,
        'Сторінка', 'WITHDRAWN', ${world.users.head},
        ${NOW.toISOString()}::timestamptz - make_interval(mins => n % 7),
        ${world.users.head}, ${NOW.toISOString()}
      from generate_series(1, 60) n`;
    const expected = (
      await database.admin`select id from app.bonus_change
        where status = 'WITHDRAWN' order by requested_at desc, id`
    ).map(({ id }) => id);
    const first = await list(admin(), { status: 'WITHDRAWN' });
    expect(first.items).toHaveLength(50);
    const ids = first.items.map(({ id }) => id);
    let cursor = first.nextCursor;
    while (cursor) {
      const page = await list(admin(), { status: 'WITHDRAWN', cursor });
      ids.push(...page.items.map(({ id }) => id));
      cursor = page.nextCursor;
    }
    expect(ids).toEqual(expected);
  });

  it('keeps a cursor of another vertical inside the own one', async () => {
    const foreign = `2030-01-01T00:00:00.000Z_${randomUUID()}`;
    const mine = await file(input('VACANCY'));
    const page = await list(otherHead(), { cursor: foreign });
    expect(page.items.map(({ id }) => id)).not.toContain(mine.id);
    expect(
      page.items.every((item) => item.verticalId === world.verticals.v2),
    ).toBe(true);
  });

  it.each(['x', '2030-01-01T00:00:00.000Z_1', '2030-99-01T00:00:00.000Z_'])(
    'refuses the malformed cursor %s',
    async (cursor) => {
      await expect(list(admin(), { cursor })).rejects.toThrow();
    },
  );

  it('leaves the direct changes out on demand', async () => {
    const direct = await file(input('VACANCY'), admin());
    const ids = async (query: object) =>
      (await list(admin(), query)).items.map(({ id }) => id);
    expect(await ids({ status: 'APPROVED' })).toContain(direct.id);
    expect(
      await ids({ status: 'APPROVED', requestsOnly: 'true' }),
    ).not.toContain(direct.id);
  });

  it.each([
    ['the assigned Recruiter', () => context('recA'), 403],
    ['Finance', () => context('finance'), 404],
    ['a Team Lead', () => context('tlA'), 404],
    ['HR', () => context('hr'), 404],
  ])('refuses the queue to %s', async (_name, actor, status) => {
    await expect(list(actor())).rejects.toMatchObject({ status });
  });

  it('shows pendingChange to deciders and requesters only', async () => {
    const position = await file(input('POSITION'));
    const vacancy = await file(input('VACANCY'));
    const rows = (await listPositionBonuses(context(), {})).items;
    expect(rows.find(({ id }) => id === world.positions.p1)).toMatchObject({
      pendingChange: {
        id: position.id,
        own: true,
        amountMinor: '150000',
        requestedByName: 'Користувач head',
      },
    });
    expect(await getVacancyBonus(admin(), vacancyId)).toMatchObject({
      pendingChange: { id: vacancy.id, own: false },
    });
    expect(
      await getVacancyBonus(context('recA'), vacancyId),
    ).not.toHaveProperty('pendingChange');
  });
});

describe('closing a vacancy closes its open request [BONUS-17]', () => {
  const version = async () => {
    const [found] = await database.admin`
      select version from app.vacancy where id = ${vacancyId}`;
    return found!.version as number;
  };
  const status = async (action: 'HOLD' | 'CANCEL' | 'RESUME') =>
    changeVacancyStatus(admin(), vacancyId, {
      action,
      expectedVersion: await version(),
      ...(action === 'CANCEL' && { reason: 'Закрили' }),
    } as never);

  const signedInHead = async (): Promise<RequestContext> => {
    const authUserId = randomUUID();
    const sessionId = randomUUID();
    await database.admin`update app.app_user set auth_user_id = ${authUserId}
      where id = ${world.users.head}`;
    await database.admin`insert into auth.sessions (id, user_id)
      values (${sessionId}, ${authUserId})`;
    await database.admin`insert into app.user_session
      (session_id, user_id, method, started_at, last_seen_at)
      values (${sessionId}, ${world.users.head}, 'MAGIC_LINK',
        ${NOW.toISOString()}, ${NOW.toISOString()})`;
    await database.admin`insert into app.user_role (user_id, role, vertical_id)
      values (${world.users.head}, 'HEAD_RECRUITER', ${world.verticals.v1})
      on conflict do nothing`;
    await database.admin`update app.app_user set activated_at = ${NOW.toISOString()}
      where id = ${world.users.head}`;
    return {
      ...context(),
      identity: { authUserId, sessionId, aal: 'aal1' },
    };
  };

  const expectClosed = async (
    changeId: string,
    actor: string = world.users.admin,
  ) => {
    expect(await row(changeId)).toMatchObject({
      status: 'SUPERSEDED',
      decided_by: actor,
    });
    await expect(
      approveBonusChange(admin(), changeId, {}),
    ).rejects.toMatchObject({ status: 409, code: 'BONUS_REQUEST_DECIDED' });
  };

  it('closes it on cancel', async () => {
    const made = await file(input('VACANCY'));
    await status('CANCEL');
    await expectClosed(made.id);
  });

  it('closes it when the vacancy fills and not on reopen', async () => {
    const made = await file(input('VACANCY'));
    await database.admin`insert into app.vacancy_stage_count
      (vacancy_id, stage, count) values (${vacancyId}, 'PROBATION', 1)`;
    await db.transaction((tx) => fillIfFull(tx, admin(), vacancyId));
    await expectClosed(made.id);
    await changeVacancyStatus(admin(), vacancyId, {
      action: 'REOPEN',
      headcount: 2,
      expectedVersion: await version(),
    });
    await expectClosed(made.id);
    expect((await file(input('VACANCY'))).status).toBe('PENDING');
  });

  it('closes it on delete', async () => {
    const made = await file(input('VACANCY'));
    const head = await signedInHead();
    const preview = await previewVacancyDelete(head, vacancyId);
    await deleteVacancy(
      head,
      vacancyId,
      {
        expectedVersion: preview.vacancyVersion,
        baseline: preview.baseline,
        applications: [],
        readOnlyApplications: [],
      },
      randomUUID(),
    );
    await expectClosed(made.id, world.users.head);
  });

  it('keeps it through a hold', async () => {
    const made = await file(input('VACANCY'));
    await status('HOLD');
    expect(await row(made.id)).toMatchObject({ status: 'PENDING' });
    await status('RESUME');
    expect(await approveBonusChange(admin(), made.id, {})).toMatchObject({
      status: 'APPROVED',
    });
  });
});

describe('review guards [BONUS-17, D302]', () => {
  const later = new Date('2026-12-29T11:00:00Z');

  it('refuses a scheme for a position that has one', async () => {
    const made = await file(input('POSITION'));
    await expect(
      approveBonusChange(admin(), made.id, { scheme: 'FULL' }),
    ).rejects.toMatchObject({ status: 400, code: 'SCHEME_NOT_ALLOWED' });
    expect(await row(made.id)).toMatchObject({ status: 'PENDING' });
  });

  it('gives no correction window to an author who approves the own request', async () => {
    const made = await file(input('VACANCY'));
    await approveBonusChange(
      context('head', {
        roles: [{ role: 'ADMIN', verticalId: null }],
        now: later,
      }),
      made.id,
      {},
    );
    expect(await getVacancyBonus(admin(), vacancyId)).toMatchObject({
      editing: { correction: false },
    });
    await expect(
      file(
        input('VACANCY', '170000', {
          expected: { override: true, amountMinor: '150000', scheme: null },
        }),
        admin(),
      ),
    ).rejects.toMatchObject({ code: 'BONUS_CHANGE_TOO_SOON' });
  });

  it('shows the request and its reason to deciders and requesters only', async () => {
    const made = await file(input('VACANCY'));
    await approveBonusChange(admin(), made.id, {});
    const history = async (ctx: RequestContext) =>
      (await listVacancyHistoryPage(ctx, vacancyId, {})).items.filter((item) =>
        item.type.includes('bonus'),
      );
    for (const ctx of [context(), admin()]) {
      const items = await history(ctx);
      expect(items.map((item) => item.type).sort()).toEqual([
        'bonus.change_approved',
        'bonus.change_requested',
        'vacancy.bonus_changed',
      ]);
      expect(
        items.find((item) => item.type === 'bonus.change_requested'),
      ).toMatchObject({
        data: { amountMinor: '150000', reason: 'Термінова вакансія' },
      });
    }
    const seen = await history(context('recA'));
    expect(seen.map((item) => item.type)).toEqual(['vacancy.bonus_changed']);
    expect(JSON.stringify(seen)).not.toContain('Термінова вакансія');
    for (const outsider of [context('tlA'), context('hr')])
      expect(await history(outsider).catch(() => [])).toEqual([]);
    const [audit] = await database.admin`select after from app.audit_log
      where action = 'bonus.change_approved' and entity_id = ${vacancyId}`;
    expect(audit!.after).toMatchObject({
      changeId: made.id,
      reason: 'Термінова вакансія',
    });
  });

  it('signals the vacancy on request, decline and withdraw', async () => {
    const signals = async () => {
      const [found] = await database.admin`select count(*)::int as total
        from app.change_feed where entity_id = ${vacancyId}`;
      return found!.total as number;
    };
    const first = await file(input('VACANCY'));
    expect(await signals()).toBe(1);
    await declineBonusChange(admin(), first.id, { reason: 'Ні' });
    expect(await signals()).toBe(2);
    const second = await file(input('VACANCY'));
    await withdrawBonusChange(context(), second.id);
    expect(await signals()).toBe(4);
  });

  it('cuts off an author who now leads another vertical', async () => {
    const key = randomUUID();
    const made = await file(input('VACANCY'), context(), key);
    const moved = () =>
      context('head', {
        roles: [{ role: 'HEAD_RECRUITER', verticalId: world.verticals.v2 }],
      });
    await expect(withdrawBonusChange(moved(), made.id)).rejects.toMatchObject({
      status: 404,
    });
    expect(
      (await listBonusChangeRequests(moved(), {})).items.map(({ id }) => id),
    ).not.toContain(made.id);
    await expect(file(input('VACANCY'), moved(), key)).rejects.toMatchObject({
      status: 404,
    });
  });

  it.each([
    ['no role', [], 404],
    ['only the Recruiter role', ['RECRUITER'], 403],
  ] as const)(
    'refuses the replay of a position request with %s',
    async (_name, kept, expected) => {
      const key = randomUUID();
      await file(input('POSITION'), context(), key);
      const roles = kept.map((role) => ({
        role,
        verticalId: world.verticals.v1,
      }));
      await expect(
        file(input('POSITION'), context('head', { roles }), key),
      ).rejects.toMatchObject({ status: expected });
    },
  );

  it.each(KINDS)(
    'leaves no open request behind a racing direct %s change',
    async (kind) => {
      const [request, direct] = await Promise.allSettled([
        file(input(kind)),
        file(input(kind, '170000'), admin()),
      ]);
      expect(direct.status).toBe('fulfilled');
      if (request.status === 'fulfilled')
        expect(await row(request.value.id)).toMatchObject({
          status: 'SUPERSEDED',
        });
      else expect(request.reason).toMatchObject({ code: 'STALE_STATE' });
    },
  );

  it('does not widen a Head by a Recruiter role in another vertical', async () => {
    const mixed = () =>
      context('head', {
        roles: [
          { role: 'HEAD_RECRUITER', verticalId: world.verticals.v1 },
          { role: 'RECRUITER', verticalId: world.verticals.v2 },
        ],
      });
    await expect(
      file(
        input('POSITION', '150000', {
          target: { type: 'POSITION', id: world.positions.p2 },
        }),
        mixed(),
      ),
    ).rejects.toMatchObject({ status: 404 });
    const other = await file(
      input('POSITION', '150000', {
        target: { type: 'POSITION', id: world.positions.p2 },
      }),
      otherHead(),
    );
    expect(
      (await listBonusChangeRequests(mixed(), {})).items.map(({ id }) => id),
    ).not.toContain(other.id);
    await expect(withdrawBonusChange(mixed(), other.id)).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe('the task row of a request [BONUS-17, D302]', () => {
  const rows = async (ctx: RequestContext) => {
    const { items, total } = await listMyTasks(ctx);
    const requests = items.filter((item) => item.kind === 'BONUS_REQUEST');
    return { ids: requests.map((item) => item.changeId).sort(), total };
  };

  it('gives an Admin one row per open request with a matching total', async () => {
    const before = await listMyTasks(admin());
    const first = await file(input('POSITION'));
    const second = await file(input('VACANCY'));
    expect(await rows(admin())).toEqual({
      ids: [first.id, second.id].sort(),
      total: before.total + 2,
    });
  });

  it.each<[string, () => RequestContext]>([
    ['the Head Recruiter', () => context()],
    ['an assigned Recruiter', () => context('recA')],
  ])('gives %s no row', async (_name, actor) => {
    await file(input('POSITION'));
    expect((await rows(actor())).ids).toEqual([]);
  });

  it('gives an Admin at aal1 no task list at all', async () => {
    await file(input('POSITION'));
    await expect(
      listMyTasks(context('admin', { aal: 'aal1' })),
    ).rejects.toMatchObject({ status: 401, code: 'MFA_REQUIRED' });
  });

  it('drops a decided and a superseded request', async () => {
    const declined = await file(input('POSITION'));
    const superseded = await file(input('VACANCY'));
    await declineBonusChange(admin(), declined.id, { reason: 'Ні' });
    await database.admin`update app.bonus_change set status = 'SUPERSEDED',
      decided_by = ${world.users.admin}, decided_at = ${NOW.toISOString()}
      where id = ${superseded.id}`;
    expect((await rows(admin())).ids).toEqual([]);
  });
});

describe('the step-up of the queue [BONUS-17, D302]', () => {
  it('asks an aal1 Admin without the request right for 2FA', async () => {
    const roles = [
      { role: 'ADMIN', verticalId: null },
      { role: 'RECRUITER', verticalId: world.verticals.v1 },
    ];
    const actor = context('admin', { aal: 'aal1', roles });
    await expect(listBonusChangeRequests(actor, {})).rejects.toMatchObject({
      status: 401,
      code: 'MFA_REQUIRED',
    });
    await expect(listPositionBonuses(actor, {})).rejects.toMatchObject({
      status: 401,
      code: 'MFA_REQUIRED',
    });
  });
});
