import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bonusPartListQuerySchema,
  type BonusPartListQuery,
} from '../../lib/schemas/bonus-parts';
import { decodeTimeUuidCursor } from '../../lib/schemas/cursor';
import { can } from '../../server/authz/can';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId, VerticalId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { fixedClock } from '../../server/domain/clock';
import {
  getApplicationBonus,
  listBonusPartOptions,
  listBonusPartsFor,
  exportBonusParts,
} from '../../server/services/bonus-parts';
import {
  createVacancyWorld,
  type VacancyWorld,
} from '../support/vacancy-world';
import { createTemporaryDatabase } from './temporary-database';

let database: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let client: ReturnType<typeof postgres>;
let db: RequestContext['db'];
let world: VacancyWorld;

type Name = keyof VacancyWorld['users'];
type Roles = readonly { role: string; verticalId: string | null }[];
type State = 'PLANNED' | 'EARNED' | 'PAID' | 'CANCELLED';
const STATES = ['PLANNED', 'EARNED', 'PAID', 'CANCELLED'] as const;

interface Seeded {
  readonly id: string;
  readonly applicationId: string;
  readonly candidateId: string;
  readonly vacancyId: string;
  readonly vertical: 'v1' | 'v2';
  readonly owner: Name;
  readonly recipient: Name | null;
  readonly state: State;
  readonly day: string;
}

const parts: Record<string, Seeded> = {};
const applications: Record<string, Omit<Seeded, 'id' | 'state' | 'day'>> = {};

async function addApplication(
  key: string,
  vertical: 'v1' | 'v2',
  owner: Name,
  { terms = true, sourcer = owner }: { terms?: boolean; sourcer?: Name } = {},
) {
  const vacancyId =
    vertical === 'v1'
      ? await world.addVacancy({}, [world.users.recA])
      : world.v.otherAssigned;
  const candidateId = randomUUID();
  const applicationId = randomUUID();
  const userId = world.users[owner];
  const verticalId = world.verticals[vertical];
  const positionId = world.positions[vertical === 'v1' ? 'p1' : 'p2'];
  await database.admin.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`insert into app.candidate (id, vertical_id, full_name, search_name,
      sourcer_id, owner_id, sourcer_since, last_activity_at, created_by)
      values (${candidateId}, ${verticalId}, ${`Кандидат ${key}`}, ${key},
      ${userId}, ${userId}, now(), now(), ${userId})`;
    await tx`insert into app.application (id, candidate_id, vacancy_id,
      vertical_id, position_id, stage, max_stage_reached, owner_id, sourcer_id,
      source_type, stage_entered_at, last_activity_at, created_by,
      bonus_amount_minor, bonus_scheme, bonus_fixed_at)
      values (${applicationId}, ${candidateId}, ${vacancyId}, ${verticalId},
      ${positionId}, 'PROBATION', 8, ${userId}, ${world.users[sourcer]},
      'DIRECT', now(),
      now(), ${userId}, ${terms ? 100000 : null},
      ${terms ? 'SPLIT_30_70' : null}, ${terms ? new Date().toISOString() : null})`;
  });
  applications[key] = {
    applicationId,
    candidateId,
    vacancyId,
    vertical,
    owner,
    recipient: null,
  };
}

async function addPart(
  key: string,
  application: string,
  state: State,
  day: string,
  recipient: Name | null = null,
  kind: 'DAY_30' | 'PASS' = 'DAY_30',
) {
  const id = randomUUID();
  const at = applications[application]!;
  const earned = state === 'EARNED' || state === 'PAID';
  const paid = state === 'PAID';
  await database.admin.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`insert into app.bonus_part (id, application_id, vertical_id, kind,
      amount_minor, state, expected_on, earned_on, recipient_id, cancelled_at,
      payout_month, paid_at, paid_by)
      values (${id}, ${at.applicationId}, ${world.verticals[at.vertical]},
      ${kind}, ${kind === 'DAY_30' ? 30000 : 70000}, ${state}, ${day},
      ${earned ? day : null},
      ${recipient ? world.users[recipient] : null},
      ${state === 'CANCELLED' ? `${day}T00:00:00Z` : null},
      ${paid ? '2026-12-01' : null}, ${paid ? `${day}T00:00:00Z` : null},
      ${paid ? world.users.finance : null})`;
  });
  parts[key] = { ...at, id, state, day, recipient };
}

beforeAll(async () => {
  database = await createTemporaryDatabase();
  client = postgres(database.source.DATABASE_URL, { max: 4, prepare: false });
  db = drizzle(client, { schema });
  world = await createVacancyWorld(database.admin);
  await addApplication('a', 'v1', 'recA');
  await addApplication('b', 'v1', 'recB', { sourcer: 'recA' });
  await addApplication('sourced', 'v1', 'recB', { sourcer: 'recD' });
  await addApplication('c', 'v2', 'recC');
  await addApplication('bare', 'v1', 'recA', { terms: false });
  await addPart('aPlanned', 'a', 'PLANNED', '2027-02-01', null, 'PASS');
  await addPart('aEarned', 'a', 'EARNED', '2026-12-01', 'recA');
  await addPart('bPlanned', 'b', 'PLANNED', '2027-01-01', null, 'PASS');
  await addPart('bPaid', 'b', 'PAID', '2026-11-01', 'recA');
  await addPart('cEarned', 'c', 'EARNED', '2026-12-01', 'recC');
  await addPart('cCancelled', 'c', 'CANCELLED', '2026-10-01', 'recA', 'PASS');
}, 180_000);
afterAll(async () => {
  await client.end();
  await database.drop();
});

function context(
  name: Name,
  { roles, aal = 'aal2' }: { roles?: Roles; aal?: 'aal1' | 'aal2' } = {},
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
    clock: fixedClock(new Date('2026-12-29T10:00:00Z')),
    requestId: randomUUID(),
    ip: null,
    userAgent: null,
    mutationId: null,
  };
}
const role = (name: string, vertical: 'v1' | 'v2' | null) => ({
  role: name,
  verticalId: vertical && world.verticals[vertical],
});

const keyOf = (id: string) =>
  Object.entries(parts).find(([, part]) => part.id === id)![0];
const ALL = { state: undefined } satisfies BonusPartListQuery;

async function everything(
  ctx: RequestContext,
  query: BonusPartListQuery = ALL,
) {
  const answers = await Promise.all(
    (query.state ? [query.state] : STATES).map((state) =>
      listBonusPartsFor(ctx, { ...query, state }),
    ),
  );
  return answers.flatMap((answer) => answer.items);
}
const keys = async (ctx: RequestContext, query?: BonusPartListQuery) =>
  (await everything(ctx, query)).map((item) => keyOf(item.id)).sort();

const actors: readonly [string, () => RequestContext, string[]][] = [
  [
    'an Admin',
    () => context('admin'),
    ['aEarned', 'aPlanned', 'bPaid', 'bPlanned', 'cCancelled', 'cEarned'],
  ],
  [
    'Finance',
    () => context('finance'),
    ['aEarned', 'aPlanned', 'bPaid', 'bPlanned', 'cCancelled', 'cEarned'],
  ],
  [
    'the Head Recruiter',
    () => context('head'),
    ['aEarned', 'aPlanned', 'bPaid', 'bPlanned'],
  ],
  [
    'a Recruiter',
    () => context('recA'),
    ['aEarned', 'aPlanned', 'bPaid', 'cCancelled'],
  ],
  ['another Recruiter', () => context('recB'), ['bPlanned']],
  [
    'a Recruiter who moved to another vertical',
    () => context('recA', { roles: [role('RECRUITER', 'v2')] }),
    ['aEarned', 'bPaid', 'cCancelled'],
  ],
  [
    'a Head Recruiter who is a Recruiter elsewhere',
    () =>
      context('recA', {
        roles: [role('HEAD_RECRUITER', 'v2'), role('RECRUITER', 'v1')],
      }),
    ['aEarned', 'aPlanned', 'bPaid', 'cCancelled', 'cEarned'],
  ],
  [
    'a Recruiter who is also Finance',
    () =>
      context('recB', {
        roles: [role('RECRUITER', 'v1'), role('FINANCE', null)],
      }),
    ['aEarned', 'aPlanned', 'bPaid', 'bPlanned', 'cCancelled', 'cEarned'],
  ],
];

describe('filtered CSV scope [BONUS-13, STAT-07, AUD-01]', () => {
  it.each(actors)(
    'exports exactly the filtered list for %s, beyond the page',
    async (_label, actor) => {
      for (const state of STATES) {
        const ctx = actor();
        const list = await listBonusPartsFor(ctx, { state, sort: 'recipient' });
        const csv = await exportBonusParts(ctx, {
          state,
          sort: 'recipient',
          ...{ limit: 1, cursor: 'ignored' },
        });
        const lines = csv.split('\r\n').slice(1, -1);
        expect(lines).toHaveLength(list.items.length);
        for (const [index, item] of list.items.entries()) {
          expect(lines[index]).toContain(`;"${item.candidate.number}";`);
          expect(lines[index]).toContain(`"${item.recruiter.fullName}";`);
        }
        for (const row of Object.values(parts))
          for (const id of [
            row.id,
            row.applicationId,
            row.candidateId,
            row.vacancyId,
          ])
            expect(csv).not.toContain(id);
        expect(csv).not.toContain('/candidates/');
        expect(csv).not.toContain('@demo');
      }
    },
  );
  it.each(['tlA', 'hr', 'nobody'] as const)('denies %s', async (name) => {
    await expect(exportBonusParts(context(name), {})).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
  });
  it.each(['admin', 'finance'] as const)(
    'requires MFA for %s',
    async (name) => {
      await expect(
        exportBonusParts(context(name, { aal: 'aal1' }), {}),
      ).rejects.toMatchObject({ status: 401, code: 'MFA_REQUIRED' });
    },
  );
  it('applies all filters and refuses a forged recipient filter', async () => {
    await expect(
      exportBonusParts(context('recA'), { recipientId: world.users.recB }),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    const csv = await exportBonusParts(context('finance'), {
      state: 'PAID',
      recipientId: world.users.recA,
      payoutMonth: '2026-12',
      verticalId: world.verticals.v1,
      positionId: world.positions.p1,
    });
    expect(csv.split('\r\n')).toHaveLength(3);
    expect(csv).toContain('"Виплачено";"12.2026"');
    const empty = await exportBonusParts(context('head'), {
      verticalId: world.verticals.v2,
    });
    expect(empty.split('\r\n')).toHaveLength(2);
  });
  it('audits actor, filters and count without names or candidate identifiers', async () => {
    const ctx = context('finance');
    await exportBonusParts(ctx, { state: 'PAID', payoutMonth: '2026-12' });
    const [audit] = await database.admin<
      { actor: string; details: unknown; before: unknown; after: unknown }[]
    >`select actor_id as actor, details, before, after from app.audit_log where request_id = ${ctx.requestId} and action = 'bonus.exported'`;
    expect(audit).toEqual({
      actor: world.users.finance,
      details: {
        rowCount: 1,
        payoutMonth: 202612,
        states: ['PAID'],
        sort: 'date',
      },
      before: null,
      after: null,
    });
  });
  it('exports only the numbered stub after candidate purge', async () => {
    const candidateId = applications.a!.candidateId;
    await database.admin.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update app.candidate set purged_at = now(), purged_by = ${world.users.admin},
        full_name = null, search_name = '', search_contacts = '' where id = ${candidateId}`;
    });
    try {
      const csv = await exportBonusParts(context('finance'), {});
      expect(csv).toContain('(видалено)');
      expect(csv).not.toContain('Кандидат a');
      expect(csv).not.toContain(candidateId);
    } finally {
      await database.admin.begin(async (tx) => {
        await tx`set local session_replication_role = replica`;
        await tx`update app.candidate set purged_at = null, purged_by = null,
          full_name = 'Кандидат a', search_name = 'a' where id = ${candidateId}`;
      });
    }
  });
});

describe('the scoped parts list [BONUS-14, BONUS-20, D28]', () => {
  it.each(actors)('shows %s the right parts', async (_name, actor, seen) => {
    expect(await keys(actor())).toEqual([...seen].sort());
  });

  it.each(actors)('agrees with can() for %s', async (_name, actor, seen) => {
    const { auth } = actor();
    const allowed = Object.entries(parts)
      .filter(([, part]) =>
        can(auth, 'bonus.read', {
          type: 'bonus_part',
          id: part.id,
          verticalId: world.verticals[part.vertical] as VerticalId,
          state: part.state,
          ownerId: world.users[part.owner] as UserId,
          recipientId: part.recipient
            ? (world.users[part.recipient] as UserId)
            : null,
        }),
      )
      .map(([key]) => key)
      .sort();
    expect(allowed).toEqual([...seen].sort());
  });

  it.each<[string, () => RequestContext, number, string]>([
    ['a Team Lead', () => context('tlA'), 404, 'NOT_FOUND'],
    ['HR', () => context('hr'), 404, 'NOT_FOUND'],
    [
      'Head HR',
      () => context('nobody', { roles: [role('HEAD_HR', 'v1')] }),
      404,
      'NOT_FOUND',
    ],
    ['no role', () => context('nobody'), 404, 'NOT_FOUND'],
    [
      'Finance at aal1',
      () => context('finance', { aal: 'aal1' }),
      401,
      'MFA_REQUIRED',
    ],
    [
      'an Admin at aal1',
      () => context('admin', { aal: 'aal1' }),
      401,
      'MFA_REQUIRED',
    ],
  ])('refuses %s', async (_name, actor, status, code) => {
    await expect(listBonusPartsFor(actor(), {})).rejects.toMatchObject({
      status,
      code,
    });
  });

  it('refuses a Recruiter who asks for another recipient', async () => {
    await expect(
      listBonusPartsFor(context('recB'), { recipientId: world.users.recA }),
    ).rejects.toMatchObject({ status: 404 });
    expect(
      await keys(context('recA'), { recipientId: world.users.recA }),
    ).toHaveLength(4);
  });

  it('filters by the holder: recipient, or owner while planned', async () => {
    expect(
      await keys(context('head'), { recipientId: world.users.recB }),
    ).toEqual(['bPlanned']);
    expect(
      await keys(context('head'), { recipientId: world.users.recC }),
    ).toEqual([]);
  });

  it('filters by vertical and position', async () => {
    expect(
      await keys(context('admin'), { verticalId: world.verticals.v2 }),
    ).toEqual(['cCancelled', 'cEarned']);
    expect(
      await keys(context('admin'), { positionId: world.positions.p2 }),
    ).toEqual(['cCancelled', 'cEarned']);
    expect(
      await keys(context('head'), { verticalId: world.verticals.v2 }),
    ).toEqual([]);
  });

  it('lists what is not paid yet by default, nearest date first', async () => {
    const { items } = await listBonusPartsFor(context('admin'), {});
    expect(items.map((item) => item.state)).toEqual([
      'EARNED',
      'EARNED',
      'PLANNED',
      'PLANNED',
    ]);
    const days = items.map((item) => item.earnedOn ?? item.expectedOn);
    expect(days).toEqual([...days].sort());
  });

  it('shows the paid rows of a payout month', async () => {
    const { items, totals } = await listBonusPartsFor(context('admin'), {
      payoutMonth: '2026-12',
    });
    expect(items.map((item) => keyOf(item.id))).toEqual(['bPaid']);
    expect(items[0]!.payoutMonth).toBe('2026-12');
    expect(totals.PAID).toEqual({ count: 1, amountMinor: '30000' });
    expect(totals.EARNED).toEqual({ count: 0, amountMinor: '0' });
  });

  it.each(actors)('totals match the rows of %s', async (_name, actor) => {
    const rows = await everything(actor());
    const { totals } = await listBonusPartsFor(actor(), { state: 'PAID' });
    for (const state of STATES) {
      const own = rows.filter((row) => row.state === state);
      expect(totals[state]).toEqual({
        count: own.length,
        amountMinor: own
          .reduce((sum, row) => sum + BigInt(row.amountMinor), 0n)
          .toString(),
      });
    }
  });

  it.each(['admin', 'head', 'finance', 'recA'] as const)(
    'pages by recipient for %s without loss or duplicates',
    async (name) => {
      const ctx = context(name);
      const all = await listBonusPartsFor(ctx, { sort: 'recipient' });
      const seen: string[] = [];
      let cursor: string | undefined;
      do {
        const page = await listBonusPartsFor(ctx, {
          sort: 'recipient',
          limit: 1,
          ...(cursor && { cursor }),
        });
        expect(page.totals).toEqual(all.totals);
        seen.push(...page.items.map((item) => item.id));
        cursor = page.nextCursor ?? undefined;
      } while (cursor && seen.length <= all.items.length);
      expect(cursor).toBeUndefined();
      expect(seen).toEqual(all.items.map((item) => item.id));
      expect(new Set(seen).size).toBe(seen.length);
      const names = all.items.map((item) => item.recruiter.fullName);
      expect(names).toEqual([...names].sort());
    },
  );

  it('pages equal recipient names by holder, date and part ID', async () => {
    const users = await database.admin<
      { id: string; full_name: string }[]
    >`select id, full_name from app.app_user where id in (${world.users.recA}, ${world.users.recB})`;
    try {
      await database.admin`update app.app_user set full_name = 'Recipient tie' where id in (${world.users.recA}, ${world.users.recB})`;
      const all = await listBonusPartsFor(context('admin'), {
        sort: 'recipient',
      });
      const tied = all.items.filter(
        (item) =>
          item.recruiter.id === world.users.recA ||
          item.recruiter.id === world.users.recB,
      );
      const expected = [...tied].sort(
        (a, b) =>
          a.recruiter.id.localeCompare(b.recruiter.id) ||
          (a.earnedOn ?? a.expectedOn).localeCompare(
            b.earnedOn ?? b.expectedOn,
          ) ||
          a.id.localeCompare(b.id),
      );
      expect(tied.map((item) => item.id)).toEqual(
        expected.map((item) => item.id),
      );
      const seen: string[] = [];
      let cursor: string | undefined;
      do {
        const page = await listBonusPartsFor(context('admin'), {
          sort: 'recipient',
          limit: 1,
          ...(cursor && { cursor }),
        });
        seen.push(...page.items.map((item) => item.id));
        cursor = page.nextCursor ?? undefined;
      } while (cursor && seen.length <= all.items.length);
      expect(seen).toEqual(all.items.map((item) => item.id));
      expect(cursor).toBeUndefined();
    } finally {
      for (const user of users)
        await database.admin`update app.app_user set full_name = ${user.full_name} where id = ${user.id}`;
    }
  });

  it.each(actors)(
    'restricts filter options to the parts readable by %s',
    async (_name, actor) => {
      const ctx = actor();
      const rows = await everything(ctx);
      const options = await listBonusPartOptions(ctx);
      expect(options.recruiters.map((item) => item.id).sort()).toEqual(
        [...new Set(rows.map((item) => item.recruiter.id))].sort(),
      );
      expect(options.verticals.map((item) => item.id).sort()).toEqual(
        [...new Set(rows.map((item) => item.verticalId))].sort(),
      );
      expect(options.positions.map((item) => item.name).sort()).toEqual(
        [
          ...new Set(
            rows.flatMap((item) =>
              item.positionName ? [item.positionName] : [],
            ),
          ),
        ].sort(),
      );
    },
  );

  it.each(['tlA', 'hr', 'nobody'] as const)(
    'denies filter options to %s',
    async (name) => {
      await expect(listBonusPartOptions(context(name))).rejects.toMatchObject({
        status: 404,
        code: 'NOT_FOUND',
      });
    },
  );
  it('denies Head HR and a Finance session without MFA filter options', async () => {
    await expect(
      listBonusPartOptions(
        context('nobody', { roles: [role('HEAD_HR', 'v1')] }),
      ),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    await expect(
      listBonusPartOptions(context('finance', { aal: 'aal1' })),
    ).rejects.toMatchObject({ status: 401, code: 'MFA_REQUIRED' });
  });

  it('pages in a fixed order, ties by id', async () => {
    const whole = await listBonusPartsFor(context('admin'), {});
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await listBonusPartsFor(context('admin'), {
        limit: 1,
        ...(cursor && { cursor }),
      });
      seen.push(...page.items.map((item) => item.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(seen).toEqual(whole.items.map((item) => item.id));
    expect(whole.nextCursor).toBeNull();
  });

  it('keeps filtered totals across states and cursor pages', async () => {
    const filters = {
      recipientId: world.users.recA,
      positionId: world.positions.p1,
      verticalId: world.verticals.v1,
    };
    const first = await listBonusPartsFor(context('admin'), {
      ...filters,
      limit: 1,
    });
    expect(first.nextCursor).not.toBeNull();
    const next = await listBonusPartsFor(context('admin'), {
      ...filters,
      cursor: first.nextCursor!,
      limit: 1,
    });
    const paid = await listBonusPartsFor(context('admin'), {
      ...filters,
      state: 'PAID',
    });
    expect(next.totals).toEqual(first.totals);
    expect(paid.totals).toEqual(first.totals);
    expect(first.totals.PLANNED).toEqual({ count: 1, amountMinor: '70000' });
    expect(first.totals.EARNED).toEqual({ count: 1, amountMinor: '30000' });
    expect(first.totals.PAID).toEqual({ count: 1, amountMinor: '30000' });
    expect(first.totals.CANCELLED).toEqual({ count: 0, amountMinor: '0' });
    expect(first.items[0]!.id).toBe(parts.aEarned!.id);
    expect(next.items[0]!.id).toBe(parts.aPlanned!.id);
    expect(next.nextCursor).toBeNull();
  });

  it.each<[string, () => RequestContext]>([
    ['Finance', () => context('finance')],
    [
      'Finance with a Recruiter role',
      () =>
        context('recA', {
          roles: [role('FINANCE', null), role('RECRUITER', 'v1')],
        }),
    ],
    [
      'Finance with a Head Recruiter role',
      () =>
        context('head', {
          roles: [role('FINANCE', null), role('HEAD_RECRUITER', 'v1')],
        }),
    ],
  ])(
    'gives %s names and texts but no id of a card or vacancy',
    async (_name, actor) => {
      const items = await everything(actor());
      expect(items.every((item) => item.link === undefined)).toBe(true);
      const sent = JSON.stringify(items);
      for (const application of Object.values(applications)) {
        expect(sent).not.toContain(application.applicationId);
        expect(sent).not.toContain(application.candidateId);
        expect(sent).not.toContain(application.vacancyId);
      }
      expect(items[0]!.candidate.fullName).toMatch(/^Кандидат /);
      expect(items[0]!.vacancyTitle).toContain(world.tag);
      expect(items[0]!.positionName).toContain(world.tag);
    },
  );

  it.each(['0000-01-01T00:00:00.000Z', '2026-02-30T00:00:00.000Z'])(
    'rejects the invalid cursor date %s before querying PostgreSQL',
    async (at) => {
      const cursor = `${at}_${parts.aEarned!.id}`;
      expect(decodeTimeUuidCursor(cursor)).toBeNull();
      expect(bonusPartListQuerySchema.safeParse({ cursor }).success).toBe(
        false,
      );
      await expect(
        listBonusPartsFor(context('admin'), { cursor }),
      ).rejects.toMatchObject({
        name: 'ZodError',
        issues: expect.arrayContaining([
          expect.objectContaining({
            path: ['cursor'],
            message: 'invalid_cursor',
          }),
        ]),
      });
    },
  );

  it('rejects a payout month in year zero and accepts the surrounding supported years', async () => {
    expect(
      bonusPartListQuerySchema.safeParse({ payoutMonth: '0000-01' }).success,
    ).toBe(false);
    for (const payoutMonth of ['0001-01', '9999-12'])
      expect(bonusPartListQuerySchema.safeParse({ payoutMonth }).success).toBe(
        true,
      );
    await expect(
      listBonusPartsFor(context('admin'), { payoutMonth: '0000-01' }),
    ).rejects.toMatchObject({ name: 'ZodError' });
  });

  it('links only what the viewer can open', async () => {
    const items = await everything(context('recA'));
    const byKey = Object.fromEntries(
      items.map((item) => [keyOf(item.id), item.link]),
    );
    expect(byKey.aEarned).toEqual({
      candidateId: applications.a!.candidateId,
      applicationId: applications.a!.applicationId,
      vacancyId: applications.a!.vacancyId,
    });
    expect(byKey.cCancelled).toBeUndefined();
    const moved = await everything(
      context('recA', { roles: [role('RECRUITER', 'v2')] }),
    );
    expect(
      moved.find((item) => keyOf(item.id) === 'aEarned')!.link,
    ).toBeUndefined();
  });

  it.each(['deleted', 'merged'] as const)(
    'preserves the financial rows of a %s candidate without a name or link',
    async (state) => {
      const candidateId = applications.a!.candidateId;
      await database.admin.begin(async (tx) => {
        await tx`set local session_replication_role = replica`;
        if (state === 'deleted')
          await tx`update app.candidate set deleted_at = now(), deleted_by = ${world.users.admin},
            delete_reason = 'fixture' where id = ${candidateId}`;
        else
          await tx`update app.candidate set merged_into_id = ${applications.b!.candidateId}
            where id = ${candidateId}`;
      });
      try {
        const answer = await listBonusPartsFor(context('admin'), {});
        const rows = answer.items.filter(
          (item) =>
            item.id === parts.aEarned!.id || item.id === parts.aPlanned!.id,
        );
        expect(rows).toHaveLength(2);
        expect(
          rows.every(
            (item) =>
              item.candidate.fullName === null && item.link === undefined,
          ),
        ).toBe(true);
        const csv = await exportBonusParts(context('finance'), {});
        expect(csv).toContain('(видалено)');
        expect(csv).not.toContain('Кандидат a');
        expect(answer.totals.EARNED).toEqual({
          count: 2,
          amountMinor: '60000',
        });
        await expect(
          getApplicationBonus(context('admin'), applications.a!.applicationId),
        ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
      } finally {
        await database.admin.begin(async (tx) => {
          await tx`set local session_replication_role = replica`;
          await tx`update app.candidate set deleted_at = null, deleted_by = null,
            delete_reason = null, merged_into_id = null where id = ${candidateId}`;
        });
      }
    },
  );

  it('keeps frozen recipient parts after an application moves to another vacancy', async () => {
    const targetId = await world.addVacancy({ title: `${world.tag} moved` }, [
      world.users.recA,
    ]);
    const at = applications.a!;
    const move = async (vacancyId: string) =>
      database.admin.begin(async (tx) => {
        await tx`set local session_replication_role = replica`;
        await tx`update app.application set vacancy_id = ${vacancyId} where id = ${at.applicationId}`;
      });
    await move(targetId);
    try {
      const answer = await listBonusPartsFor(context('recA'), {});
      const earned = answer.items.find(
        (item) => item.id === parts.aEarned!.id,
      )!;
      expect(earned.vacancyTitle).toBe(`${world.tag} moved`);
      expect(earned.recruiter.id).toBe(world.users.recA);
      expect(earned.link?.vacancyId).toBe(targetId);
      expect(answer.totals.PAID).toEqual({ count: 1, amountMinor: '30000' });
    } finally {
      await move(at.vacancyId);
    }
  });

  it('marks a deactivated recruiter and hides a purged candidate', async () => {
    await database.admin`update app.app_user set is_active = false,
      deactivated_at = now() where id = ${world.users.recC}`;
    await database.admin.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update app.candidate set full_name = null, search_name = '',
        search_contacts = '', purged_at = now(), purged_by = ${world.users.admin}
        where id = ${applications.c!.candidateId}`;
    });
    const row = (await everything(context('finance'))).find(
      (item) => keyOf(item.id) === 'cEarned',
    )!;
    expect(row.recruiter.isActive).toBe(false);
    expect(row.candidate).toEqual({
      number: expect.stringMatching(/^\d+$/),
      fullName: null,
    });
  });
});

describe('the bonus of one application [BONUS-02, BONUS-14, D28]', () => {
  const terms = { amountMinor: '100000', scheme: 'SPLIT_30_70' };
  const read = (ctx: RequestContext, key: string) =>
    getApplicationBonus(ctx, applications[key]!.applicationId);

  it.each<[string, () => RequestContext]>([
    ['the owner', () => context('recA')],
    ['the Head Recruiter', () => context('head')],
    ['an Admin', () => context('admin')],
  ])('shows %s the terms and the parts', async (_name, actor) => {
    const answer = await read(actor(), 'a');
    expect(answer.terms).toEqual(terms);
    expect(answer.parts.map((part) => keyOf(part.id))).toEqual([
      'aEarned',
      'aPlanned',
    ]);
  });

  it('shows an earlier recipient the own part without the terms', async () => {
    const answer = await read(context('recA'), 'b');
    expect(answer.terms).toBeNull();
    expect(answer.parts.map((part) => keyOf(part.id))).toEqual(['bPaid']);
  });

  it('preserves owner terms through an own bonus grant when a head grant belongs to another vertical', async () => {
    const answer = await read(
      context('recA', {
        roles: [role('HEAD_RECRUITER', 'v2'), role('RECRUITER', 'v1')],
      }),
      'a',
    );
    expect(answer.terms).toEqual(terms);
    expect(answer.parts.map((part) => keyOf(part.id))).toEqual([
      'aEarned',
      'aPlanned',
    ]);
  });

  it('gives the owner an empty answer without a bonus', async () => {
    expect(await read(context('recA'), 'bare')).toEqual({
      terms: null,
      parts: [],
    });
  });

  it('keeps an earlier recipient part but hides terms after losing the own bonus grant in that vertical', async () => {
    const actor = context('recA', {
      roles: [role('HR', 'v1'), role('RECRUITER', 'v2')],
    });
    const answer = await read(actor, 'a');
    expect(answer.terms).toBeNull();
    expect(answer.parts.map((part) => keyOf(part.id))).toEqual(['aEarned']);
    await expect(read(actor, 'bare')).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
  });

  it('does not use a Head Recruiter grant from another vertical to expose owner terms', async () => {
    const actor = context('recA', {
      roles: [role('HR', 'v1'), role('HEAD_RECRUITER', 'v2')],
    });
    await expect(read(actor, 'a')).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
  });

  it.each<[string, () => RequestContext, string]>([
    ['a Recruiter who cannot open it', () => context('recD'), 'a'],
    ['a sourcer without a part', () => context('recD'), 'sourced'],
    ['Finance', () => context('finance'), 'a'],
    [
      'Finance and Recruiter',
      () =>
        context('recA', {
          roles: [role('FINANCE', null), role('RECRUITER', 'v1')],
        }),
      'a',
    ],
    [
      'Finance and Head Recruiter',
      () =>
        context('head', {
          roles: [role('FINANCE', null), role('HEAD_RECRUITER', 'v1')],
        }),
      'a',
    ],
    ['a Team Lead', () => context('tlA'), 'a'],
    ['HR', () => context('hr'), 'a'],
    ['a Head Recruiter of another vertical', () => context('head'), 'c'],
    ['a Recruiter of another vertical', () => context('recC'), 'a'],
  ])('answers 404 to %s', async (_name, actor, key) => {
    await expect(read(actor(), key)).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
  });

  it('answers 404 for a malformed or unknown id', async () => {
    for (const id of ['x', randomUUID()])
      await expect(
        getApplicationBonus(context('admin'), id),
      ).rejects.toMatchObject({ status: 404 });
  });
});
