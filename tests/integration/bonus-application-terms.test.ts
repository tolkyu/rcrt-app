import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { createApplication } from '../../server/services/application-create';
import {
  finalizeDueHandover,
  systemContextOf,
} from '../../server/services/application-handover';
import { reactivateApplication } from '../../server/services/application-reactivate';
import { submitToPosition } from '../../server/services/application-submit-position';
import { declineByTeamLead } from '../../server/services/application-tl-decision';
import { fixedBonusFor } from '../../server/services/shared/fixed-bonus';
import {
  deleteVacancy,
  previewVacancyDelete,
} from '../../server/services/vacancy-delete';
import { createTemporaryDatabase } from './temporary-database';

const NOW = new Date('2026-11-16T08:00:00Z');
const LATER = new Date(NOW.getTime() + 60_000);
const REFUSED = { message: 'BONUS_TERMS_IMMUTABLE' };
const SPLIT = 'SPLIT_30_70';

let database: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let client: ReturnType<typeof postgres>;
let db: ReturnType<typeof drizzle<typeof schema>>;

beforeAll(async () => {
  database = await createTemporaryDatabase(async (admin) => {
    await admin`create schema auth`;
    await admin`create table auth.sessions (id uuid primary key, user_id uuid not null, not_after timestamptz, created_at timestamptz not null default now())`;
  });
  client = postgres(database.source.DATABASE_URL, { max: 4, prepare: false });
  db = drizzle(client, { schema });
}, 120_000);
afterAll(async () => {
  await client.end();
  await database.drop();
});

type Role = 'RECRUITER' | 'HEAD_RECRUITER' | 'TEAM_LEAD';

function contextFor(
  userId: string,
  verticalId: string,
  role: Role,
  at: Date = NOW,
): RequestContext {
  return {
    identity: {
      authUserId: randomUUID(),
      sessionId: randomUUID(),
      aal: 'aal1',
    },
    auth: buildAuthContext({
      userId: userId as UserId,
      roles: [{ role, verticalId }],
      aal: 'aal1',
      timezone: 'Europe/Kyiv',
    }),
    db,
    clock: { now: () => at },
    requestId: randomUUID(),
    ip: null,
    userAgent: null,
    mutationId: null,
  };
}

async function scene(amount: bigint | null = 100_000n) {
  const admin = drizzle(database.admin, { schema });
  const verticalId = randomUUID();
  const positionId = randomUUID();
  await admin
    .insert(schema.vertical)
    .values({ id: verticalId, name: `Бонус ${verticalId}` });
  const addUser = async (role: Role) => {
    const id = randomUUID();
    await admin.insert(schema.appUser).values({
      id,
      authUserId: randomUUID(),
      email: `${id}@fixture.test`,
      fullName: `Користувач ${role}`,
      activatedAt: NOW,
    });
    await admin
      .insert(schema.userRole)
      .values({ userId: id, role, verticalId });
    return id;
  };
  const recruiter = await addUser('RECRUITER');
  const head = await addUser('HEAD_RECRUITER');
  await admin.insert(schema.position).values({
    id: positionId,
    verticalId,
    name: `Медіабаєр ${positionId}`,
    nameKey: `mediabayer-${positionId}`,
    createdBy: head,
    bonusAmountMinor: amount,
    bonusScheme: amount === null ? null : SPLIT,
  });
  const vacancy = async (
    priority: number,
    extra: Partial<typeof schema.vacancy.$inferInsert> = {},
  ) => {
    const id = randomUUID();
    const lead = await addUser('TEAM_LEAD');
    await admin
      .insert(schema.teamLeadPriority)
      .values({ verticalId, userId: lead, priority });
    await admin.insert(schema.vacancy).values({
      id,
      title: 'Медіабаєр — Facebook',
      verticalId,
      positionId,
      teamLeadId: lead,
      createdBy: head,
      recruiterInitiated: true,
      status: 'OPEN',
      openedAt: NOW,
      ...extra,
    });
    return { id, lead };
  };
  const candidate = async () => {
    const id = randomUUID();
    await admin.insert(schema.candidate).values({
      id,
      fullName: 'Катерина Бойко',
      searchName: 'катерина бойко',
      verticalId,
      sourcerId: recruiter,
      ownerId: recruiter,
      sourcerSince: NOW,
      lastActivityAt: NOW,
      createdBy: recruiter,
    });
    return id;
  };
  const addExisting = (candidateId: string, vacancyId: string) =>
    createApplication(
      contextFor(recruiter, verticalId, 'RECRUITER'),
      { candidateId, vacancyId },
      randomUUID(),
    );
  const add = async (vacancyId: string) =>
    addExisting(await candidate(), vacancyId);
  const setAmount = (value: bigint | null) =>
    admin
      .update(schema.position)
      .set({ bonusAmountMinor: value })
      .where(eq(schema.position.id, positionId));
  return {
    verticalId,
    positionId,
    recruiter,
    head,
    vacancy,
    candidate,
    add,
    addExisting,
    setAmount,
  };
}
type Scene = Awaited<ReturnType<typeof scene>>;

async function terms(applicationId: string) {
  const [row] = await database.admin`
    select bonus_amount_minor::text as amount, bonus_scheme as scheme,
      bonus_fixed_at as "fixedAt"
    from app.application where id = ${applicationId}`;
  const at = row!.fixedAt as string | Date | null;
  return { ...row, fixedAt: at === null ? null : new Date(at) };
}
const unfixed = { amount: null, scheme: null, fixedAt: null };
const fixed = (amount: string | null, scheme = SPLIT, at = NOW) => ({
  amount,
  scheme: amount === null ? null : scheme,
  fixedAt: at,
});

async function signedInHead(world: Scene) {
  const authUserId = randomUUID();
  const sessionId = randomUUID();
  await database.admin`update app.app_user set auth_user_id = ${authUserId}
    where id = ${world.head}`;
  await database.admin`insert into auth.sessions (id, user_id)
    values (${sessionId}, ${authUserId})`;
  await database.admin`insert into app.user_session
    (session_id, user_id, method, started_at, last_seen_at)
    values (${sessionId}, ${world.head}, 'MAGIC_LINK', ${LATER.toISOString()},
      ${LATER.toISOString()})`;
  return (): RequestContext => ({
    ...contextFor(world.head, world.verticalId, 'HEAD_RECRUITER', LATER),
    identity: { authUserId, sessionId, aal: 'aal1' },
  });
}

async function moveByDelete(world: Scene, source: string, target: string) {
  const ctx = await signedInHead(world);
  const preview = await previewVacancyDelete(ctx(), source);
  await deleteVacancy(
    ctx(),
    source,
    {
      expectedVersion: preview.vacancyVersion,
      baseline: preview.baseline,
      applications: preview.applications.map((item) => ({
        applicationId: item.id,
        expectedVersion: item.version,
        decision: { action: 'MOVE', targetVacancyId: target },
      })),
      readOnlyApplications: [],
    },
    randomUUID(),
  );
}

const attack = (id: string, set: string) =>
  database.runtime.unsafe(
    `update app.application set ${set} where id = '${id}'`,
  );

describe('before the launch [BONUS-21, D304]', () => {
  it('creates and moves applications unfixed and refuses any term written by hand', async () => {
    const world = await scene();
    const source = await world.vacancy(0);
    const target = await world.vacancy(1);
    const created = await world.add(source.id);
    expect(await terms(created.id)).toEqual(unfixed);
    await moveByDelete(world, source.id, target.id);
    expect(await terms(created.id)).toEqual(unfixed);
    await expect(
      attack(
        created.id,
        `bonus_amount_minor = 100000, bonus_scheme = 'SPLIT_30_70', bonus_fixed_at = now()`,
      ),
    ).rejects.toMatchObject(REFUSED);
    await expect(
      attack(created.id, `bonus_fixed_at = now()`),
    ).rejects.toMatchObject(REFUSED);
  });
});

describe('the launch transaction [BONUS-21]', () => {
  it('lets only the transaction that launches fill existing rows with the effective terms', async () => {
    const world = await scene();
    const vacancy = await world.vacancy(0);
    const early = await world.add(vacancy.id);
    const late = await world.add(vacancy.id);
    const fill = (tx: postgres.TransactionSql, id: string, amount: number) =>
      tx`update app.application set bonus_amount_minor = ${amount},
        bonus_scheme = ${SPLIT}, bonus_fixed_at = ${NOW.toISOString()}
        where id = ${id}`;
    const launch = (tx: postgres.TransactionSql) =>
      tx`update app.app_setting set bonus_launched_at = ${NOW.toISOString()},
        bonus_launch_xid = 1 where id = 1`;
    await expect(
      database.runtime.begin(async (tx) => {
        await launch(tx);
        await fill(tx, early.id, 200_000);
      }),
    ).rejects.toMatchObject(REFUSED);
    await database.runtime.begin(async (tx) => {
      await launch(tx);
      await tx.savepoint((inner) => fill(inner, early.id, 100_000));
    });
    expect(await terms(early.id)).toEqual(fixed('100000'));
    expect(await terms(late.id)).toEqual(unfixed);

    await expect(
      database.runtime.begin(async (tx) => {
        await tx`update app.app_setting set updated_at = now() where id = 1`;
        await fill(tx, late.id, 100_000);
      }),
    ).rejects.toMatchObject(REFUSED);
    for (const set of [
      `bonus_launched_at = null`,
      `bonus_launched_at = now()`,
      `bonus_launch_xid = pg_current_xact_id()::text::bigint`,
    ])
      await expect(
        database.runtime.unsafe(`update app.app_setting set ${set}`),
      ).rejects.toMatchObject({ message: 'BONUS_LAUNCH_IMMUTABLE' });
  });
});

describe('after the launch [BONUS-02, BONUS-16, D304]', () => {
  it('keeps the amount of the day of adding', async () => {
    const world = await scene();
    const vacancy = await world.vacancy(0);
    const first = await world.add(vacancy.id);
    await world.setAmount(200_000n);
    const second = await world.add(vacancy.id);
    await world.setAmount(null);
    const third = await world.add(vacancy.id);
    expect(await terms(first.id)).toEqual(fixed('100000'));
    expect(await terms(second.id)).toEqual(fixed('200000'));
    expect(await terms(third.id)).toEqual(fixed(null));
    expect(Object.keys(first).filter((key) => /bonus/i.test(key))).toEqual([]);
  });

  it('takes the vacancy override and the override «без бонусу»', async () => {
    const world = await scene();
    const raised = await world.vacancy(0, {
      bonusOverride: true,
      bonusAmountMinor: 300_000n,
    });
    const removed = await world.vacancy(1, { bonusOverride: true });
    expect(await terms((await world.add(raised.id)).id)).toEqual(
      fixed('300000'),
    );
    expect(await terms((await world.add(removed.id)).id)).toEqual(fixed(null));
  });

  it('fixes terms on submit to a position and on routing to the next Team Lead', async () => {
    const world = await scene();
    const first = await world.vacancy(0);
    await world.vacancy(1, {
      bonusOverride: true,
      bonusAmountMinor: 300_000n,
    });
    const submitted = await submitToPosition(
      contextFor(world.recruiter, world.verticalId, 'RECRUITER'),
      {
        candidateId: await world.candidate(),
        positionId: world.positionId,
        expectedVacancyId: first.id,
      },
      randomUUID(),
    );
    expect(await terms(submitted.id)).toEqual(fixed('100000'));

    await database.admin`update app.application set stage = 'SUBMITTED_TO_TL',
      max_stage_reached = 3, tl_decision = 'PENDING', submitted_at = ${NOW.toISOString()},
      tl_remind_on = '2026-11-18', tl_escalate_on = '2026-11-20'
      where id = ${submitted.id}`;
    await recountStageCounts(drizzle(database.admin, { schema }));
    await declineByTeamLead(
      contextFor(first.lead, world.verticalId, 'TEAM_LEAD'),
      submitted.id,
      { expectedVersion: 1, reasonCode: 'TL_DECLINED_PROFILE' },
      randomUUID(),
    );
    const due = contextFor(
      world.recruiter,
      world.verticalId,
      'RECRUITER',
      LATER,
    );
    expect(
      await finalizeDueHandover(systemContextOf(due, db), submitted.id),
    ).toBe(true);
    const [successor] = await database.admin`select id from app.application
      where routed_from_application_id = ${submitted.id}`;
    expect(await terms(successor!.id as string)).toEqual(
      fixed('300000', SPLIT, LATER),
    );
    expect(await terms(submitted.id)).toEqual(fixed('100000'));
  });

  it('gives a reactivated candidate the amount of the new day', async () => {
    const world = await scene();
    const vacancy = await world.vacancy(0);
    const old = await world.add(vacancy.id);
    await database.admin`update app.application set stage = 'REJECTED',
      closed_reason_code = 'DUPLICATE', closed_at = ${NOW.toISOString()}
      where id = ${old.id}`;
    await world.setAmount(200_000n);
    const next = await reactivateApplication(
      contextFor(world.recruiter, world.verticalId, 'RECRUITER', LATER),
      old.id,
      { expectedVersion: 1, vacancyId: vacancy.id },
      randomUUID(),
    );
    expect(await terms(next.id)).toEqual(fixed('200000', SPLIT, LATER));
    expect(await terms(old.id)).toEqual(fixed('100000'));
  });

  it('takes the target terms on a move and drops them for a target without a bonus', async () => {
    const world = await scene();
    const source = await world.vacancy(0);
    const raised = await world.vacancy(1, {
      bonusOverride: true,
      bonusAmountMinor: 300_000n,
    });
    const removed = await world.vacancy(2, { bonusOverride: true });
    const rows = [await world.add(source.id), await world.add(source.id)];
    await moveByDelete(world, source.id, raised.id);
    for (const row of rows)
      expect(await terms(row.id)).toEqual(fixed('300000', SPLIT, LATER));
    await moveByDelete(world, raised.id, removed.id);
    for (const row of rows)
      expect(await terms(row.id)).toEqual(fixed(null, SPLIT, LATER));
  });

  it('keeps the terms on a move only for an application with an earned or paid part', async () => {
    const world = await scene();
    const source = await world.vacancy(0);
    const target = await world.vacancy(1, {
      bonusOverride: true,
      bonusAmountMinor: 300_000n,
    });
    const settled = await world.add(source.id);
    const open = await world.add(source.id);
    await expect(
      attack(settled.id, `vacancy_id = '${target.id}'`),
    ).rejects.toMatchObject(REFUSED);
    await database.admin.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`insert into app.bonus_part (application_id, vertical_id,
        kind, amount_minor, state, expected_on, earned_on, recipient_id)
        values (${settled.id}, ${world.verticalId}, 'DAY_30', 30000, 'EARNED',
        '2026-12-02', '2026-12-02', ${world.recruiter})`;
    });
    await moveByDelete(world, source.id, target.id);
    expect(await terms(settled.id)).toEqual(fixed('100000'));
    expect(await terms(open.id)).toEqual(fixed('300000', SPLIT, LATER));
  });

  it.each([
    ['another amount', 300_000n],
    ['no bonus', null],
  ])(
    'drops the expected parts on a move to a vacancy with %s',
    async (_label, amount) => {
      const world = await scene();
      const source = await world.vacancy(0);
      const target = await world.vacancy(1, {
        bonusOverride: true,
        bonusAmountMinor: amount,
      });
      const moved = await world.add(source.id);
      await database.admin`insert into app.bonus_part (application_id, vertical_id,
      kind, amount_minor, state, expected_on)
      values (${moved.id}, ${world.verticalId}, 'DAY_30', 30000, 'PLANNED',
      '2026-12-02')`;
      await moveByDelete(world, source.id, target.id);
      expect(
        await database.admin`select id from app.bonus_part
        where application_id = ${moved.id}`,
      ).toHaveLength(0);
    },
  );

  it('refuses hand edits of fixed terms but not stage changes or deletion', async () => {
    const world = await scene();
    const vacancy = await world.vacancy(0);
    const other = await world.vacancy(1, {
      bonusOverride: true,
      bonusAmountMinor: 300_000n,
    });
    const { id } = await world.add(vacancy.id);
    await world.setAmount(200_000n);
    for (const set of [
      `bonus_amount_minor = 200000`,
      `bonus_scheme = 'FULL'`,
      `bonus_amount_minor = null, bonus_scheme = null`,
      `bonus_amount_minor = null, bonus_scheme = null, bonus_fixed_at = null`,
      `bonus_fixed_at = now()`,
      `vacancy_id = '${other.id}', bonus_amount_minor = 999900`,
      `vacancy_id = '${other.id}', bonus_amount_minor = null, bonus_scheme = null, bonus_fixed_at = null`,
    ])
      await expect(attack(id, set)).rejects.toMatchObject(REFUSED);
    await attack(id, `stage = 'IN_WORK', max_stage_reached = 2`);
    await database.admin`update app.application set deleted_at = now(),
      deleted_by = ${world.head}, delete_reason = 'Тест' where id = ${id}`;
    expect(await terms(id)).toEqual(fixed('100000'));
  });

  it('refuses an insert whose terms are not those of the vacancy', async () => {
    const world = await scene();
    const vacancy = await world.vacancy(0);
    const insert = async (
      amount: number | null,
      scheme: string | null,
      at: string | null,
    ) => database.runtime`insert into app.application (candidate_id, vacancy_id,
      vertical_id, position_id, owner_id, sourcer_id, source_type,
      stage_entered_at, last_activity_at, bonus_amount_minor, bonus_scheme, bonus_fixed_at)
      values (${await world.candidate()}, ${vacancy.id}, ${world.verticalId},
      ${world.positionId}, ${world.recruiter}, ${world.recruiter}, 'DIRECT',
      now(), now(), ${amount}, ${scheme}, ${at})`;
    const at = NOW.toISOString();
    await expect(insert(null, null, null)).rejects.toMatchObject(REFUSED);
    await expect(insert(null, null, at)).rejects.toMatchObject(REFUSED);
    await expect(insert(200_000, SPLIT, at)).rejects.toMatchObject(REFUSED);
    await expect(insert(100_000, 'FULL', at)).rejects.toMatchObject(REFUSED);
    await insert(100_000, SPLIT, at);
  });

  it('waits for a running amount change and uses the committed value', async () => {
    const world = await scene();
    const vacancy = await world.vacancy(0);
    const candidateId = await world.candidate();
    let pending: ReturnType<Scene['add']> | undefined;
    await database.admin.begin(async (tx) => {
      await tx`select 1 from app.position where id = ${world.positionId} for update`;
      await tx`update app.position set bonus_amount_minor = 200000
        where id = ${world.positionId}`;
      pending = world.addExisting(candidateId, vacancy.id);
      await waitForLock();
    });
    expect(await terms((await pending!).id)).toEqual(fixed('200000'));
  });

  it('holds an amount change back until the adding transaction ends', async () => {
    const world = await scene();
    const vacancy = await world.vacancy(0);
    await db.transaction(async (tx) => {
      await fixedBonusFor(tx, vacancy.id, NOW);
      await expect(
        database.admin.begin(async (other) => {
          await other`set local lock_timeout = '200ms'`;
          await other`select 1 from app.position
            where id = ${world.positionId} for update`;
        }),
      ).rejects.toMatchObject({ code: '55P03' });
    });
  });
});

async function waitForLock() {
  const probe = postgres(database.source.DATABASE_MIGRATION_URL, { max: 1 });
  try {
    await expect
      .poll(async () => {
        const [row] = await probe`select count(*)::int as waiting
          from pg_stat_activity
          where datname = current_database() and wait_event_type = 'Lock'`;
        return row!.waiting as number;
      })
      .toBeGreaterThan(0);
  } finally {
    await probe.end();
  }
}
