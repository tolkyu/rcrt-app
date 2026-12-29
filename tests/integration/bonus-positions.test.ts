import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { CreateBonusChangeInput } from '../../lib/schemas/bonus';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { changeBonus, listPositionBonuses } from '../../server/services/bonus';
import {
  createVacancyWorld,
  type VacancyWorld,
} from '../support/vacancy-world';
import { createTemporaryDatabase } from './temporary-database';

const NOW = new Date();
let database: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let client: ReturnType<typeof postgres>;
let db: RequestContext['db'];
let world: VacancyWorld;
let vacancyId: string;

beforeAll(async () => {
  database = await createTemporaryDatabase();
  client = postgres(database.source.DATABASE_URL, {
    max: 4,
    prepare: false,
  });
  db = drizzle(client, { schema });
  world = await createVacancyWorld(database.admin);
  vacancyId = await world.addVacancy();
}, 120_000);
afterAll(async () => {
  await client.end();
  await database.drop();
});
beforeEach(async () => {
  await database.admin`update app.position
    set bonus_amount_minor = null, bonus_scheme = null`;
});

type Roles = readonly { role: string; verticalId: string | null }[];
type Aal = 'aal1' | 'aal2';

const roles = {
  admin: () => [{ role: 'ADMIN', verticalId: null }],
  finance: () => [{ role: 'FINANCE', verticalId: null }],
  head: () => [{ role: 'HEAD_RECRUITER', verticalId: world.verticals.v1 }],
  recruiter: () => [{ role: 'RECRUITER', verticalId: world.verticals.v1 }],
  teamLead: () => [{ role: 'TEAM_LEAD', verticalId: world.verticals.v1 }],
  hr: () => [{ role: 'HR', verticalId: world.verticals.v1 }],
  headHr: () => [{ role: 'HEAD_HR', verticalId: world.verticals.v1 }],
};

function context(
  assigned: Roles = roles.admin(),
  aal: Aal = 'aal2',
): RequestContext {
  return {
    identity: { authUserId: randomUUID(), sessionId: randomUUID(), aal },
    auth: buildAuthContext({
      userId: world.users.admin as UserId,
      roles: assigned,
      aal,
      timezone: 'Europe/Kyiv',
    }),
    db,
    clock: { now: () => NOW },
    requestId: randomUUID(),
    ip: null,
    userAgent: null,
    mutationId: null,
  };
}

type Expected = CreateBonusChangeInput['expected'];
const NONE: Expected = { override: false, amountMinor: null, scheme: null };
const SPLIT: Expected = {
  override: false,
  amountMinor: '100000',
  scheme: 'SPLIT_30_70',
};

const setInput = (
  amountMinor = '100000',
  expected = NONE,
  scheme: 'SPLIT_30_70' | 'FULL' | undefined = 'SPLIT_30_70',
): CreateBonusChangeInput => ({
  target: { type: 'POSITION', id: world.positions.p1 },
  mode: 'SET',
  amountMinor,
  scheme,
  reason: 'Причина зміни',
  expected,
});
const removeInput = (expected: Expected): CreateBonusChangeInput => ({
  target: { type: 'POSITION', id: world.positions.p1 },
  mode: 'REMOVE',
  reason: 'Більше не платимо',
  expected,
});

const change = (
  input: CreateBonusChangeInput,
  key: string = randomUUID(),
  ctx: RequestContext = context(),
) => changeBonus(ctx, input, key);

async function stored() {
  const [row] = await database.admin`
    select bonus_amount_minor::text as amount, bonus_scheme as scheme, version
    from app.position where id = ${world.positions.p1}`;
  return { ...row };
}

async function writes() {
  const [row] = await database.admin`select
    (select count(*)::int from app.bonus_change) as changes,
    (select count(*)::int from app.entity_event
      where type = 'position.bonus_changed') as events,
    (select count(*)::int from app.audit_log
      where action = 'position.bonus_changed') as audits`;
  return { ...row };
}

describe('direct Admin change of a position bonus [BONUS-01, BONUS-18, D301]', () => {
  it('writes the change, the position, the BONUS event and the audit row', async () => {
    const before = await writes();
    const result = await change(setInput());

    expect(result).toMatchObject({
      target: { type: 'POSITION', id: world.positions.p1 },
      mode: 'SET',
      amountMinor: '100000',
      scheme: 'SPLIT_30_70',
      status: 'APPROVED',
      requestedAt: NOW.toISOString(),
      decidedAt: NOW.toISOString(),
    });
    expect(await stored()).toEqual({
      amount: '100000',
      scheme: 'SPLIT_30_70',
      version: 1,
    });
    expect(await writes()).toEqual({
      changes: before.changes + 1,
      events: before.events + 1,
      audits: before.audits + 1,
    });
    const [event] = await database.admin`
      select e.sensitivity, e.subject_type, e.subject_id, e.vertical_id,
        e.payload, p.data
      from app.entity_event e join app.entity_event_pii p on p.event_id = e.id
      where e.type = 'position.bonus_changed' order by e.id desc limit 1`;
    expect({ ...event }).toEqual({
      sensitivity: 'BONUS',
      subject_type: 'position',
      subject_id: world.positions.p1,
      vertical_id: world.verticals.v1,
      payload: {
        v: 1,
        changeId: result.id,
        from: { amountMinor: null, scheme: null },
        to: { amountMinor: '100000', scheme: 'SPLIT_30_70' },
      },
      data: { reason: 'Причина зміни' },
    });
    const [audit] = await database.admin`select before, after
      from app.audit_log where action = 'position.bonus_changed'
      order by id desc limit 1`;
    expect({ ...audit }).toEqual({
      before: { bonusAmountUsd: null, bonusScheme: null },
      after: {
        bonusAmountUsd: '1000',
        bonusScheme: 'SPLIT_30_70',
        reason: 'Причина зміни',
      },
    });
  });

  it('keeps the scheme when it is omitted and when the amount is removed', async () => {
    await change(setInput());
    await change(setInput('200000', SPLIT, undefined));
    expect(await stored()).toMatchObject({
      amount: '200000',
      scheme: 'SPLIT_30_70',
    });

    const removed = await change(
      removeInput({ ...SPLIT, amountMinor: '200000' }),
    );
    expect(removed).toMatchObject({ amountMinor: null, scheme: null });
    expect(await stored()).toMatchObject({
      amount: null,
      scheme: 'SPLIT_30_70',
    });
  });

  it('needs a scheme for a position without one', async () => {
    const before = await writes();
    await expect(
      change({ ...setInput(), mode: 'SET', scheme: undefined } as never),
    ).rejects.toMatchObject({
      status: 400,
      errors: [{ path: 'body.scheme', code: 'scheme_required' }],
    });
    expect(await writes()).toEqual(before);
  });

  it.each([
    ['amount', { ...SPLIT, amountMinor: '90000' }],
    ['scheme', { ...SPLIT, scheme: 'FULL' as const }],
    ['presence', NONE],
  ])('answers STALE_STATE on another %s', async (_name, expected) => {
    await change(setInput());
    const before = await writes();
    await expect(change(setInput('300000', expected))).rejects.toMatchObject({
      status: 409,
      code: 'STALE_STATE',
    });
    expect(await writes()).toEqual(before);
    expect(await stored()).toMatchObject({ amount: '100000' });
  });

  it('refuses a change that changes nothing', async () => {
    await change(setInput());
    const before = await writes();
    await expect(change(setInput('100000', SPLIT))).rejects.toMatchObject({
      status: 409,
      code: 'NOTHING_CHANGED',
    });
    expect(await writes()).toEqual(before);
  });

  it('replays the same key once and refuses it for another body', async () => {
    const key = randomUUID();
    const first = await change(setInput(), key);
    const before = await writes();

    expect(await change(setInput(), key)).toEqual(first);
    await expect(change(setInput('200000'), key)).rejects.toMatchObject({
      status: 409,
      code: 'IDEMPOTENCY_KEY_REUSED',
    });
    expect(await writes()).toEqual(before);
  });

  it.each([
    ['became a Head Recruiter', () => context(roles.head()), 403, 'FORBIDDEN'],
    ['lost every role', () => context([]), 404, 'NOT_FOUND'],
    [
      'has no second factor',
      () => context(roles.admin(), 'aal1'),
      401,
      'MFA_REQUIRED',
    ],
  ])(
    'refuses the replay of an actor who %s',
    async (_name, actor, status, code) => {
      const key = randomUUID();
      await change(setInput(), key);
      const before = await writes();
      await expect(change(setInput(), key, actor())).rejects.toMatchObject({
        status,
        code,
      });
      expect(await writes()).toEqual(before);
    },
  );

  it('lets one of two concurrent edits win', async () => {
    const before = await writes();
    const results = await Promise.allSettled([
      change(setInput('100000')),
      change(setInput('200000')),
    ]);

    expect(results.map((result) => result.status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect(
      results.find((result) => result.status === 'rejected'),
    ).toMatchObject({ reason: { code: 'STALE_STATE' } });
    expect((await writes()).changes).toBe(before.changes + 1);
  });

  it('answers two concurrent presses of one key with one change', async () => {
    const key = randomUUID();
    const before = await writes();
    const [first, second] = await Promise.all([
      change(setInput(), key),
      change(setInput(), key),
    ]);
    expect(second).toEqual(first);
    expect((await writes()).changes).toBe(before.changes + 1);
  });

  it('answers 404 for an unknown position', async () => {
    await expect(
      change({
        ...setInput(),
        target: { type: 'POSITION', id: randomUUID() },
      } as CreateBonusChangeInput),
    ).rejects.toMatchObject({ status: 404 });
  });
});

const denied: readonly [keyof typeof roles, Aal, number, string][] = [
  ['admin', 'aal1', 401, 'MFA_REQUIRED'],
  ['head', 'aal2', 403, 'FORBIDDEN'],
  ['recruiter', 'aal2', 403, 'FORBIDDEN'],
  ['finance', 'aal2', 404, 'NOT_FOUND'],
  ['teamLead', 'aal2', 404, 'NOT_FOUND'],
  ['hr', 'aal2', 404, 'NOT_FOUND'],
  ['headHr', 'aal2', 404, 'NOT_FOUND'],
];

describe('who may write position bonuses [D302, D309]', () => {
  it.each(denied)('refuses %s at %s', async (role, aal, status, code) => {
    const before = await writes();
    await expect(
      change(setInput(), randomUUID(), context(roles[role](), aal)),
    ).rejects.toMatchObject({ status, code });
    expect(await writes()).toEqual(before);
  });
});

describe('who reads position bonuses [D302, D309]', () => {
  const visible = async (ctx: RequestContext, verticalId?: string) =>
    (await listPositionBonuses(ctx, { verticalId })).items.map(
      (item) => item.id,
    );

  it('shows the Admin both verticals with the stored terms', async () => {
    await change(setInput());
    const { items } = await listPositionBonuses(context(), {});
    expect(items).toHaveLength(2);
    expect(items.find((item) => item.id === world.positions.p1)).toEqual({
      id: world.positions.p1,
      verticalId: world.verticals.v1,
      name: expect.any(String),
      isActive: true,
      amountMinor: '100000',
      scheme: 'SPLIT_30_70',
    });
  });

  it('shows the Head Recruiter the own vertical only', async () => {
    const ctx = context(roles.head());
    expect(await visible(ctx)).toEqual([world.positions.p1]);
    expect(await visible(ctx, world.verticals.v2)).toEqual([]);
  });

  it('does not widen a Head Recruiter by a Recruiter role elsewhere', async () => {
    const ctx = context([
      ...roles.head(),
      { role: 'RECRUITER', verticalId: world.verticals.v2 },
    ]);
    expect(await visible(ctx)).toEqual([world.positions.p1]);
  });

  it.each(denied.filter(([role]) => role !== 'head'))(
    'refuses %s at %s',
    async (role, aal, status, code) => {
      await expect(
        listPositionBonuses(context(roles[role](), aal), {}),
      ).rejects.toMatchObject({ status, code });
    },
  );
});

describe('database guards of migration 0051 [ADR-032 §3.1]', () => {
  const asRuntime = (statement: string) => database.runtime.unsafe(statement);

  it.each([
    ['update app.bonus_change set status = status', 'BONUS_CHANGE_IMMUTABLE'],
    ['delete from app.bonus_change', 'BONUS_CHANGE_IMMUTABLE'],
  ])('guards the owner too: %s', async (statement, message) => {
    await change(setInput());
    await expect(database.admin.unsafe(statement)).rejects.toMatchObject({
      code: 'P0001',
      message,
    });
  });

  it('lets the runtime decide a pending row only', async () => {
    const [row] = await database.admin<{ id: string }[]>`
      insert into app.bonus_change (vertical_id, position_id, mode, amount_minor,
        base_override, reason, status, requested_by, requested_at)
      values (${world.verticals.v1}, ${world.positions.p1}, 'SET', 100000,
        false, 'Запит', 'PENDING', ${world.users.head}, ${NOW.toISOString()})
      returning id`;
    await expect(
      database.admin`update app.bonus_change set amount_minor = 200000
        where id = ${row!.id}`,
    ).rejects.toMatchObject({ message: 'BONUS_CHANGE_IMMUTABLE' });
    await expect(
      database.runtime`update app.bonus_change set status = 'WITHDRAWN',
        decided_by = requested_by, decided_at = requested_at
        where id = ${row!.id}`,
    ).resolves.toMatchObject({ count: 1 });
    await expect(
      database.runtime`update app.bonus_change set status = 'APPROVED'
        where id = ${row!.id}`,
    ).rejects.toMatchObject({ message: 'BONUS_CHANGE_IMMUTABLE' });
  });

  it.each([
    'delete from app.bonus_change',
    "update app.bonus_change set reason = 'інша'",
    'update app.bonus_change set amount_minor = 200',
    'truncate app.bonus_change',
  ])('gives the runtime no right for %s', async (statement) => {
    await expect(asRuntime(statement)).rejects.toMatchObject({
      code: '42501',
    });
  });

  it.each([
    [
      'position_bonus_amount_chk',
      "bonus_amount_minor = 150, bonus_scheme = 'FULL'",
    ],
    [
      'position_bonus_amount_chk',
      "bonus_amount_minor = 0, bonus_scheme = 'FULL'",
    ],
    ['position_bonus_scheme_chk', "bonus_scheme = 'OTHER'"],
    ['position_bonus_scheme_required_chk', 'bonus_amount_minor = 100000'],
  ])('refuses %s: %s', async (constraint, assignment) => {
    await expect(
      asRuntime(`update app.position set ${assignment}`),
    ).rejects.toMatchObject({ constraint_name: constraint });
  });

  it.each([
    ['vacancy_bonus_override_chk', 'bonus_amount_minor = 100000'],
    [
      'vacancy_bonus_amount_chk',
      'bonus_override = true, bonus_amount_minor = 101',
    ],
  ])('refuses %s: %s', async (constraint, assignment) => {
    await expect(
      asRuntime(
        `update app.vacancy set ${assignment} where id = '${vacancyId}'`,
      ),
    ).rejects.toMatchObject({ constraint_name: constraint });
  });

  it('accepts a vacancy row without a scheme and refuses one with it', async () => {
    const insert = (scheme: string | null) =>
      database.runtime`insert into app.bonus_change (vertical_id, vacancy_id,
        mode, scheme, base_override, reason, status, requested_by,
        requested_at, decided_by, decided_at)
        values (${world.verticals.v1}, ${vacancyId}, 'INHERIT', ${scheme},
          true, 'Причина', 'APPROVED', ${world.users.admin},
          ${NOW.toISOString()}, ${world.users.admin}, ${NOW.toISOString()})`;
    await expect(insert(null)).resolves.toMatchObject({ count: 1 });
    await expect(insert('FULL')).rejects.toMatchObject({
      constraint_name: 'bonus_change_scheme_chk',
    });
  });

  async function row(values: Record<string, string | number | null> = {}) {
    await database.runtime`insert into app.bonus_change ${database.runtime({
      vertical_id: world.verticals.v1,
      vacancy_id: vacancyId,
      mode: 'INHERIT',
      base_override: true,
      reason: 'Причина',
      status: 'APPROVED',
      requested_by: world.users.admin,
      requested_at: NOW.toISOString(),
      decided_by: world.users.admin,
      decided_at: NOW.toISOString(),
      ...values,
    })}`;
  }

  it('refuses a correction of a change of another vacancy', async () => {
    const id = randomUUID();
    await row({ id });
    await expect(
      row({ vacancy_id: await world.addVacancy(), corrects_id: id }),
    ).rejects.toMatchObject({ constraint_name: 'bonus_change_corrects_fk' });
    await expect(row({ corrects_id: id })).resolves.toBeUndefined();
  });

  it('refuses a row that corrects itself', async () => {
    const id = randomUUID();
    await expect(row({ id, corrects_id: id })).rejects.toMatchObject({
      constraint_name: 'bonus_change_corrects_chk',
    });
  });

  it.each([
    ['vacancy', 'bonus_change_vacancy_fk'],
    ['position', 'bonus_change_position_fk'],
  ])('refuses a %s of another vertical', async (target, constraint) => {
    await expect(
      row({
        vertical_id: world.verticals.v2,
        ...(target === 'position'
          ? {
              vacancy_id: null,
              position_id: world.positions.p1,
              mode: 'REMOVE',
            }
          : {}),
      }),
    ).rejects.toMatchObject({ constraint_name: constraint });
  });

  it.each([
    ['bonus_change_decided_chk', 'decider missing', { decided_by: null }],
    ['bonus_change_decided_chk', 'time missing', { decided_at: null }],
    ['bonus_change_decided_chk', 'pending decided', { status: 'PENDING' }],
    ['bonus_change_decline_chk', 'no comment', { status: 'DECLINED' }],
    ['bonus_change_decline_chk', 'comment', { decline_reason: 'Ні' }],
    [
      'bonus_change_decline_reason_chk',
      'blank comment',
      { status: 'DECLINED', decline_reason: '   ' },
    ],
    [
      'bonus_change_decline_reason_chk',
      'long comment',
      { status: 'DECLINED', decline_reason: 'а'.repeat(501) },
    ],
  ])('refuses %s: %s', async (constraint, _name, values) => {
    await expect(row(values)).rejects.toMatchObject({
      constraint_name: constraint,
    });
  });

  const offset = (minutes: number) =>
    new Date(NOW.getTime() + minutes * 60_000).toISOString();

  it.each([
    ['backdated by two days', -2 * 24 * 60],
    ['dated in the future', 60],
  ])('refuses a decision %s', async (_name, minutes) => {
    const refused = { code: 'P0001', message: 'BONUS_CHANGE_DECIDED_AT' };
    await expect(row({ decided_at: offset(minutes) })).rejects.toMatchObject(
      refused,
    );
    const id = randomUUID();
    await row({ id, status: 'PENDING', decided_by: null, decided_at: null });
    await expect(
      database.runtime`update app.bonus_change set status = 'WITHDRAWN',
        decided_by = requested_by, decided_at = ${offset(minutes)}
        where id = ${id}`,
    ).rejects.toMatchObject(refused);
    await database.admin`update app.bonus_change set status = 'WITHDRAWN',
      decided_by = requested_by, decided_at = ${offset(0)} where id = ${id}`;
  });
});
