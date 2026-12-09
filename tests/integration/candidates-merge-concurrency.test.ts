import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, describe, expect, it } from 'vitest';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { updateCandidate } from '../../server/services/candidate-edit';
import { mergeCandidates } from '../../server/services/candidate-merge';
import { connectTestDatabase, testDatabaseUrls } from './database';

const urls = testDatabaseUrls();
const admin = connectTestDatabase(urls.migration);
const adminDb = drizzle(admin, { schema });
const runtime = postgres(urls.runtime, { max: 8, prepare: false });
const runtimeDb = drizzle(runtime, { schema });
const clock = { now: () => new Date('2026-11-16T08:00:00Z') };
const now = clock.now();
const REASON = 'Той самий кандидат';

afterAll(async () => {
  await Promise.all([admin.end(), runtime.end()]);
});

function contextFor(userId: string, verticalId: string) {
  const ctx: RequestContext = {
    identity: {
      authUserId: randomUUID(),
      sessionId: randomUUID(),
      aal: 'aal1',
    },
    auth: buildAuthContext({
      userId: userId as UserId,
      roles: [{ role: 'HEAD_RECRUITER', verticalId }],
      aal: 'aal1',
      timezone: 'Europe/Kyiv',
    }),
    db: runtimeDb,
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
  const headId = randomUUID();
  await adminDb
    .insert(schema.vertical)
    .values({ id: verticalId, name: `Злиття ${verticalId}` });
  await adminDb.insert(schema.appUser).values({
    id: headId,
    authUserId: randomUUID(),
    email: `${headId}@fixture.test`,
    fullName: 'Злиття HEAD_RECRUITER',
    activatedAt: now,
  });
  await adminDb
    .insert(schema.userRole)
    .values({ userId: headId, role: 'HEAD_RECRUITER', verticalId });
  let order = 0;
  const addCandidate = async () => {
    const id = randomUUID();
    order += 1;
    await adminDb.insert(schema.candidate).values({
      id,
      fullName: 'Катерина Бойко',
      searchName: 'катерина бойко',
      verticalId,
      sourcerId: headId,
      ownerId: headId,
      sourcerSince: new Date('2026-10-01T00:00:00Z'),
      lastActivityAt: new Date('2026-10-01T00:00:00Z'),
      createdAt: new Date(Date.UTC(2026, 9, order)),
      createdBy: headId,
    });
    return id;
  };
  const merge = (
    loserId: string,
    intoCandidateId: string,
    versions = { loser: 1, winner: 1 },
    key: string = randomUUID(),
  ) =>
    mergeCandidates(
      contextFor(headId, verticalId),
      loserId,
      {
        intoCandidateId,
        expectedVersion: versions.loser,
        intoExpectedVersion: versions.winner,
        reason: REASON,
      },
      key,
    );
  const edit = (candidateId: string, version: number) =>
    updateCandidate(contextFor(headId, verticalId), candidateId, {
      expectedVersion: version,
      location: 'Київ',
    });
  return { verticalId, headId, addCandidate, merge, edit };
}

const stateOf = async (ids: string[]) =>
  Object.fromEntries(
    (
      await adminDb
        .select({
          id: schema.candidate.id,
          mergedIntoId: schema.candidate.mergedIntoId,
          version: schema.candidate.version,
        })
        .from(schema.candidate)
        .where(inArray(schema.candidate.id, ids))
    ).map((row) => [row.id, row]),
  );

const eventsFor = (ids: string[]) =>
  adminDb
    .select({ candidateId: schema.entityEvent.candidateId })
    .from(schema.entityEvent)
    .where(inArray(schema.entityEvent.candidateId, ids));

const rejection = (result: PromiseSettledResult<unknown>) =>
  (result as PromiseRejectedResult).reason as { status: number; code: string };

describe('POST /api/v1/candidates/{candidateId}/merge on separate connections [STORY-CAND-02-3, ADR-021 write order]', () => {
  it('lets exactly one of A→B and B→A win, never deadlocks and keeps one merge on record', async () => {
    const world = await committedWorld();
    for (let round = 0; round < 8; round++) {
      const older = await world.addCandidate();
      const newer = await world.addCandidate();
      const forward = () => world.merge(newer, older);
      const backward = () => world.merge(older, newer);
      const results = await Promise.allSettled(
        round % 2 === 0 ? [forward(), backward()] : [backward(), forward()],
      );
      const won = results.filter((result) => result.status === 'fulfilled');
      const lost = results.filter((result) => result.status === 'rejected');
      expect(won).toHaveLength(1);
      expect(lost).toHaveLength(1);
      expect([400, 404]).toContain(rejection(lost[0]!).status);
      const state = await stateOf([older, newer]);
      expect(state[older]).toMatchObject({ mergedIntoId: null, version: 2 });
      expect(state[newer]).toMatchObject({
        mergedIntoId: older,
        version: 2,
      });
      expect(await eventsFor([older, newer])).toHaveLength(2);
    }
  });

  it('serialises two duplicates merged into one winner: the second sees the new winner version and answers 409 STALE_STATE', async () => {
    const world = await committedWorld();
    for (let round = 0; round < 6; round++) {
      const winner = await world.addCandidate();
      const first = await world.addCandidate();
      const second = await world.addCandidate();
      const results = await Promise.allSettled([
        world.merge(first, winner),
        world.merge(second, winner),
      ]);
      const won = results.filter((result) => result.status === 'fulfilled');
      const lost = results.filter((result) => result.status === 'rejected');
      expect(won).toHaveLength(1);
      expect(lost).toHaveLength(1);
      expect(rejection(lost[0]!)).toMatchObject({
        status: 409,
        code: 'STALE_STATE',
      });
      const state = await stateOf([winner, first, second]);
      expect(state[winner]!.version).toBe(2);
      expect(
        [first, second].filter((id) => state[id]!.mergedIntoId === winner),
      ).toHaveLength(1);
    }
  });

  it('lets a chain A←B←C resolve without a deadlock when B→A and C→B run together', async () => {
    const world = await committedWorld();
    for (let round = 0; round < 6; round++) {
      const a = await world.addCandidate();
      const b = await world.addCandidate();
      const c = await world.addCandidate();
      const results = await Promise.allSettled([
        world.merge(b, a),
        world.merge(c, b),
      ]);
      expect(
        results.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      const lost = results.find((result) => result.status === 'rejected')!;
      expect([404, 409]).toContain(rejection(lost).status);
    }
  });

  it.each([
    { name: 'the winner', edited: 'winner' },
    { name: 'the merged-away record', edited: 'loser' },
  ] as const)(
    'lets exactly one of a merge and an edit of $name win and never deadlocks',
    async ({ edited }) => {
      const world = await committedWorld();
      for (let round = 0; round < 8; round++) {
        const winner = await world.addCandidate();
        const loser = await world.addCandidate();
        const target = edited === 'winner' ? winner : loser;
        const calls = [
          () => world.merge(loser, winner),
          () => world.edit(target, 1),
        ];
        const results = await Promise.allSettled(
          round % 2 === 0
            ? calls.map((call) => call())
            : calls.reverse().map((call) => call()),
        );
        expect(
          results.filter((result) => result.status === 'fulfilled'),
        ).toHaveLength(1);
        const lost = results.find((result) => result.status === 'rejected')!;
        expect([404, 409]).toContain(rejection(lost).status);
        const state = await stateOf([winner, loser]);
        expect(
          [winner, loser].filter((id) => state[id]!.mergedIntoId !== null),
        ).toHaveLength(
          results[round % 2 === 0 ? 0 : 1]!.status === 'fulfilled' ? 1 : 0,
        );
      }
    },
  );

  it('returns the stored result to two parallel calls with the same Idempotency-Key and writes one merge', async () => {
    const world = await committedWorld();
    const older = await world.addCandidate();
    const newer = await world.addCandidate();
    const key = randomUUID();
    const results = await Promise.all([
      world.merge(newer, older, { loser: 1, winner: 1 }, key),
      world.merge(newer, older, { loser: 1, winner: 1 }, key),
    ]);
    expect(results[0]).toEqual(results[1]);
    expect(results[0]).toMatchObject({ id: older, version: 2 });
    expect(await eventsFor([older, newer])).toHaveLength(2);
    expect(
      await adminDb
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.candidateId, newer)),
    ).toHaveLength(1);
  });
});
