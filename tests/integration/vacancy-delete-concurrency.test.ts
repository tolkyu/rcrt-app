import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import * as schema from '../../server/db/schema';
import { rejectApplication } from '../../server/services/application-close';
import { createApplication } from '../../server/services/application-create';
import { deleteVacancy } from '../../server/services/vacancy-delete';
import {
  admin,
  adminDb,
  closeCommitted,
  commitMergeMove,
  committedWorld,
  contextFor,
  runtime,
  runtimeDb,
} from '../support/committed-world';
import { createLockRace } from '../support/lock-race';

afterAll(closeCommitted);

const raceWithLock = createLockRace(admin, runtime);

type World = Awaited<ReturnType<typeof committedWorld>>;

const head = (world: World) =>
  contextFor(world.headId, world.verticalId, runtimeDb, 'HEAD_RECRUITER');
const owner = (world: World) => contextFor(world.recruiterId, world.verticalId);

const pool = (app: { id: string; version: number }) => ({
  applicationId: app.id,
  expectedVersion: app.version,
  decision: { action: 'POOL' as const },
});

const body = (applications: ReturnType<typeof pool>[]) => ({
  expectedVersion: 1,
  applications,
  readOnlyApplications: [],
});

const countersOf = async (vacancyId: string) =>
  Object.fromEntries(
    (
      await adminDb
        .select()
        .from(schema.vacancyStageCount)
        .where(eq(schema.vacancyStageCount.vacancyId, vacancyId))
    ).map((row) => [row.stage, row.count]),
  );

const rowsOf = (vacancyId: string) =>
  adminDb
    .select()
    .from(schema.application)
    .where(eq(schema.application.vacancyId, vacancyId));

const vacancyOf = async (vacancyId: string) =>
  (
    await adminDb
      .select()
      .from(schema.vacancy)
      .where(eq(schema.vacancy.id, vacancyId))
  )[0]!;

const expectCountersEqualRows = async (vacancyId: string) => {
  const expected: Record<string, number> = {};
  for (const row of await rowsOf(vacancyId))
    expected[row.stage] = (expected[row.stage] ?? 0) + 1;
  const actual = Object.fromEntries(
    Object.entries(await countersOf(vacancyId)).filter(
      ([, count]) => count > 0,
    ),
  );
  expect(actual).toEqual(expected);
};

const reasonOf = (result: PromiseSettledResult<unknown>) =>
  result.status === 'rejected' ? result.reason : null;

describe('deleting a vacancy on separate connections [STORY-ARCH-03-1, ADR-021 C4 SEC N-3, D152]', () => {
  it('lets one of two simultaneous deletes win and answers the other 404 or 409, with one closing per application', async () => {
    const world = await committedWorld();
    for (let round = 0; round < 4; round++) {
      const vacancyId = await world.addVacancy();
      const apps = [
        await world.addApplication(await world.addCandidate(), vacancyId),
        await world.addApplication(await world.addCandidate(), vacancyId),
      ];
      const attempt = () =>
        deleteVacancy(
          head(world),
          vacancyId,
          body(apps.map(pool)),
          randomUUID(),
        );
      const results = await Promise.allSettled([attempt(), attempt()]);
      expect(
        results.filter(({ status }) => status === 'fulfilled'),
      ).toHaveLength(1);
      expect([404, 409]).toContain(
        results.map(reasonOf).find((reason) => reason !== null).status,
      );
      expect((await vacancyOf(vacancyId)).deletedAt).not.toBeNull();
      expect((await rowsOf(vacancyId)).map(({ version }) => version)).toEqual([
        2, 2,
      ]);
      expect(await countersOf(vacancyId)).toEqual({ NEW: 0, REJECTED: 2 });
      const events = await adminDb
        .select({ type: schema.entityEvent.type })
        .from(schema.entityEvent)
        .where(eq(schema.entityEvent.vacancyId, vacancyId));
      expect(events).toHaveLength(3);
    }
  });

  it('serialises a delete with an add to the same vacancy: no deadlock, never a live NEW application on a deleted vacancy, counters equal the rows', async () => {
    const world = await committedWorld();
    for (let round = 0; round < 12; round++) {
      const vacancyId = await world.addVacancy();
      const first = await world.addApplication(
        await world.addCandidate(),
        vacancyId,
      );
      const candidateId = await world.addCandidate();
      const remove = () =>
        deleteVacancy(
          head(world),
          vacancyId,
          body([pool(first)]),
          randomUUID(),
        );
      const add = () =>
        createApplication(
          owner(world),
          { candidateId, vacancyId },
          randomUUID(),
        );
      const results = await Promise.allSettled(
        round % 2 === 0 ? [remove(), add()] : [add(), remove()],
      );
      const removed = results[round % 2 === 0 ? 0 : 1]!;
      const added = results[round % 2 === 0 ? 1 : 0]!;
      for (const result of [removed, added])
        expect(JSON.stringify(reasonOf(result)?.code ?? '')).not.toContain(
          '40P01',
        );
      const deleted = (await vacancyOf(vacancyId)).deletedAt !== null;
      expect(removed.status === 'fulfilled').toBe(deleted);
      if (deleted) {
        expect(added.status).toBe('rejected');
        expect(reasonOf(added)).toMatchObject({ status: 404 });
        expect(
          (await rowsOf(vacancyId)).filter(({ stage }) => stage === 'NEW'),
        ).toHaveLength(0);
      } else {
        expect(reasonOf(removed)).toMatchObject({
          status: 409,
          code: 'STALE_STATE',
        });
        expect(added.status).toBe('fulfilled');
      }
      await expectCountersEqualRows(vacancyId);
    }
  });

  it('serialises a delete with a close of one of its applications: one closing each, no lost counter step', async () => {
    const world = await committedWorld();
    for (let round = 0; round < 10; round++) {
      const vacancyId = await world.addVacancy();
      const apps = [
        await world.addApplication(await world.addCandidate(), vacancyId),
        await world.addApplication(await world.addCandidate(), vacancyId),
      ];
      const remove = () =>
        deleteVacancy(
          head(world),
          vacancyId,
          body(apps.map(pool)),
          randomUUID(),
        );
      const close = () =>
        rejectApplication(
          owner(world),
          apps[0]!.id,
          { expectedVersion: 1, reasonCode: 'DUPLICATE' },
          randomUUID(),
        );
      const results = await Promise.allSettled(
        round % 2 === 0 ? [remove(), close()] : [close(), remove()],
      );
      const removed = results[round % 2 === 0 ? 0 : 1]!;
      const closed = results[round % 2 === 0 ? 1 : 0]!;
      for (const result of [removed, closed])
        if (result.status === 'rejected')
          expect([404, 409]).toContain(
            (result.reason as { status: number }).status,
          );
      const rows = await rowsOf(vacancyId);
      expect(
        rows.every(
          ({ stage }) => stage === 'REJECTED' || removed.status === 'rejected',
        ),
      ).toBe(true);
      expect(removed.status === 'fulfilled').toBe(
        (await vacancyOf(vacancyId)).deletedAt !== null,
      );
      const events = await adminDb
        .select({ applicationId: schema.entityEvent.applicationId })
        .from(schema.entityEvent)
        .where(
          inArray(
            schema.entityEvent.applicationId,
            apps.map(({ id }) => id),
          ),
        );
      expect(events).toHaveLength(
        removed.status === 'fulfilled'
          ? 2
          : closed.status === 'fulfilled'
            ? 1
            : 0,
      );
      await expectCountersEqualRows(vacancyId);
    }
  });

  it('takes the candidate locks before the vacancy lock, so a holder of a candidate that then shares the vacancy does not deadlock [SEC N-3]', async () => {
    const world = await committedWorld();
    const vacancyId = await world.addVacancy();
    const candidateId = await world.addCandidate();
    const app = await world.addApplication(candidateId, vacancyId);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let removing: Promise<unknown> = Promise.resolve();
    const holder = admin.begin(async (tx) => {
      await tx`select id from app.candidate where id = ${candidateId} for no key update`;
      removing = deleteVacancy(
        head(world),
        vacancyId,
        body([pool(app)]),
        randomUUID(),
      ).then(
        () => 'deleted',
        (error: unknown) => error,
      );
      await new Promise((resolve) => setTimeout(resolve, 400));
      await tx`select id from app.vacancy where id = ${vacancyId} for share`;
      await gate;
    });
    const settled = holder.then(
      () => 'held',
      (error: unknown) => error,
    );
    await new Promise((resolve) => setTimeout(resolve, 600));
    release();
    expect(await settled).toBe('held');
    expect(await removing).toBe('deleted');
    expect((await vacancyOf(vacancyId)).deletedAt).not.toBeNull();
  });

  it.each([
    { versionStep: 1, outcome: 'STALE_STATE', deleted: false },
    { versionStep: 0, outcome: 'deleted', deleted: true },
  ] as const)(
    'retries and locks the winner when a merge commits between reading the candidates and locking them: $outcome [CAND-02-3]',
    async ({ versionStep, outcome, deleted }) => {
      const world = await committedWorld();
      const vacancyId = await world.addVacancy();
      const loserId = await world.addCandidate();
      const winnerId = await world.addCandidate();
      const app = await world.addApplication(loserId, vacancyId);
      const removing = raceWithLock(
        (tx) =>
          tx`select id from app.candidate where id = ${loserId} for no key update`,
        (tx) =>
          commitMergeMove(tx, {
            applicationId: app.id,
            loserId,
            winnerId,
            versionStep,
          }),
        () =>
          deleteVacancy(
            head(world),
            vacancyId,
            body([pool(app)]),
            randomUUID(),
          ).then(
            () => 'deleted',
            (error: unknown) => (error as { code: string }).code,
          ),
        'for no key update',
      );
      expect(await removing).toBe(outcome);
      expect((await vacancyOf(vacancyId)).deletedAt !== null).toBe(deleted);
      expect((await rowsOf(vacancyId))[0]).toMatchObject({
        candidateId: winnerId,
        stage: deleted ? 'REJECTED' : 'NEW',
      });
      await expectCountersEqualRows(vacancyId);
    },
  );

  it('turns two parallel deletes with one Idempotency-Key into one deletion and an identical replay', async () => {
    const world = await committedWorld();
    const vacancyId = await world.addVacancy();
    const app = await world.addApplication(
      await world.addCandidate(),
      vacancyId,
    );
    const key = randomUUID();
    const sent = body([pool(app)]);
    const [a, b] = await Promise.all([
      deleteVacancy(head(world), vacancyId, sent, key),
      deleteVacancy(head(world), vacancyId, sent, key),
    ]);
    expect(b).toEqual(a);
    expect(await countersOf(vacancyId)).toEqual({ NEW: 0, REJECTED: 1 });
    const events = await adminDb
      .select({ id: schema.entityEvent.id })
      .from(schema.entityEvent)
      .where(eq(schema.entityEvent.vacancyId, vacancyId));
    expect(events).toHaveLength(2);
  });
});
