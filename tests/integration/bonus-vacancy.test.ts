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
import { changeBonus } from '../../server/services/bonus';
import { getVacancyBonus } from '../../server/services/vacancy-bonus';
import { listVacancyHistoryPage } from '../../server/services/vacancy-history';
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
const later = (iso: string) => new Date(iso);

beforeAll(async () => {
  database = await createTemporaryDatabase();
  await allowAnyDecisionTime(database.admin);
  client = postgres(database.source.DATABASE_URL, { max: 4, prepare: false });
  db = drizzle(client, { schema });
  world = await createVacancyWorld(database.admin);
  await database.admin`update app.position
    set bonus_amount_minor = 100000, bonus_scheme = 'SPLIT_30_70'
    where id = ${world.positions.p1}`;
}, 120_000);
afterAll(async () => {
  await client.end();
  await database.drop();
});
beforeEach(async () => {
  vacancyId = await world.addVacancy({}, [world.users.recA]);
});

type Name = keyof VacancyWorld['users'];
type Aal = 'aal1' | 'aal2';
type Roles = readonly { role: string; verticalId: string | null }[];

function context(
  name: Name = 'admin',
  {
    now = NOW,
    aal = 'aal2',
    roles,
  }: { now?: Date; aal?: Aal; roles?: Roles } = {},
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

interface Stored {
  readonly override: boolean;
  readonly amountMinor: string | null;
}
const INHERITED: Stored = { override: false, amountMinor: null };
const own = (amountMinor: string): Stored => ({ override: true, amountMinor });
const REMOVED: Stored = { override: true, amountMinor: null };

function input(
  mode: 'SET' | 'REMOVE' | 'INHERIT',
  expected: Stored = INHERITED,
  amountMinor = '150000',
  target: string = vacancyId,
): CreateBonusChangeInput {
  const shared = {
    target: { type: 'VACANCY' as const, id: target },
    reason: 'Термінова вакансія',
    expected: { ...expected, scheme: null },
  };
  return mode === 'SET'
    ? { ...shared, mode, amountMinor }
    : { ...shared, mode };
}

const change = (
  body: CreateBonusChangeInput,
  ctx: RequestContext = context(),
  key: string = randomUUID(),
) => changeBonus(ctx, body, key);

const read = (ctx: RequestContext = context(), id: string = vacancyId) =>
  getVacancyBonus(ctx, id);

async function stored(id = vacancyId) {
  const [row] = await database.admin`
    select bonus_override as override, bonus_amount_minor::text as amount,
      version from app.vacancy where id = ${id}`;
  return { ...row };
}

async function writes(id = vacancyId) {
  const [row] = await database.admin`select
    (select count(*)::int from app.bonus_change
      where vacancy_id = ${id}) as changes,
    (select count(*)::int from app.entity_event
      where type = 'vacancy.bonus_changed' and subject_id = ${id}) as events,
    (select count(*)::int from app.audit_log
      where action = 'vacancy.bonus_changed' and entity_id = ${id}) as audits`;
  return { ...row };
}
const NOTHING = { changes: 0, events: 0, audits: 0 };

describe('direct Admin change of a vacancy bonus [BONUS-16, D16, D317]', () => {
  it('writes the override, the change, the BONUS event and the audit row', async () => {
    const result = await change(input('SET'));

    expect(result).toMatchObject({
      target: { type: 'VACANCY', id: vacancyId },
      mode: 'SET',
      amountMinor: '150000',
      scheme: null,
      status: 'APPROVED',
    });
    expect(await stored()).toEqual({
      override: true,
      amount: '150000',
      version: 1,
    });
    expect(await writes()).toEqual({ changes: 1, events: 1, audits: 1 });
    const [event] = await database.admin`
      select e.sensitivity, e.vacancy_id, e.vertical_id, e.payload, p.data
      from app.entity_event e join app.entity_event_pii p on p.event_id = e.id
      where e.type = 'vacancy.bonus_changed' and e.subject_id = ${vacancyId}`;
    expect({ ...event }).toEqual({
      sensitivity: 'BONUS',
      vacancy_id: vacancyId,
      vertical_id: world.verticals.v1,
      payload: {
        v: 1,
        changeId: result.id,
        from: { override: false, amountMinor: null },
        to: { override: true, amountMinor: '150000' },
      },
      data: { reason: 'Термінова вакансія' },
    });
    const [audit] = await database.admin`select before, after
      from app.audit_log where entity_id = ${vacancyId}
      and action = 'vacancy.bonus_changed'`;
    expect({ ...audit }).toEqual({
      before: { bonusOverride: false, bonusAmountUsd: null },
      after: {
        bonusOverride: true,
        bonusAmountUsd: '1500',
        reason: 'Термінова вакансія',
      },
    });
  });

  it.each([
    ['REMOVE', { override: true, amount: null }, 'REMOVED', null],
    ['SET', { override: true, amount: '150000' }, 'VACANCY', '150000'],
  ] as const)(
    '%s changes the effective terms',
    async (mode, row, source, amount) => {
      await change(input(mode));
      expect(await stored()).toMatchObject(row);
      const view = await read();
      expect(view.source).toBe(source);
      expect(view.terms?.amountMinor ?? null).toBe(amount);
    },
  );

  it('returns to the position amount with INHERIT', async () => {
    await change(
      input('SET'),
      context('admin', { now: later('2026-01-01T10:00:00Z') }),
    );
    await change(input('INHERIT', own('150000')));
    expect(await stored()).toMatchObject({ override: false, amount: null });
    expect(await read()).toMatchObject({
      source: 'POSITION',
      terms: { amountMinor: '100000', scheme: 'SPLIT_30_70' },
    });
  });

  it.each([
    ['INHERIT', INHERITED],
    ['REMOVE', REMOVED],
    ['SET', own('150000')],
  ] as const)('refuses %s that changes nothing', async (mode, expected) => {
    if (expected.override)
      await database.admin`update app.vacancy set bonus_override = true,
        bonus_amount_minor = ${expected.amountMinor} where id = ${vacancyId}`;
    await expect(change(input(mode, expected))).rejects.toMatchObject({
      status: 409,
      code: 'NOTHING_CHANGED',
    });
    expect(await writes()).toEqual(NOTHING);
  });

  it.each([
    ['override', own('100000')],
    ['removal', REMOVED],
  ])('answers STALE_STATE on another %s', async (_name, expected) => {
    await expect(change(input('SET', expected))).rejects.toMatchObject({
      status: 409,
      code: 'STALE_STATE',
    });
    expect(await writes()).toEqual(NOTHING);
  });

  it.each(['SET', 'REMOVE'] as const)(
    'refuses %s while the position has no scheme',
    async (mode) => {
      const id = await world.addVacancy({
        position_id: world.positions.p2,
        vertical_id: world.verticals.v2,
      });
      await expect(
        change(input(mode, INHERITED, '150000', id)),
      ).rejects.toMatchObject({
        status: 409,
        code: 'POSITION_SCHEME_MISSING',
      });
      expect(await writes(id)).toEqual(NOTHING);
    },
  );

  it.each([
    ['ON_HOLD', { status: 'ON_HOLD' }],
    ['OPEN', {}],
  ])('allows a %s vacancy', async (_name, overrides) => {
    const id = await world.addVacancy(overrides);
    await expect(
      change(input('SET', INHERITED, '150000', id)),
    ).resolves.toMatchObject({ status: 'APPROVED' });
  });

  const closed = { closed_at: NOW };
  it.each([
    ['FILLED', { status: 'FILLED', ...closed }],
    ['CANCELLED', { status: 'CANCELLED', ...closed, cancelled_at: NOW }],
    [
      'deleted',
      { deleted_at: NOW, deleted_by: null, delete_reason: 'Дублікат' },
    ],
  ])('refuses a %s vacancy', async (name, overrides) => {
    const id = await world.addVacancy(
      name === 'deleted'
        ? { ...overrides, deleted_by: world.users.admin }
        : overrides,
    );
    await expect(
      change(input('SET', INHERITED, '150000', id)),
    ).rejects.toMatchObject({ status: 409, code: 'VACANCY_NOT_OPEN' });
    expect(await writes(id)).toEqual(NOTHING);
  });

  it('refuses a draft of the Admin', async () => {
    const id = await world.addVacancy({
      status: 'DRAFT',
      opened_at: null,
    });
    await expect(
      change(input('SET', INHERITED, '150000', id)),
    ).rejects.toMatchObject({ status: 409, code: 'VACANCY_NOT_OPEN' });
  });

  it('answers 404 for an unknown vacancy', async () => {
    await expect(
      change(input('SET', INHERITED, '150000', randomUUID())),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('replays one key once and refuses it for another body', async () => {
    const key = randomUUID();
    const first = await change(input('SET'), context(), key);

    expect(await change(input('SET'), context(), key)).toEqual(first);
    await expect(
      change(input('SET', INHERITED, '200000'), context(), key),
    ).rejects.toMatchObject({ status: 409, code: 'IDEMPOTENCY_KEY_REUSED' });
    expect(await writes()).toEqual({ changes: 1, events: 1, audits: 1 });
  });

  it('lets one of two concurrent edits win', async () => {
    const results = await Promise.allSettled([
      change(input('SET', INHERITED, '150000')),
      change(input('SET', INHERITED, '200000')),
    ]);

    expect(results.map((result) => result.status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect(
      results.find((result) => result.status === 'rejected'),
    ).toMatchObject({ reason: { code: 'STALE_STATE' } });
    expect(await writes()).toEqual({ changes: 1, events: 1, audits: 1 });
  });
});

describe('one change per two calendar months [BONUS-16]', () => {
  const first = later('2026-12-29T10:00:00Z');
  const set = () => change(input('SET'), context('admin', { now: first }));
  const again = (now: string) =>
    change(
      input('SET', own('150000'), '200000'),
      context('admin', { now: later(now) }),
    );

  it('clamps a missing day to the month end in Kyiv', async () => {
    await set();
    await expect(again('2027-02-27T21:59:00Z')).rejects.toMatchObject({
      status: 409,
      code: 'BONUS_CHANGE_TOO_SOON',
      details: { nextChangeOn: '2027-02-28' },
    });
    expect(await writes()).toEqual({ changes: 1, events: 1, audits: 1 });
    await expect(again('2027-02-27T22:00:00Z')).resolves.toMatchObject({
      status: 'APPROVED',
    });
  });

  it('counts from the latest change', async () => {
    await set();
    await again('2027-03-05T10:00:00Z');
    await expect(
      change(
        input('REMOVE', own('200000')),
        context('admin', { now: later('2027-05-04T10:00:00Z') }),
      ),
    ).rejects.toMatchObject({ details: { nextChangeOn: '2027-05-05' } });
  });

  it('lets the Admin correct within 24 hours and links the rows', async () => {
    const original = await set();
    const corrected = await again('2026-12-30T09:59:00Z');
    const [row] = await database.admin`select corrects_id
      from app.bonus_change where id = ${corrected.id}`;
    expect(row!.corrects_id).toBe(original.id);
  });

  it('does not extend the window or move the limit by a correction', async () => {
    const original = await set();
    const second = await again('2026-12-30T09:00:00Z');
    const third = await change(
      input('REMOVE', own('200000')),
      context('admin', { now: later('2026-12-30T09:30:00Z') }),
    );
    const rows = await database.admin`select id, corrects_id
      from app.bonus_change where vacancy_id = ${vacancyId}`;
    const corrects = Object.fromEntries(
      rows.map((row) => [row.id, row.corrects_id]),
    );
    expect(corrects).toEqual({
      [original.id]: null,
      [second.id]: original.id,
      [third.id]: second.id,
    });
    await expect(
      change(
        input('INHERIT', REMOVED),
        context('admin', { now: later('2026-12-30T10:00:00Z') }),
      ),
    ).rejects.toMatchObject({
      code: 'BONUS_CHANGE_TOO_SOON',
      details: { nextChangeOn: '2027-02-28' },
    });
  });

  it('gives no correction for a change that a Head Recruiter proposed', async () => {
    await database.admin`insert into app.bonus_change (vertical_id, vacancy_id,
      mode, base_override, reason, status, requested_by, requested_at,
      decided_by, decided_at)
      values (${world.verticals.v1}, ${vacancyId}, 'INHERIT', true, 'Запит',
        'APPROVED', ${world.users.head}, ${first.toISOString()},
        ${world.users.admin}, ${first.toISOString()})`;
    await expect(
      change(
        input('SET'),
        context('admin', { now: later('2026-12-29T11:00:00Z') }),
      ),
    ).rejects.toMatchObject({ code: 'BONUS_CHANGE_TOO_SOON' });
  });

  it('ignores declined rows for the limit', async () => {
    await database.admin`insert into app.bonus_change (vertical_id, vacancy_id,
      mode, base_override, reason, status, requested_by, requested_at,
      decided_by, decided_at, decline_reason)
      values (${world.verticals.v1}, ${vacancyId}, 'INHERIT', true, 'Запит',
        'DECLINED', ${world.users.head}, ${first.toISOString()},
        ${world.users.admin}, ${first.toISOString()}, 'Ні')`;
    await expect(set()).resolves.toMatchObject({ status: 'APPROVED' });
  });

  it('tells the Admin the limit, the correction window and the stored values', async () => {
    await set();
    expect(
      await read(context('admin', { now: later('2026-12-29T11:00:00Z') })),
    ).toMatchObject({
      nextChangeFrom: '2027-02-28',
      editing: {
        override: true,
        amountMinor: '150000',
        positionScheme: 'SPLIT_30_70',
        correction: true,
        nextChangeIfSaved: '2027-02-28',
      },
    });
    expect(
      await read(context('admin', { now: later('2027-01-15T11:00:00Z') })),
    ).toMatchObject({
      nextChangeFrom: '2027-02-28',
      editing: { correction: false, nextChangeIfSaved: '2027-03-15' },
    });
    expect(
      await read(context('admin', { now: later('2027-02-28T11:00:00Z') })),
    ).toMatchObject({ nextChangeFrom: null });
  });
});

const writeDenied: readonly [string, () => RequestContext, number, string][] = [
  [
    'Admin without TOTP',
    () => context('admin', { aal: 'aal1' }),
    401,
    'MFA_REQUIRED',
  ],
  ['Head Recruiter', () => context('head'), 403, 'FORBIDDEN'],
  ['assigned Recruiter', () => context('recA'), 403, 'FORBIDDEN'],
  ['unassigned Recruiter', () => context('recB'), 404, 'NOT_FOUND'],
  ['Finance', () => context('finance'), 404, 'NOT_FOUND'],
  ['Team Lead of the vacancy', () => context('tlA'), 404, 'NOT_FOUND'],
  ['HR', () => context('hr'), 404, 'NOT_FOUND'],
  [
    'Head HR',
    () =>
      context('hr', {
        roles: [{ role: 'HEAD_HR', verticalId: world.verticals.v1 }],
      }),
    404,
    'NOT_FOUND',
  ],
  ['user without a role', () => context('nobody'), 404, 'NOT_FOUND'],
];

describe('who writes a vacancy bonus [D302, D309]', () => {
  it.each(writeDenied)('refuses %s', async (_name, actor, status, code) => {
    await expect(change(input('SET'), actor())).rejects.toMatchObject({
      status,
      code,
    });
    expect(await writes()).toEqual(NOTHING);
    expect(await stored()).toMatchObject({ override: false, amount: null });
  });

  it('answers a Head Recruiter with 404 in another vertical', async () => {
    await expect(
      change(
        input('SET', INHERITED, '150000', world.v.otherAssigned),
        context('head'),
      ),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe('who reads a vacancy bonus [D302]', () => {
  const POSITION = {
    source: 'POSITION',
    terms: { amountMinor: '100000', scheme: 'SPLIT_30_70' },
  };

  it('gives the assigned Recruiter the terms only', async () => {
    expect(await read(context('recA'))).toEqual(POSITION);
  });

  it('gives the Head Recruiter the terms and the limit', async () => {
    const view = await read(context('head'));
    expect(view).toMatchObject(POSITION);
    expect(view.nextChangeFrom).toBeNull();
    expect(view.editing).toMatchObject({ correction: false });
  });

  it.each(writeDenied.filter(([, , status]) => status !== 403))(
    'refuses %s',
    async (_name, actor, status, code) => {
      await expect(read(actor())).rejects.toMatchObject({ status, code });
    },
  );

  it('answers 404 outside the vertical, for a deleted vacancy and a bad id', async () => {
    for (const id of [world.v.otherAssigned, world.v.deleted, 'x'])
      await expect(read(context('head'), id)).rejects.toMatchObject({
        status: 404,
      });
  });

  it('reports NONE for a position without an amount', async () => {
    expect(await read(context(), world.v.otherAssigned)).toMatchObject({
      source: 'NONE',
      terms: null,
    });
  });
});

describe('rights that are not a vacancy assignment [D302]', () => {
  async function ownedByRecB() {
    const candidateId = randomUUID();
    const owner = world.users.recB;
    await db.insert(schema.candidate).values({
      id: candidateId,
      verticalId: world.verticals.v1,
      fullName: 'Кандидат власника',
      email: `${candidateId}@fixture.test`,
      sourcerId: owner,
      ownerId: owner,
      sourcerSince: NOW,
      lastActivityAt: NOW,
    });
    await db.insert(schema.application).values({
      candidateId,
      vacancyId,
      verticalId: world.verticals.v1,
      positionId: world.positions.p1,
      teamLeadId: world.users.tlA,
      ownerId: owner,
      sourcerId: owner,
      sourceType: 'DIRECT',
      stage: 'NEW',
      maxStageReached: 1,
      stageEnteredAt: NOW,
      lastActivityAt: NOW,
    });
  }

  it('hides the bonus from a Recruiter who only owns an application', async () => {
    await ownedByRecB();
    await change(input('SET'));
    await expect(read(context('recB'))).rejects.toMatchObject({ status: 404 });
    await expect(
      change(input('REMOVE', own('150000')), context('recB')),
    ).rejects.toMatchObject({ status: 404 });
    const { items } = await listVacancyHistoryPage(
      context('recB'),
      vacancyId,
      {},
    );
    expect(items.map((item) => item.type)).not.toContain(
      'vacancy.bonus_changed',
    );
  });

  it.each([
    ['became a Head Recruiter', 'HEAD_RECRUITER', 403],
    ['lost every role', null, 404],
  ])('refuses the replay of an Admin who %s', async (_name, role, status) => {
    const key = randomUUID();
    await change(input('SET'), context(), key);
    const roles = role ? [{ role, verticalId: world.verticals.v1 }] : [];
    await expect(
      change(input('SET'), context('admin', { roles }), key),
    ).rejects.toMatchObject({ status });
    expect(await writes()).toEqual({ changes: 1, events: 1, audits: 1 });
  });

  it('asks an Admin with another role for the second factor', async () => {
    const roles = [
      { role: 'ADMIN', verticalId: null },
      { role: 'HEAD_RECRUITER', verticalId: world.verticals.v1 },
    ];
    await expect(
      change(input('SET'), context('admin', { aal: 'aal1', roles })),
    ).rejects.toMatchObject({ status: 401, code: 'MFA_REQUIRED' });
    expect(await writes()).toEqual(NOTHING);
  });
});

describe('vacancy history [BONUS-16, D302]', () => {
  const types = async (ctx: RequestContext) =>
    (await listVacancyHistoryPage(ctx, vacancyId, {})).items.map(
      (item) => item.type,
    );
  const change1 = () => change(input('SET'));

  it('shows the change with old, new and reason to the holders', async () => {
    await change1();
    for (const name of ['admin', 'head', 'recA'] as const) {
      const { items } = await listVacancyHistoryPage(
        context(name),
        vacancyId,
        {},
      );
      expect(items).toEqual([
        expect.objectContaining({
          type: 'vacancy.bonus_changed',
          actor: expect.objectContaining({ id: world.users.admin }),
          data: {
            from: { override: false, amountMinor: null },
            to: { override: true, amountMinor: '150000' },
            reason: 'Термінова вакансія',
          },
        }),
      ]);
    }
  });

  it.each(['tlA', 'hr'] as const)('hides the row from %s', async (name) => {
    await change1();
    expect(await types(context(name))).toEqual([]);
  });

  it('hides the row from a Recruiter who reads the free vacancy', async () => {
    vacancyId = await world.addVacancy();
    await change1();
    expect(await types(context('recB'))).toEqual([]);
    expect(await types(context('head'))).toEqual(['vacancy.bonus_changed']);
  });

  it('keeps counts and paging free of hidden rows', async () => {
    for (let index = 0; index < 31; index += 1)
      await database.admin`insert into app.entity_event (occurred_at,
        actor_kind, type, vertical_id, vacancy_id, subject_type, subject_id,
        payload, sensitivity)
        values (${new Date(Date.UTC(2026, 10, 1, 8, index)).toISOString()},
          'SYSTEM', 'vacancy.created', ${world.verticals.v1}, ${vacancyId},
          'vacancy', ${vacancyId}, '{"v":1}', 'GENERAL')`;
    await change1();
    const tl = await listVacancyHistoryPage(context('tlA'), vacancyId, {});
    expect(tl.items).toHaveLength(30);
    const rest = await listVacancyHistoryPage(context('tlA'), vacancyId, {
      cursor: tl.nextCursor!,
    });
    expect(rest.items).toHaveLength(1);
    expect(rest.nextCursor).toBeNull();
    expect((await types(context('recA')))[0]).toBe('vacancy.bonus_changed');
  });
});
