import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { ACTIVE_APPLICATION_STAGES } from '../../lib/candidate-options';
import * as schema from '../../server/db/schema';
import {
  rejectApplication,
  withdrawApplication,
} from '../../server/services/application-close';
import { createApplication } from '../../server/services/application-create';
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

const owner = (world: Awaited<ReturnType<typeof committedWorld>>) =>
  contextFor(world.recruiterId, world.verticalId);
const head = (world: Awaited<ReturnType<typeof committedWorld>>) =>
  contextFor(world.headId, world.verticalId, runtimeDb, 'HEAD_RECRUITER');

const counters = async (vacancyIds: string[]) =>
  Object.fromEntries(
    (
      await adminDb
        .select()
        .from(schema.vacancyStageCount)
        .where(inArray(schema.vacancyStageCount.vacancyId, vacancyIds))
    ).map((row) => [row.stage, row.count]),
  );

const reasonOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

describe('closing an application on separate connections [STORY-CAND-03-4, ADR-021 C4 SEC N-3, T23, T24]', () => {
  it('lets one of two simultaneous closes win and answers the other 409 STALE_STATE, with one event and one counter step', async () => {
    const world = await committedWorld();
    const vacancyId = await world.addVacancy();
    for (let round = 0; round < 5; round++) {
      const candidateId = await world.addCandidate();
      const app = await world.addApplication(candidateId, vacancyId);
      const results = await Promise.allSettled([
        rejectApplication(
          owner(world),
          app.id,
          { expectedVersion: 1, reasonCode: 'DUPLICATE' },
          randomUUID(),
        ),
        withdrawApplication(
          head(world),
          app.id,
          { expectedVersion: 1 },
          randomUUID(),
        ),
      ]);
      const won = results.filter((result) => result.status === 'fulfilled');
      const lost = results.filter((result) => result.status === 'rejected');
      expect(won).toHaveLength(1);
      expect(lost).toHaveLength(1);
      expect(lost[0]!.reason).toMatchObject({
        status: 409,
        code: 'STALE_STATE',
      });
      const [row] = await adminDb
        .select()
        .from(schema.application)
        .where(eq(schema.application.id, app.id));
      expect(row!.version).toBe(2);
      expect(['REJECTED', 'WITHDRAWN']).toContain(row!.stage);
      expect(row!.closedAt).not.toBeNull();
      const events = await adminDb
        .select({ id: schema.entityEvent.id })
        .from(schema.entityEvent)
        .where(eq(schema.entityEvent.applicationId, app.id));
      expect(events).toHaveLength(1);
    }
    const totals = await counters([vacancyId]);
    expect(totals.NEW).toBe(0);
    expect((totals.REJECTED ?? 0) + (totals.WITHDRAWN ?? 0)).toBe(5);
  });

  it('answers 409 STALE_STATE to a close that waits behind a concurrent stage change and leaves the new stage and the counters alone', async () => {
    const world = await committedWorld();
    const vacancyId = await world.addVacancy();
    const candidateId = await world.addCandidate();
    const app = await world.addApplication(candidateId, vacancyId);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked: () => void = () => undefined;
    const holding = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const stageChange = admin.begin(async (tx) => {
      await tx`update app.application set stage = 'IN_WORK', max_stage_reached = 2, version = version + 1 where id = ${app.id}`;
      locked();
      await gate;
    });
    await holding;
    const closing = rejectApplication(
      owner(world),
      app.id,
      { expectedVersion: 1, reasonCode: 'DUPLICATE' },
      randomUUID(),
    ).then(
      () => 'closed',
      (error: unknown) => error,
    );
    await new Promise((resolve) => setTimeout(resolve, 300));
    release();
    await stageChange;
    expect(await closing).toMatchObject({ status: 409, code: 'STALE_STATE' });
    const [row] = await adminDb
      .select()
      .from(schema.application)
      .where(eq(schema.application.id, app.id));
    expect(row).toMatchObject({ stage: 'IN_WORK', version: 2, closedAt: null });
    expect(await counters([vacancyId])).toEqual({ NEW: 1 });
  });

  it.each([1, 0] as const)(
    'answers 409 STALE_STATE when a merge commits between reading the candidate and locking it (version step %i) [CAND-02-3]',
    async (versionStep) => {
      const world = await committedWorld();
      const vacancyId = await world.addVacancy();
      const loserId = await world.addCandidate();
      const winnerId = await world.addCandidate();
      const app = await world.addApplication(loserId, vacancyId);
      const closing = raceWithLock(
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
          rejectApplication(
            owner(world),
            app.id,
            { expectedVersion: 1, reasonCode: 'DUPLICATE' },
            randomUUID(),
          ).then(
            () => 'closed',
            (error: unknown) => error,
          ),
        'for no key update',
      );
      expect(await closing).toMatchObject({
        status: 409,
        code: 'STALE_STATE',
      });
      const [row] = await adminDb
        .select()
        .from(schema.application)
        .where(eq(schema.application.id, app.id));
      expect(row).toMatchObject({
        stage: 'NEW',
        candidateId: winnerId,
        closedAt: null,
      });
      expect(await counters([vacancyId])).toEqual({ NEW: 1 });
    },
  );

  it('turns two parallel closes with one Idempotency-Key into one closing and an identical replay', async () => {
    const world = await committedWorld();
    const vacancyId = await world.addVacancy();
    for (let round = 0; round < 4; round++) {
      const app = await world.addApplication(
        await world.addCandidate(),
        vacancyId,
      );
      const key = randomUUID();
      const body = { expectedVersion: 1, reasonCode: 'DUPLICATE' };
      const [a, b] = await Promise.all([
        rejectApplication(owner(world), app.id, body, key),
        rejectApplication(owner(world), app.id, body, key),
      ]);
      expect(b).toEqual(a);
      const events = await adminDb
        .select({ id: schema.entityEvent.id })
        .from(schema.entityEvent)
        .where(eq(schema.entityEvent.applicationId, app.id));
      expect(events).toHaveLength(1);
    }
    expect(await counters([vacancyId])).toEqual({ NEW: 0, REJECTED: 4 });
  });

  it('takes the candidate lock before the application row, so an add holding the candidate meets a unique violation and no deadlock [SEC N-3]', async () => {
    const world = await committedWorld();
    const [first, second] = [
      await world.addVacancy(),
      await world.addVacancy(),
    ];
    const candidateId = await world.addCandidate();
    const app = await world.addApplication(candidateId, first);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let closing: Promise<unknown> = Promise.resolve();
    const adding = admin.begin(async (tx) => {
      await tx`select id from app.candidate where id = ${candidateId} for no key update`;
      closing = withdrawApplication(
        owner(world),
        app.id,
        { expectedVersion: 1 },
        randomUUID(),
      ).then(
        () => 'closed',
        (error: unknown) => error,
      );
      await new Promise((resolve) => setTimeout(resolve, 400));
      try {
        await tx`insert into app.application (candidate_id, vacancy_id, vertical_id, position_id, owner_id, sourcer_id, source_type, stage_entered_at, last_activity_at)
          values (${candidateId}, ${second}, ${world.verticalId}, ${world.positionId}, ${world.recruiterId}, ${world.recruiterId}, 'DIRECT', now(), now())`;
      } finally {
        await gate;
      }
    });
    const settled = adding.then(
      () => 'added',
      (error: unknown) => error,
    );
    await new Promise((resolve) => setTimeout(resolve, 600));
    release();
    expect(await settled).toMatchObject({
      code: '23505',
      constraint_name: 'application_active_in_group_uq',
    });
    expect(await closing).toBe('closed');
    const [row] = await adminDb
      .select()
      .from(schema.application)
      .where(eq(schema.application.id, app.id));
    expect(row!.stage).toBe('WITHDRAWN');
  });

  it('serialises a close with an add of the same candidate to another vacancy of the group: no deadlock, never two active applications, counters equal the rows', async () => {
    const world = await committedWorld();
    const [first, second] = [
      await world.addVacancy(),
      await world.addVacancy(),
    ];
    for (let round = 0; round < 12; round++) {
      const candidateId = await world.addCandidate();
      const app = await world.addApplication(candidateId, first);
      const close = () =>
        withdrawApplication(
          owner(world),
          app.id,
          { expectedVersion: 1 },
          randomUUID(),
        );
      const add = () =>
        createApplication(
          owner(world),
          { candidateId, vacancyId: second },
          randomUUID(),
        );
      const results = await Promise.allSettled(
        round % 2 === 0 ? [close(), add()] : [add(), close()],
      );
      const closeResult = results[round % 2 === 0 ? 0 : 1]!;
      const addResult = results[round % 2 === 0 ? 1 : 0]!;
      expect(closeResult.status, reasonOf(closeResult)).toBe('fulfilled');
      if (addResult.status === 'rejected')
        expect(addResult.reason).toMatchObject({
          status: 409,
          code: 'ACTIVE_APPLICATION_IN_GROUP',
        });
      const active = await adminDb
        .select({ id: schema.application.id })
        .from(schema.application)
        .where(
          and(
            eq(schema.application.candidateId, candidateId),
            inArray(schema.application.stage, [...ACTIVE_APPLICATION_STAGES]),
          ),
        );
      expect(active).toHaveLength(addResult.status === 'fulfilled' ? 1 : 0);
    }
    const [firstCounts, secondCounts] = await Promise.all([
      counters([first]),
      counters([second]),
    ]);
    const live = await adminDb
      .select()
      .from(schema.application)
      .where(inArray(schema.application.vacancyId, [first, second]));
    const expected: Record<string, number> = {};
    for (const row of live)
      expected[`${row.vacancyId}:${row.stage}`] =
        (expected[`${row.vacancyId}:${row.stage}`] ?? 0) + 1;
    const actual: Record<string, number> = {};
    for (const [vacancyId, stages] of [
      [first, firstCounts],
      [second, secondCounts],
    ] as const)
      for (const [stage, count] of Object.entries(stages))
        if (count > 0) actual[`${vacancyId}:${stage}`] = count;
    expect(actual).toEqual(expected);
  });
});
