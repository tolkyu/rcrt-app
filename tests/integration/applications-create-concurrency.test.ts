import { randomUUID } from 'node:crypto';
import { eq, inArray, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, describe, expect, it } from 'vitest';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { createApplication } from '../../server/services/application-create';
import { connectTestDatabase, testDatabaseUrls } from './database';

const urls = testDatabaseUrls();
const admin = connectTestDatabase(urls.migration);
const adminDb = drizzle(admin, { schema });
const runtime = postgres(urls.runtime, { max: 6, prepare: false });
const runtimeDb = drizzle(runtime, { schema });
const clock = { now: () => new Date('2026-11-16T08:00:00Z') };
const now = clock.now();

afterAll(async () => {
  await Promise.all([admin.end(), runtime.end()]);
});

function contextFor(userId: string, verticalId: string, db = runtimeDb) {
  const ctx: RequestContext = {
    identity: {
      authUserId: randomUUID(),
      sessionId: randomUUID(),
      aal: 'aal1',
    },
    auth: buildAuthContext({
      userId: userId as UserId,
      roles: [{ role: 'RECRUITER', verticalId }],
      aal: 'aal1',
      timezone: 'Europe/Kyiv',
    }),
    db,
    clock,
    requestId: randomUUID(),
    ip: null,
    userAgent: null,
    mutationId: null,
  };
  return ctx;
}

async function committedWorld() {
  const verticalId = randomUUID();
  const recruiterId = randomUUID();
  const headId = randomUUID();
  const positionId = randomUUID();
  await adminDb
    .insert(schema.vertical)
    .values({ id: verticalId, name: `Гонка ${verticalId}` });
  for (const [id, role] of [
    [recruiterId, 'RECRUITER'],
    [headId, 'HEAD_RECRUITER'],
  ] as const) {
    await adminDb.insert(schema.appUser).values({
      id,
      authUserId: randomUUID(),
      email: `${id}@fixture.test`,
      fullName: `Гонка ${role}`,
      activatedAt: now,
    });
    await adminDb
      .insert(schema.userRole)
      .values({ userId: id, role, verticalId });
  }
  await adminDb.insert(schema.position).values({
    id: positionId,
    verticalId,
    name: `Медіабаєр ${positionId}`,
    nameKey: `mediabayer-${positionId}`,
    createdBy: headId,
  });
  const addVacancy = async () => {
    const id = randomUUID();
    await adminDb.insert(schema.vacancy).values({
      id,
      title: 'Медіабаєр — Facebook',
      verticalId,
      positionId,
      createdBy: headId,
      recruiterInitiated: true,
      status: 'OPEN',
      openedAt: now,
    });
    return id;
  };
  const addCandidate = async () => {
    const id = randomUUID();
    await adminDb.insert(schema.candidate).values({
      id,
      fullName: 'Катерина Бойко',
      searchName: 'катерина бойко',
      verticalId,
      sourcerId: recruiterId,
      ownerId: recruiterId,
      sourcerSince: new Date('2026-11-01T00:00:00Z'),
      lastActivityAt: new Date('2026-11-01T00:00:00Z'),
      createdBy: recruiterId,
    });
    return id;
  };
  return { verticalId, recruiterId, addVacancy, addCandidate };
}

const applicationsOf = (candidateId: string) =>
  adminDb
    .select()
    .from(schema.application)
    .where(eq(schema.application.candidateId, candidateId));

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
