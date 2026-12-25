import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { initialDraft, toDeleteBody } from '../../lib/vacancy-delete-plan';
import * as schema from '../../server/db/schema';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import { requestReschedule } from '../../server/services/application-reschedule';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { rejectApplication } from '../../server/services/application-close';
import {
  passTlInterview,
  rejectTlInterview,
} from '../../server/services/application-interview-result';
import { scheduleTlInterview } from '../../server/services/application-interview-schedule';
import {
  deleteVacancy,
  previewVacancyDelete,
} from '../../server/services/vacancy-delete';
import { changeVacancyStatus } from '../../server/services/vacancy-status';
import { FakeAuthServer } from '../support/auth-fakes';
import {
  admin,
  adminDb,
  clock,
  closeCommitted,
  committedWorld,
  contextFor,
  now,
  runtime,
  runtimeDb,
} from '../support/committed-world';
import { whileHeld } from '../support/held-write';
import { createLockRace } from '../support/lock-race';
import { signIn, type Signed } from '../support/signed-in';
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

const raceWithLock = createLockRace(admin, runtime);
const MEET = 'https://meet.google.com/abc-defg-hij';
const FEEDBACK = 'Слабке розуміння воронки та метрик';
const ROUNDS = 6;

type World = Awaited<ReturnType<typeof committedWorld>>;
const owner = (world: World) => contextFor(world.recruiterId, world.verticalId);
const head = (world: World, db = runtimeDb) =>
  contextFor(world.headId, world.verticalId, db, 'HEAD_RECRUITER');

const pass = (ctx: ReturnType<typeof owner>, id: string, expectedVersion = 1) =>
  passTlInterview(
    ctx,
    id,
    { expectedVersion, feedback: FEEDBACK },
    randomUUID(),
  );
const notPass = (ctx: ReturnType<typeof owner>, id: string) =>
  rejectTlInterview(
    ctx,
    id,
    { expectedVersion: 1, reasonCode: 'OTHER', feedback: FEEDBACK },
    randomUUID(),
  );
const recruiterReject = (ctx: ReturnType<typeof owner>, id: string) =>
  rejectApplication(
    ctx,
    id,
    { expectedVersion: 1, reasonCode: 'DUPLICATE' },
    randomUUID(),
  );
const schedule = (ctx: ReturnType<typeof owner>, id: string) =>
  scheduleTlInterview(
    ctx,
    id,
    {
      expectedVersion: 1,
      scheduledAt: '2026-11-20T10:00:00+02:00',
      meetUrl: MEET,
      durationMinutes: 45,
    },
    randomUUID(),
  );

async function teamLeadVacancy(world: World) {
  const teamLeadId = randomUUID();
  await adminDb.insert(schema.appUser).values({
    id: teamLeadId,
    authUserId: randomUUID(),
    email: `${teamLeadId}@fixture.test`,
    fullName: 'Гонка TEAM_LEAD',
    activatedAt: now,
  });
  await adminDb.insert(schema.userRole).values({
    userId: teamLeadId,
    role: 'TEAM_LEAD',
    verticalId: world.verticalId,
  });
  const vacancyId = randomUUID();
  await adminDb.insert(schema.vacancy).values({
    id: vacancyId,
    title: 'Медіабаєр — Facebook',
    verticalId: world.verticalId,
    positionId: world.positionId,
    createdBy: world.headId,
    teamLeadId,
    status: 'OPEN',
    openedAt: now,
  });
  return { vacancyId, teamLeadId };
}
type Vacancy = Awaited<ReturnType<typeof teamLeadVacancy>>;

const addNew = async (world: World, vacancy: Vacancy) =>
  world.addApplication(await world.addCandidate(), vacancy.vacancyId);

async function placeAt(
  world: World,
  vacancy: Vacancy,
  stage: 'SUBMITTED_TO_TL' | 'TL_INTERVIEW',
  added?: Awaited<ReturnType<typeof addNew>>,
) {
  const app = added ?? (await addNew(world, vacancy));
  const scheduled = stage === 'TL_INTERVIEW';
  await adminDb
    .update(schema.application)
    .set({
      stage,
      maxStageReached: scheduled ? 4 : 3,
      teamLeadId: vacancy.teamLeadId,
      tlDecision: 'ACCEPTED',
      tlDecidedAt: now,
      tlDecidedBy: vacancy.teamLeadId,
      submittedAt: now,
    })
    .where(eq(schema.application.id, app.id));
  if (scheduled)
    await adminDb.insert(schema.interview).values({
      applicationId: app.id,
      kind: 'TL_INTERVIEW',
      status: 'SCHEDULED',
      meetUrl: MEET,
      scheduledAt: new Date(now.getTime() - 3_600_000),
      interviewerId: vacancy.teamLeadId,
      createdBy: world.recruiterId,
    });
  await recountStageCounts(adminDb);
  return app;
}

const rowOf = async (id: string) =>
  (
    await adminDb
      .select()
      .from(schema.application)
      .where(eq(schema.application.id, id))
  )[0]!;

const interviewOf = async (id: string) =>
  (
    await adminDb
      .select()
      .from(schema.interview)
      .where(eq(schema.interview.applicationId, id))
  )[0];

const requestOf = async (id: string) =>
  (
    await adminDb
      .select()
      .from(schema.rescheduleRequest)
      .where(eq(schema.rescheduleRequest.applicationId, id))
  )[0];

const eventTypes = async (id: string) =>
  (
    await adminDb
      .select({ type: schema.entityEvent.type })
      .from(schema.entityEvent)
      .where(eq(schema.entityEvent.applicationId, id))
      .orderBy(asc(schema.entityEvent.id))
  ).map((event) => event.type);

const vacancyOf = async (id: string) =>
  (
    await adminDb.select().from(schema.vacancy).where(eq(schema.vacancy.id, id))
  )[0]!;

const countersOf = async (vacancyId: string) =>
  Object.fromEntries(
    (
      await adminDb
        .select()
        .from(schema.vacancyStageCount)
        .where(eq(schema.vacancyStageCount.vacancyId, vacancyId))
    )
      .filter((row) => row.count > 0)
      .map((row) => [row.stage, row.count]),
  );

const recounted = async (vacancyId: string) => {
  const before = await countersOf(vacancyId);
  await recountStageCounts(adminDb);
  expect(await countersOf(vacancyId)).toEqual(before);
};

const outcomeOf = (write: Promise<unknown>) =>
  write.then(
    () => 'done',
    (error: unknown) => error,
  );

async function oneWinner(
  first: () => Promise<unknown>,
  second: () => Promise<unknown>,
  flipped: boolean,
) {
  const writes = flipped ? [second(), first()] : [first(), second()];
  const results = await Promise.allSettled(writes);
  expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(
    1,
  );
  expect(results.find(({ status }) => status === 'rejected')).toMatchObject({
    reason: { status: 409, code: 'STALE_STATE' },
  });
}

async function confirmedDelete(
  world: World,
  signed: Signed,
  stage: 'SUBMITTED_TO_TL' | 'TL_INTERVIEW',
) {
  const vacancy = await teamLeadVacancy(world);
  const added = await addNew(world, vacancy);
  await recountStageCounts(adminDb);
  const sent = toDeleteBody(
    await previewVacancyDelete(signed(), vacancy.vacancyId),
    initialDraft(),
  );
  const app = await placeAt(world, vacancy, stage, added);
  const remove = () =>
    deleteVacancy(signed(), vacancy.vacancyId, sent, randomUUID());
  return { vacancy, app, remove };
}

describe('interview result on separate connections [PIPE-07, ADR-025 §8]', () => {
  it.each([
    ['the recruiter reject', recruiterReject],
    ['«Not pass»', notPass],
  ] as const)(
    'lets one of «Pass» and %s win, with interview, events and counters following the winner',
    async (_name, other) => {
      const world = await committedWorld();
      const vacancy = await teamLeadVacancy(world);
      for (let round = 0; round < ROUNDS; round++) {
        const app = await placeAt(world, vacancy, 'TL_INTERVIEW');
        await oneWinner(
          () => pass(head(world), app.id),
          () => other(head(world), app.id),
          round % 2 === 1,
        );
        const row = await rowOf(app.id);
        expect(row.version).toBe(2);
        const interview = await interviewOf(app.id);
        if (row.stage === 'POLYGRAPH')
          expect(interview).toMatchObject({
            status: 'COMPLETED',
            result: 'PASS',
          });
        else {
          expect(row.stage).toBe('REJECTED');
          expect(interview).toMatchObject(
            row.tlRejectedAt
              ? { status: 'COMPLETED', result: 'REJECT' }
              : { status: 'CANCELLED', result: null },
          );
        }
        expect(
          (await eventTypes(app.id)).filter(
            (type) => type === 'application.stage_changed',
          ),
        ).toHaveLength(1);
      }
      await recounted(vacancy.vacancyId);
    },
  );

  const request = (
    world: World,
    vacancy: Vacancy,
    id: string,
    db = runtimeDb,
  ) =>
    requestReschedule(
      {
        ...contextFor(vacancy.teamLeadId, world.verticalId, db),
        auth: buildAuthContext({
          userId: vacancy.teamLeadId as UserId,
          roles: [{ role: 'TEAM_LEAD', verticalId: world.verticalId }],
          aal: 'aal1',
          timezone: 'Europe/Kyiv',
        }),
        clock: { now: () => new Date(now.getTime() - 7_200_000) },
      },
      id,
      {
        expectedVersion: 1,
        slots: [{ startsAt: '2026-11-25T10:00:00.000Z' }],
        comment: 'Зустріч о цій годині не виходить',
      },
      randomUUID(),
    );

  it('refuses a result that waits behind a new reschedule request, and closes that request on the retry', async () => {
    const world = await committedWorld();
    const vacancy = await teamLeadVacancy(world);
    const app = await placeAt(world, vacancy, 'TL_INTERVIEW');
    const { first, second } = await whileHeld(
      (db) => request(world, vacancy, app.id, db as typeof runtimeDb),
      () => pass(head(world), app.id),
    );
    expect(first.status).toBe('fulfilled');
    expect(second).toMatchObject({
      status: 'rejected',
      reason: { status: 409, code: 'STALE_STATE' },
    });
    expect((await requestOf(app.id))!.status).toBe('PENDING_RECRUITER');

    await pass(head(world), app.id, 2);
    expect(await requestOf(app.id)).toMatchObject({
      status: 'CANCELLED',
      closedReason: 'CLOSED',
    });
    expect(await eventTypes(app.id)).toContain('interview.reschedule_answered');
  });

  it('refuses a new reschedule request that waits behind a recorded result', async () => {
    const world = await committedWorld();
    const vacancy = await teamLeadVacancy(world);
    const app = await placeAt(world, vacancy, 'TL_INTERVIEW');
    const { first, second } = await whileHeld(
      (db) => pass(head(world, db as typeof runtimeDb), app.id),
      () => request(world, vacancy, app.id),
    );
    expect(first.status).toBe('fulfilled');
    expect(second).toMatchObject({
      status: 'rejected',
      reason: { status: 409, code: 'STALE_STATE' },
    });
    expect(await requestOf(app.id)).toBeUndefined();
  });

  it('lets one of a result and a new reschedule request win in either start order, never leaving a pending request on a recorded result', async () => {
    const world = await committedWorld();
    const vacancy = await teamLeadVacancy(world);
    for (let round = 0; round < ROUNDS; round++) {
      const app = await placeAt(world, vacancy, 'TL_INTERVIEW');
      await oneWinner(
        () => notPass(head(world), app.id),
        () => request(world, vacancy, app.id),
        round % 2 === 1,
      );
      const recorded = (await rowOf(app.id)).stage === 'REJECTED';
      expect((await interviewOf(app.id))!.status).toBe(
        recorded ? 'COMPLETED' : 'RESCHEDULE_PENDING',
      );
      expect((await requestOf(app.id))?.status).toBe(
        recorded ? undefined : 'PENDING_RECRUITER',
      );
    }
    await recounted(vacancy.vacancyId);
  });

  it('reads a hold that commits while «Pass» waits and refuses it', async () => {
    const world = await committedWorld();
    const vacancy = await teamLeadVacancy(world);
    const app = await placeAt(world, vacancy, 'TL_INTERVIEW');
    const outcome = await raceWithLock(
      (tx) =>
        tx`select id from app.vacancy where id = ${vacancy.vacancyId} for update`,
      async (tx) => {
        await tx`update app.vacancy set status = 'ON_HOLD', version = version + 1 where id = ${vacancy.vacancyId}`;
      },
      () => outcomeOf(pass(head(world), app.id)),
    );
    expect(outcome).toMatchObject({ status: 409, code: 'VACANCY_ON_HOLD' });
    expect((await rowOf(app.id)).stage).toBe('TL_INTERVIEW');
  });

  it('serialises results with a vacancy hold: «Not pass» always lands, «Pass» only before the hold', async () => {
    const world = await committedWorld();
    for (let round = 0; round < ROUNDS; round++) {
      const vacancy = await teamLeadVacancy(world);
      const passed = await placeAt(world, vacancy, 'TL_INTERVIEW');
      const rejected = await placeAt(world, vacancy, 'TL_INTERVIEW');
      const hold = () =>
        changeVacancyStatus(head(world), vacancy.vacancyId, {
          action: 'HOLD',
          expectedVersion: 1,
        });
      const [held, one, two] = await Promise.allSettled([
        hold(),
        pass(owner(world), passed.id),
        notPass(owner(world), rejected.id),
      ]);
      expect(held.status).toBe('fulfilled');
      expect(two.status).toBe('fulfilled');
      expect((await rowOf(rejected.id)).stage).toBe('REJECTED');
      if (one.status === 'rejected')
        expect(one.reason).toMatchObject({ code: 'VACANCY_ON_HOLD' });
      expect((await rowOf(passed.id)).stage).toBe(
        one.status === 'fulfilled' ? 'POLYGRAPH' : 'TL_INTERVIEW',
      );
      await recounted(vacancy.vacancyId);
    }
  });

  it('refuses a delete confirmed before the interview while the result is recorded', async () => {
    const world = await committedWorld();
    const signed = await signIn(provider, world.headId);
    for (let round = 0; round < ROUNDS; round++) {
      const { vacancy, app, remove } = await confirmedDelete(
        world,
        signed,
        'TL_INTERVIEW',
      );
      const writes = [remove, () => pass(owner(world), app.id)];
      if (round % 2 === 1) writes.reverse();
      const results = await Promise.allSettled(writes.map((write) => write()));
      expect(
        results.filter(({ status }) => status === 'fulfilled'),
      ).toHaveLength(1);
      expect(JSON.stringify(results)).not.toContain('40P01');
      expect((await vacancyOf(vacancy.vacancyId)).deletedAt).toBeNull();
      expect((await rowOf(app.id)).stage).toBe('POLYGRAPH');
    }
  });
});

describe('scheduling against a vacancy delete [PIPE-08, ADR-025 §8]', () => {
  it('makes a delete wait for an open scheduling and then refuses it', async () => {
    const world = await committedWorld();
    const signed = await signIn(provider, world.headId);
    const { vacancy, app, remove } = await confirmedDelete(
      world,
      signed,
      'SUBMITTED_TO_TL',
    );
    const { first, second } = await whileHeld(
      (db) => schedule(head(world, db as typeof runtimeDb), app.id),
      remove,
    );
    expect(first.status).toBe('fulfilled');
    expect(second).toMatchObject({
      status: 'rejected',
      reason: { status: 409 },
    });
    expect((await vacancyOf(vacancy.vacancyId)).deletedAt).toBeNull();
    expect((await rowOf(app.id)).stage).toBe('TL_INTERVIEW');
    expect(await interviewOf(app.id)).toMatchObject({ status: 'SCHEDULED' });
  });

  it('never lets the delete win over a scheduling in either start order', async () => {
    const world = await committedWorld();
    const signed = await signIn(provider, world.headId);
    for (let round = 0; round < ROUNDS; round++) {
      const { vacancy, app, remove } = await confirmedDelete(
        world,
        signed,
        'SUBMITTED_TO_TL',
      );
      const writes = [remove, () => schedule(owner(world), app.id)];
      if (round % 2 === 1) writes.reverse();
      const results = await Promise.allSettled(writes.map((write) => write()));
      expect(
        results.filter(({ status }) => status === 'fulfilled'),
      ).toHaveLength(1);
      expect(JSON.stringify(results)).not.toContain('40P01');
      expect((await vacancyOf(vacancy.vacancyId)).deletedAt).toBeNull();
      expect((await rowOf(app.id)).stage).toBe('TL_INTERVIEW');
      await recounted(vacancy.vacancyId);
    }
  });
});

const attemptsOf = (id: string) =>
  adminDb
    .select({
      attemptNo: schema.polygraph.attemptNo,
      status: schema.polygraph.status,
      createdAt: schema.polygraph.createdAt,
    })
    .from(schema.polygraph)
    .where(eq(schema.polygraph.applicationId, id))
    .orderBy(asc(schema.polygraph.attemptNo));
const firstAttempt = { attemptNo: 1, status: 'UNASSIGNED', createdAt: now };

describe('polygraph attempt on «Pass» [POLY-01, ADR-028 §4]', () => {
  it('creates one attempt when «Pass» is pressed twice at once', async () => {
    const world = await committedWorld();
    const vacancy = await teamLeadVacancy(world);
    for (let round = 0; round < ROUNDS; round++) {
      const app = await placeAt(world, vacancy, 'TL_INTERVIEW');
      await oneWinner(
        () => pass(head(world), app.id),
        () => pass(head(world), app.id),
        false,
      );
      expect(await attemptsOf(app.id)).toEqual([firstAttempt]);
    }
  });

  it('creates one attempt when one request is sent twice with one key', async () => {
    const world = await committedWorld();
    const vacancy = await teamLeadVacancy(world);
    const app = await placeAt(world, vacancy, 'TL_INTERVIEW');
    const key = randomUUID();
    const send = () =>
      passTlInterview(
        head(world),
        app.id,
        { expectedVersion: 1, feedback: FEEDBACK },
        key,
      );
    await Promise.all([send(), send()]);
    expect(await attemptsOf(app.id)).toEqual([firstAttempt]);
  });

  it.each([
    ['keeps an open attempt', 'UNASSIGNED', ['UNASSIGNED']],
    ['adds the next number', 'CANCELLED', ['CANCELLED', 'UNASSIGNED']],
  ] as const)(
    '%s when the application comes to «Polygraph» again',
    async (_name, status, expected) => {
      const world = await committedWorld();
      const vacancy = await teamLeadVacancy(world);
      const app = await placeAt(world, vacancy, 'TL_INTERVIEW');
      await adminDb
        .insert(schema.polygraph)
        .values({ applicationId: app.id, attemptNo: 1, status });
      await pass(head(world), app.id);
      const attempts = await attemptsOf(app.id);
      expect(attempts.map((a) => a.status)).toEqual(expected);
      expect(attempts.map((a) => a.attemptNo)).toEqual(
        expected.map((_, i) => i + 1),
      );
    },
  );
});
