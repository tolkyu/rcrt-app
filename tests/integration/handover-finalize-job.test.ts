import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../../server/db/schema';
import {
  HANDOVER_FINALIZE_JOB,
  runHandoverFinalize,
} from '../../server/jobs/handover-finalize';
import { CRON_SLOT_MS, cronSlotKey } from '../../server/jobs/run-job';
import { dueHandoversQuery } from '../../server/repositories/application-handover';
import { createTemporaryDatabase } from './temporary-database';

const NOW = new Date('2026-11-16T09:32:10Z');
const SLOT_A = new Date('2026-11-16T09:30:00Z');
const iso = (value: Date) => value.toISOString();
const slot = (index: number) =>
  new Date(SLOT_A.getTime() + index * CRON_SLOT_MS + 90_000);
const clockAt = (value: Date) => ({ now: () => new Date(value) });

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let runtime: ReturnType<typeof drizzle<typeof schema>>;
let admin: ReturnType<typeof drizzle<typeof schema>>;

interface World {
  verticalId: string;
  positionId: string;
  vacancyId: string;
  candidateId: string;
  userId: string;
}
let world: World;

beforeAll(async () => {
  db = await createTemporaryDatabase();
  runtime = drizzle(db.runtime, { schema });
  admin = drizzle(db.admin, { schema });
  const verticalId = randomUUID();
  const userId = randomUUID();
  const positionId = randomUUID();
  const vacancyId = randomUUID();
  const candidateId = randomUUID();
  await admin
    .insert(schema.vertical)
    .values({ id: verticalId, name: `Джоб ${verticalId}` });
  await admin.insert(schema.appUser).values({
    id: userId,
    authUserId: randomUUID(),
    email: `${userId}@fixture.test`,
    fullName: 'Джоб користувач',
    activatedAt: NOW,
  });
  await admin.insert(schema.position).values({
    id: positionId,
    verticalId,
    name: `Медіабаєр ${positionId}`,
    nameKey: `mediabayer-${positionId}`,
    createdBy: userId,
  });
  await admin.insert(schema.vacancy).values({
    id: vacancyId,
    title: 'Медіабаєр — Facebook',
    verticalId,
    positionId,
    createdBy: userId,
    teamLeadId: userId,
    status: 'OPEN',
    openedAt: NOW,
  });
  await admin.insert(schema.candidate).values({
    id: candidateId,
    fullName: 'Катерина Бойко',
    searchName: 'катерина бойко',
    verticalId,
    sourcerId: userId,
    ownerId: userId,
    sourcerSince: NOW,
    lastActivityAt: NOW,
    createdBy: userId,
  });
  world = { verticalId, positionId, vacancyId, candidateId, userId };
});
afterAll(async () => {
  await db.drop();
});

async function declinedRows(
  count: number,
  dueAt: Date | null,
  extra: Partial<typeof schema.application.$inferInsert> = {},
) {
  const ids: string[] = [];
  for (let index = 0; index < count; index++) {
    const id = randomUUID();
    ids.push(id);
    await admin.insert(schema.application).values({
      id,
      candidateId: world.candidateId,
      vacancyId: world.vacancyId,
      verticalId: world.verticalId,
      positionId: world.positionId,
      ownerId: world.userId,
      sourcerId: world.userId,
      sourceType: 'DIRECT',
      teamLeadId: world.userId,
      stage: 'REJECTED',
      maxStageReached: 3,
      tlDecision: 'PENDING',
      closedAt: NOW,
      closedBy: world.userId,
      closedReasonCode: 'TL_DECLINED_PROFILE',
      closedFromStage: 'SUBMITTED_TO_TL',
      tlRejectedAt: NOW,
      handoverDueAt: dueAt,
      stageEnteredAt: NOW,
      lastActivityAt: NOW,
      ...extra,
    });
  }
  return ids;
}

const handedOverEvents = async (ids: readonly string[]) =>
  (
    await db.admin`select application_id, actor_id, actor_kind from app.entity_event
      where type = 'application.handed_over' and application_id = any(${ids}::uuid[])`
  ).map((row) => ({
    applicationId: row.application_id as string,
    actorId: row.actor_id as string | null,
    actorKind: row.actor_kind as string,
  }));

const handedOverAt = async (ids: readonly string[]) =>
  Object.fromEntries(
    (
      await db.admin`select id, handover_at from app.application where id = any(${ids}::uuid[])`
    ).map((row) => [
      row.id as string,
      row.handover_at ? new Date(row.handover_at as string) : null,
    ]),
  );

const jobRun = async (key: string) =>
  (
    await db.admin`select status, attempt, stats, error_code from app.job_run
      where job_name = ${HANDOVER_FINALIZE_JOB} and run_key = ${key}`
  )[0];

describe('cronSlotKey', () => {
  it.each([
    ['2026-11-16T09:30:00.000Z', '2026-11-16T09:30:00.000Z'],
    ['2026-11-16T09:34:59.999Z', '2026-11-16T09:30:00.000Z'],
    ['2026-11-16T09:35:00.000Z', '2026-11-16T09:35:00.000Z'],
    ['2026-11-16T23:59:59.999Z', '2026-11-16T23:55:00.000Z'],
  ])('maps %s to the slot %s', (now, key) => {
    expect(cronSlotKey(new Date(now))).toBe(key);
  });
});

describe('cron job handover-finalize [PIPE-07, ADR-004, ADR-024 §6]', () => {
  it('finalizes only due rejected rows, leaves the rest, and a re-run in the same or the next slot writes nothing more', async () => {
    const due = await declinedRows(4, new Date(NOW.getTime() - 6000));
    const exactlyDue = await declinedRows(1, NOW);
    const future = await declinedRows(2, new Date(NOW.getTime() + 1));
    const deleted = await declinedRows(1, new Date(NOW.getTime() - 6000), {
      deletedAt: NOW,
      deletedBy: world.userId,
      deleteReason: 'тест',
    });
    const undone = await declinedRows(1, null);
    const finalized = [...due, ...exactlyDue];

    const first = await runHandoverFinalize(runtime, clockAt(NOW));
    expect(first).toMatchObject({
      status: 'SUCCEEDED',
      stats: { finalized: finalized.length, failed: 0 },
    });
    const stamps = await handedOverAt([
      ...finalized,
      ...future,
      ...deleted,
      ...undone,
    ]);
    for (const id of finalized) expect(stamps[id]).toEqual(NOW);
    for (const id of [...future, ...deleted, ...undone])
      expect(stamps[id]).toBeNull();
    const events = await handedOverEvents(finalized);
    expect(events).toHaveLength(finalized.length);
    expect(
      events.every(
        (event) => event.actorKind === 'SYSTEM' && event.actorId === null,
      ),
    ).toBe(true);
    expect(
      await handedOverEvents([...future, ...deleted, ...undone]),
    ).toHaveLength(0);
    expect(await jobRun(cronSlotKey(NOW))).toMatchObject({
      status: 'SUCCEEDED',
      attempt: 1,
      stats: { finalized: finalized.length, skipped: 0, failed: 0 },
    });

    expect(await runHandoverFinalize(runtime, clockAt(NOW))).toEqual({
      status: 'SKIPPED',
    });
    const next = await runHandoverFinalize(runtime, clockAt(slot(1)));
    expect(next).toMatchObject({
      status: 'SUCCEEDED',
      stats: { finalized: 2 },
    });
    expect(await handedOverEvents(finalized)).toHaveLength(finalized.length);
    expect(await handedOverEvents(future)).toHaveLength(2);
    expect(await handedOverEvents(deleted)).toHaveLength(0);
  });

  it('walks every batch with a keyset cursor', async () => {
    const ids = await declinedRows(7, new Date(slot(10).getTime() - 1000));
    const result = await runHandoverFinalize(runtime, clockAt(slot(10)), 3);
    expect(result).toMatchObject({
      status: 'SUCCEEDED',
      stats: { finalized: 7, failed: 0 },
    });
    expect(await handedOverEvents(ids)).toHaveLength(7);
  });

  it('turns two runs in the same slot into one run and one event per application', async () => {
    const ids = await declinedRows(6, new Date(slot(20).getTime() - 1000));
    const results = await Promise.all([
      runHandoverFinalize(runtime, clockAt(slot(20))),
      runHandoverFinalize(runtime, clockAt(slot(20))),
    ]);
    expect(results.map(({ status }) => status).sort()).toEqual([
      'SKIPPED',
      'SUCCEEDED',
    ]);
    expect(await handedOverEvents(ids)).toHaveLength(6);
  });

  it('writes one event per application when two runs in different slots overlap', async () => {
    const ids = await declinedRows(25, new Date(slot(30).getTime() - 1000));
    const results = await Promise.all([
      runHandoverFinalize(runtime, clockAt(slot(30)), 5),
      runHandoverFinalize(runtime, clockAt(slot(31)), 5),
    ]);
    expect(results.every(({ status }) => status === 'SUCCEEDED')).toBe(true);
    const total = results.reduce(
      (sum, result) =>
        sum + (result.status === 'SKIPPED' ? 0 : (result.stats.finalized ?? 0)),
      0,
    );
    expect(total).toBe(25);
    const events = await handedOverEvents(ids);
    expect(events).toHaveLength(25);
    expect(new Set(events.map((event) => event.applicationId)).size).toBe(25);
  });

  it('skips a row that a transition holds locked instead of waiting, and finalizes it in the next slot', async () => {
    const [held, ...free] = await declinedRows(
      3,
      new Date(slot(40).getTime() - 1000),
    );
    let release: () => void = () => undefined;
    const holding = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked: () => void = () => undefined;
    const ready = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const session = db.admin.begin(async (tx) => {
      await tx`select id from app.application where id = ${held!} for update`;
      locked();
      await holding;
    });
    await ready;
    const startedAt = Date.now();
    const result = await runHandoverFinalize(runtime, clockAt(slot(40)));
    expect(Date.now() - startedAt).toBeLessThan(5000);
    release();
    await session;
    expect(result).toMatchObject({
      status: 'SUCCEEDED',
      stats: { finalized: 2, skipped: 1 },
    });
    expect(await handedOverEvents(free)).toHaveLength(2);
    expect(await handedOverEvents([held!])).toHaveLength(0);
    await runHandoverFinalize(runtime, clockAt(slot(41)));
    expect(await handedOverEvents([held!])).toHaveLength(1);
  });

  it('reports a failed row without stopping the batch and retries the slot', async () => {
    const [bad, good] = await declinedRows(
      2,
      new Date(slot(50).getTime() - 1000),
    );
    await db.admin`create or replace function app.fail_handover_probe() returns trigger language plpgsql as $$ begin raise exception 'probe'; end $$`;
    await db.admin.unsafe(
      `create trigger fail_handover_probe before update on app.application for each row when (new.id = '${bad!}'::uuid and new.handover_at is not null) execute function app.fail_handover_probe()`,
    );
    try {
      const first = await runHandoverFinalize(runtime, clockAt(slot(50)));
      expect(first).toMatchObject({
        status: 'FAILED',
        stats: { finalized: 1, failed: 1 },
      });
      expect(await jobRun(cronSlotKey(slot(50)))).toMatchObject({
        status: 'FAILED',
        error_code: 'ROW_FAILURES',
      });
      expect(await handedOverEvents([good!])).toHaveLength(1);
      expect(await handedOverEvents([bad!])).toHaveLength(0);
    } finally {
      await db.admin`drop trigger fail_handover_probe on app.application`;
    }
    const retry = await runHandoverFinalize(runtime, clockAt(slot(50)));
    expect(retry).toMatchObject({
      status: 'SUCCEEDED',
      stats: { finalized: 1 },
    });
    expect(await jobRun(cronSlotKey(slot(50)))).toMatchObject({
      attempt: 2,
    });
    expect(await handedOverEvents([bad!])).toHaveLength(1);
  });
});

describe('cron batch plan [PERF, ADR-024 §13]', () => {
  it('reads the due rows through application_handover_due_idx without a sequential scan', async () => {
    const due = new Date(slot(60).getTime() - 1000);
    await db.admin`insert into app.application (candidate_id, vacancy_id, vertical_id, position_id, owner_id,
        sourcer_id, source_type, team_lead_id, stage, max_stage_reached, tl_decision, closed_at, closed_by,
        closed_reason_code, closed_from_stage, tl_rejected_at, handover_due_at, handover_at, stage_entered_at, last_activity_at)
      select ${world.candidateId}::uuid, ${world.vacancyId}::uuid, ${world.verticalId}::uuid, ${world.positionId}::uuid,
        ${world.userId}::uuid, ${world.userId}::uuid, 'DIRECT', ${world.userId}::uuid, 'REJECTED', 3, 'PENDING',
        ${iso(NOW)}::timestamptz, ${world.userId}::uuid, 'TL_DECLINED_PROFILE', 'SUBMITTED_TO_TL', ${iso(NOW)}::timestamptz,
        ${iso(due)}::timestamptz - n * interval '1 second', case when n <= 40 then null else ${iso(NOW)}::timestamptz end,
        ${iso(NOW)}::timestamptz, ${iso(NOW)}::timestamptz
      from generate_series(1, 30000) n`;
    await db.admin`analyze app.application`;
    const query = dueHandoversQuery(admin, slot(60), null, 500).toSQL();
    const [planRow] = await db.admin.unsafe(
      `explain (analyze, buffers, format json) ${query.sql}`,
      query.params as never[],
    );
    const plan = (planRow?.['QUERY PLAN'] ?? []) as unknown[];
    const text = JSON.stringify(plan);
    expect(text).toContain('application_handover_due_idx');
    expect(text).not.toContain('"Seq Scan"');
    const root = plan[0] as {
      'Execution Time': number;
      Plan: {
        'Actual Rows': number;
        'Shared Hit Blocks': number;
        'Shared Read Blocks': number;
      };
    };
    expect(root.Plan['Actual Rows']).toBe(40);
    expect(
      root.Plan['Shared Hit Blocks'] + root.Plan['Shared Read Blocks'],
    ).toBeLessThan(200);
    expect(root['Execution Time']).toBeLessThan(50);
  });
});
