import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import postgres from 'postgres';
import { afterAll, describe, expect, it } from 'vitest';
import * as schema from '../../server/db/schema';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { reactivateApplication } from '../../server/services/application-reactivate';
import {
  admin,
  adminDb,
  applicationsOf,
  closeCommitted,
  now,
  urls,
} from '../support/committed-world';
import {
  ownerContext,
  reconciled,
  routingWorld,
} from '../support/routing-world';

const probe = postgres(urls.migration, { max: 4, prepare: false });
afterAll(async () => {
  await Promise.all([closeCommitted(), probe.end()]);
});

async function closedWorld() {
  const world = await routingWorld();
  const source = await world.teamLeadVacancy(0);
  const target = await world.teamLeadVacancy(1);
  const candidateId = await world.addCandidate();
  const old = await world.addApplication(candidateId, source.vacancyId);
  await adminDb
    .update(schema.application)
    .set({ stage: 'WITHDRAWN', closedAt: now, teamLeadId: source.teamLeadId })
    .where(eq(schema.application.id, old.id));
  await recountStageCounts(adminDb);
  await adminDb.insert(schema.vacancyRecruiter).values({
    vacancyId: target.vacancyId,
    userId: world.recruiterId,
    assignedBy: world.headId,
  });
  return { world, source, target, candidateId, old };
}

const run = (w: Awaited<ReturnType<typeof closedWorld>>) =>
  reactivateApplication(
    ownerContext(w.world),
    w.old.id,
    { expectedVersion: 1, vacancyId: w.target.vacancyId },
    randomUUID(),
  );

type Table = 'app_user' | 'candidate' | 'vacancy' | 'application';

const isLocked = (table: Table, id: string) =>
  probe
    .begin(
      (tx) =>
        tx`select 1 from ${tx(`app.${table}`)} where id = ${id} for update nowait`,
    )
    .then(
      () => false,
      (error: { code?: string }) => {
        if (error.code === '55P03') return true;
        throw error;
      },
    );

async function waitingBehind(pid: number) {
  const deadline = Date.now() + 10_000;
  for (;;) {
    const waiting = await probe`select 1 from pg_stat_activity
      where ${pid} = any(pg_blocking_pids(pid))`;
    if (waiting.length > 0) return;
    if (Date.now() > deadline)
      throw new Error('Nothing queued behind the lock');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

describe('two returns at once [ROUTE-11]', () => {
  it('creates one application and moves the counter once', async () => {
    const w = await closedWorld();
    const results = await Promise.allSettled([run(w), run(w)]);
    expect(results.map((result) => result.status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect(
      results.find((result) => result.status === 'rejected'),
    ).toMatchObject({ reason: { code: 'ACTIVE_APPLICATION_IN_GROUP' } });
    expect(await applicationsOf(w.candidateId)).toHaveLength(2);
    await reconciled(w.source.vacancyId, w.target.vacancyId);
  });
});

describe('return lock order [ADR-026 §5]', () => {
  it.each([
    ['app_user', { user: true, candidate: false, vacancy: false, app: false }],
    ['candidate', { user: true, candidate: true, vacancy: false, app: false }],
    ['vacancy', { user: true, candidate: true, vacancy: true, app: false }],
    ['application', { user: true, candidate: true, vacancy: true, app: true }],
  ] as const)(
    'holds only the earlier locks while it waits on the %s row',
    async (held, expected) => {
      const w = await closedWorld();
      const heldId = {
        app_user: w.target.teamLeadId,
        candidate: w.candidateId,
        vacancy: w.target.vacancyId,
        application: w.old.id,
      }[held];
      let release: () => void = () => undefined;
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      let ready: (pid: number) => void = () => undefined;
      const holding = new Promise<number>((resolve) => {
        ready = resolve;
      });
      const session = admin.begin(async (tx) => {
        await tx`select 1 from ${tx(`app.${held}`)} where id = ${heldId} for update`;
        const [row] = await tx`select pg_backend_pid() as pid`;
        ready(row!.pid as number);
        await released;
      });
      let writing: Promise<PromiseSettledResult<unknown>[]> | undefined;
      try {
        const pid = await holding;
        writing = Promise.allSettled([run(w)]);
        await waitingBehind(pid);
        if (held !== 'app_user')
          expect(await isLocked('app_user', w.world.recruiterId)).toBe(
            expected.user,
          );
        if (held !== 'candidate')
          expect(await isLocked('candidate', w.candidateId)).toBe(
            expected.candidate,
          );
        if (held !== 'vacancy')
          for (const id of [w.source.vacancyId, w.target.vacancyId])
            expect(await isLocked('vacancy', id)).toBe(expected.vacancy);
        if (held !== 'application')
          expect(await isLocked('application', w.old.id)).toBe(expected.app);
      } finally {
        release();
      }
      await session;
      expect((await writing!)[0]).toMatchObject({ status: 'fulfilled' });
    },
  );
});
