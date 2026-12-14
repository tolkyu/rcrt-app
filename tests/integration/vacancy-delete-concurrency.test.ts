import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadAuthContext } from '../../server/context/request-context';
import type { DbExecutor } from '../../server/db';
import { initialDraft, toDeleteBody } from '../../lib/vacancy-delete-plan';
import * as schema from '../../server/db/schema';
import { rejectApplication } from '../../server/services/application-close';
import { createApplication } from '../../server/services/application-create';
import { reassignApplicationOwners } from '../../server/services/application-reassign';
import { mergeCandidates } from '../../server/services/candidate-merge';
import {
  deleteVacancy,
  previewVacancyDelete,
} from '../../server/services/vacancy-delete';
import {
  admin,
  adminDb,
  clock,
  closeCommitted,
  committedWorld,
  contextFor,
  now,
  runtimeDb,
} from '../support/committed-world';
import { FakeAuthServer } from '../support/auth-fakes';
import { whileHeld } from '../support/held-write';
import { startJwksFixture } from '../unit/auth/jwks-fixture';
import { connectTestDatabase, testDatabaseUrls } from './database';

let jwks: Awaited<ReturnType<typeof startJwksFixture>>;
let provider: FakeAuthServer;
const providerSql = connectTestDatabase(testDatabaseUrls().migration);
beforeAll(async () => {
  jwks = await startJwksFixture();
  provider = new FakeAuthServer(jwks, providerSql, clock.now);
});
afterAll(async () => {
  try {
    await provider.cleanup();
  } finally {
    await Promise.all([jwks.stop(), providerSql.end(), closeCommitted()]);
  }
});

type World = Awaited<ReturnType<typeof committedWorld>>;

async function signedIn(userId: string) {
  const authUserId = randomUUID();
  const { sessionId } = await provider.issueSession(authUserId);
  await adminDb
    .update(schema.appUser)
    .set({ authUserId })
    .where(eq(schema.appUser.id, userId));
  await adminDb.insert(schema.userSession).values({
    userId,
    sessionId,
    method: 'MAGIC_LINK',
    startedAt: now,
    lastSeenAt: now,
  });
  const identity = { authUserId, sessionId, aal: 'aal1' } as const;
  const auth = await loadAuthContext(runtimeDb, identity, clock);
  return (db: DbExecutor = runtimeDb) => ({
    db,
    auth,
    identity,
    clock,
    requestId: randomUUID(),
    ip: null,
    userAgent: null,
    mutationId: null,
  });
}

type Signed = Awaited<ReturnType<typeof signedIn>>;

const deletionOf = async (head: Signed, vacancyId: string) =>
  toDeleteBody(await previewVacancyDelete(head(), vacancyId), initialDraft());

const owner = (world: World) => contextFor(world.recruiterId, world.verticalId);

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
    const head = await signedIn(world.headId);
    for (let round = 0; round < 4; round++) {
      const vacancyId = await world.addVacancy();
      for (const candidateId of [
        await world.addCandidate(),
        await world.addCandidate(),
      ])
        await world.addApplication(candidateId, vacancyId);
      const sent = await deletionOf(head, vacancyId);
      const attempt = () =>
        deleteVacancy(head(), vacancyId, sent, randomUUID());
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

  it('refuses a delete whose preview is older than an owner reassignment [STORY-ROLE-06-2]', async () => {
    const world = await committedWorld();
    const head = await signedIn(world.headId);
    const replacementId = randomUUID();
    await adminDb.insert(schema.appUser).values({
      id: replacementId,
      authUserId: randomUUID(),
      email: `${replacementId}@fixture.test`,
      fullName: 'Заміна рекрутера',
      activatedAt: now,
    });
    await adminDb.insert(schema.userRole).values({
      userId: replacementId,
      role: 'RECRUITER',
      verticalId: world.verticalId,
    });
    const vacancyId = await world.addVacancy();
    const added = await world.addApplication(
      await world.addCandidate(),
      vacancyId,
    );
    const sent = await deletionOf(head, vacancyId);
    await reassignApplicationOwners(
      head(),
      {
        reason: 'Передача кандидатур',
        items: [
          {
            applicationId: added.id,
            ownerId: replacementId,
            expectedVersion: added.version,
          },
        ],
      },
      randomUUID(),
    );
    await expect(
      deleteVacancy(head(), vacancyId, sent, randomUUID()),
    ).rejects.toMatchObject({ status: 409, code: 'STALE_STATE' });
    expect((await vacancyOf(vacancyId)).deletedAt).toBeNull();
    expect(await rowsOf(vacancyId)).toMatchObject([
      { ownerId: replacementId, stage: 'NEW', version: 2 },
    ]);
  });

  it('serialises a delete with an add to the same vacancy: no deadlock, never a live NEW application on a deleted vacancy, counters equal the rows', async () => {
    const world = await committedWorld();
    const head = await signedIn(world.headId);
    for (let round = 0; round < 12; round++) {
      const vacancyId = await world.addVacancy();
      await world.addApplication(await world.addCandidate(), vacancyId);
      const candidateId = await world.addCandidate();
      const sent = await deletionOf(head, vacancyId);
      const remove = () => deleteVacancy(head(), vacancyId, sent, randomUUID());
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
    const head = await signedIn(world.headId);
    for (let round = 0; round < 10; round++) {
      const vacancyId = await world.addVacancy();
      const apps = [
        await world.addApplication(await world.addCandidate(), vacancyId),
        await world.addApplication(await world.addCandidate(), vacancyId),
      ];
      const sent = await deletionOf(head, vacancyId);
      const remove = () => deleteVacancy(head(), vacancyId, sent, randomUUID());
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
    await world.addApplication(candidateId, vacancyId);
    const head = await signedIn(world.headId);
    const sent = await deletionOf(head, vacancyId);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let removing: Promise<unknown> = Promise.resolve();
    const holder = admin.begin(async (tx) => {
      await tx`select id from app.candidate where id = ${candidateId} for no key update`;
      removing = deleteVacancy(head(), vacancyId, sent, randomUUID()).then(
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

  async function duplicate(application: 'open' | 'closed') {
    const world = await committedWorld();
    const vacancyId = await world.addVacancy();
    const winnerId = await world.addCandidate();
    const loserId = await world.addCandidate();
    const app = await world.addApplication(loserId, vacancyId);
    if (application === 'closed')
      await rejectApplication(
        owner(world),
        app.id,
        { expectedVersion: 1, reasonCode: 'DUPLICATE' },
        randomUUID(),
      );
    const head = await signedIn(world.headId);
    const sent = await deletionOf(head, vacancyId);
    const merge = (db: DbExecutor = runtimeDb) =>
      mergeCandidates(
        {
          ...contextFor(
            world.headId,
            world.verticalId,
            runtimeDb,
            'HEAD_RECRUITER',
          ),
          db,
        },
        loserId,
        {
          intoCandidateId: winnerId,
          expectedVersion: 1,
          intoExpectedVersion: 1,
          reason: 'Дублікат',
        },
        randomUUID(),
      );
    const remove = (db: DbExecutor = runtimeDb) =>
      deleteVacancy(head(db), vacancyId, sent, randomUUID());
    return { head, vacancyId, winnerId, loserId, app, merge, remove };
  }

  it.each([
    { application: 'open', stage: 'NEW' },
    { application: 'closed', stage: 'REJECTED' },
  ] as const)(
    'answers 409 STALE_STATE to a delete queued behind a real merge of a candidate with an $application application [CAND-02-3, D164]',
    async ({ application, stage }) => {
      const w = await duplicate(application);
      const result = await whileHeld(w.merge, () => w.remove());
      expect(result.first.status).toBe('fulfilled');
      expect(result.second).toMatchObject({
        status: 'rejected',
        reason: { status: 409, code: 'STALE_STATE' },
      });
      expect((await vacancyOf(w.vacancyId)).deletedAt).toBeNull();
      expect(await rowsOf(w.vacancyId)).toMatchObject([
        { candidateId: w.winnerId, stage },
      ]);
      await expectCountersEqualRows(w.vacancyId);
      await expect(
        deleteVacancy(
          w.head(),
          w.vacancyId,
          await deletionOf(w.head, w.vacancyId),
          randomUUID(),
        ),
      ).resolves.toEqual({ id: w.vacancyId });
    },
  );

  it.each(['open', 'closed'] as const)(
    'holds a real merge of a candidate with an %s application until the delete commits, then moves the closed application [CAND-02-3, D164]',
    async (application) => {
      const w = await duplicate(application);
      const result = await whileHeld(w.remove, () => w.merge());
      expect(result.first.status).toBe('fulfilled');
      expect(result.second).toMatchObject({ status: 'fulfilled' });
      expect((await vacancyOf(w.vacancyId)).deletedAt).not.toBeNull();
      expect(await rowsOf(w.vacancyId)).toMatchObject([
        { candidateId: w.winnerId, stage: 'REJECTED', version: 3 },
      ]);
      await expectCountersEqualRows(w.vacancyId);
    },
  );

  it('turns two parallel deletes with one Idempotency-Key into one deletion and an identical replay', async () => {
    const world = await committedWorld();
    const vacancyId = await world.addVacancy();
    await world.addApplication(await world.addCandidate(), vacancyId);
    const head = await signedIn(world.headId);
    const key = randomUUID();
    const sent = await deletionOf(head, vacancyId);
    const [a, b] = await Promise.all([
      deleteVacancy(head(), vacancyId, sent, key),
      deleteVacancy(head(), vacancyId, sent, key),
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
