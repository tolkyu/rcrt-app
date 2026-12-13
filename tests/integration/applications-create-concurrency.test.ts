import { randomUUID } from 'node:crypto';
import { eq, inArray, sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import * as schema from '../../server/db/schema';
import { createApplication } from '../../server/services/application-create';
import {
  adminDb,
  applicationsOf,
  closeCommitted,
  committedWorld,
  contextFor,
  runtimeDb,
} from '../support/committed-world';

afterAll(closeCommitted);

describe('POST /api/v1/applications on separate connections [ADR-021 C4, SEC N-1, SEC N-3, ROUTE-06]', () => {
  it('lets one of two parallel adds of a candidate to two vacancies of one group win with 409 for the other and no deadlock', async () => {
    const world = await committedWorld();
    const [first, second] = [
      await world.addVacancy(),
      await world.addVacancy(),
    ];
    for (let round = 0; round < 6; round++) {
      const candidateId = await world.addCandidate();
      const pair = round % 2 === 0 ? [first, second] : [second, first];
      const results = await Promise.allSettled(
        pair.map((vacancyId) =>
          createApplication(
            contextFor(world.recruiterId, world.verticalId),
            { candidateId, vacancyId },
            randomUUID(),
          ),
        ),
      );
      const won = results.filter((result) => result.status === 'fulfilled');
      const lost = results.filter((result) => result.status === 'rejected');
      expect(won).toHaveLength(1);
      expect(lost).toHaveLength(1);
      expect(lost[0]!.reason).toMatchObject({
        status: 409,
        code: 'ACTIVE_APPLICATION_IN_GROUP',
      });
      expect(await applicationsOf(candidateId)).toHaveLength(1);
    }
    const counters = await adminDb
      .select()
      .from(schema.vacancyStageCount)
      .where(inArray(schema.vacancyStageCount.vacancyId, [first, second]));
    expect(counters.reduce((sum, row) => sum + row.count, 0)).toBe(6);
  });

  it('turns two parallel requests with one Idempotency-Key into one application and an identical replay', async () => {
    const world = await committedWorld();
    const vacancyId = await world.addVacancy();
    for (let round = 0; round < 4; round++) {
      const candidateId = await world.addCandidate();
      const key = randomUUID();
      const body = { candidateId, vacancyId };
      const [a, b] = await Promise.all([
        createApplication(
          contextFor(world.recruiterId, world.verticalId),
          body,
          key,
        ),
        createApplication(
          contextFor(world.recruiterId, world.verticalId),
          body,
          key,
        ),
      ]);
      expect(b).toEqual(a);
      expect(await applicationsOf(candidateId)).toHaveLength(1);
      const events = await adminDb
        .select({ id: schema.entityEvent.id })
        .from(schema.entityEvent)
        .where(eq(schema.entityEvent.applicationId, a.id));
      expect(events).toHaveLength(1);
    }
    const [counter] = await adminDb
      .select()
      .from(schema.vacancyStageCount)
      .where(eq(schema.vacancyStageCount.vacancyId, vacancyId));
    expect(counter).toMatchObject({ stage: 'NEW', count: 4 });
  });

  it('runs the write transaction at READ COMMITTED with no isolation override', async () => {
    const world = await committedWorld();
    const vacancyId = await world.addVacancy();
    const candidateId = await world.addCandidate();
    const [defaults] = await runtimeDb.execute(
      sql`select current_setting('default_transaction_isolation') as level`,
    );
    expect(defaults).toMatchObject({ level: 'read committed' });

    const observed: { config: unknown; level: unknown }[] = [];
    const watched = new Proxy(runtimeDb, {
      get(target, property) {
        const value: unknown = Reflect.get(target, property, target);
        if (property !== 'transaction' || typeof value !== 'function')
          return typeof value === 'function' ? value.bind(target) : value;
        return (
          run: (tx: typeof runtimeDb) => Promise<unknown>,
          config?: unknown,
        ) =>
          target.transaction(async (tx) => {
            const [row] = await tx.execute(
              sql`select current_setting('transaction_isolation') as level`,
            );
            observed.push({ config, level: row?.level });
            return run(tx as unknown as typeof runtimeDb);
          }, config as never);
      },
    });
    await createApplication(
      contextFor(world.recruiterId, world.verticalId, watched),
      { candidateId, vacancyId },
      randomUUID(),
    );
    expect(observed).toEqual([{ config: undefined, level: 'read committed' }]);
  });
});
