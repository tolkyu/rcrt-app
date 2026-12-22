import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import * as schema from '../../server/db/schema';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import {
  startScreening,
  submitToTeamLead,
} from '../../server/services/application-transition-screening';
import {
  admin,
  adminDb,
  closeCommitted,
  commitMergeMove,
  committedWorld,
  contextFor,
  now,
  runtime,
  runtimeDb,
} from '../support/committed-world';
import { createLockRace } from '../support/lock-race';

afterAll(closeCommitted);

const raceWithLock = createLockRace(admin, runtime);
const MEET = 'https://meet.google.com/abc-defg-hij';
const SCHEDULED = '2026-11-17T10:00:00+02:00';

type World = Awaited<ReturnType<typeof committedWorld>>;
const owner = (world: World) => contextFor(world.recruiterId, world.verticalId);
const head = (world: World) =>
  contextFor(world.headId, world.verticalId, runtimeDb, 'HEAD_RECRUITER');

const start = (ctx: ReturnType<typeof owner>, id: string, key = randomUUID()) =>
  startScreening(ctx, id, { expectedVersion: 1, scheduledAt: SCHEDULED }, key);
const submitBody = {
  expectedVersion: 2,
  meetUrl: MEET,
  screeningNotes: 'Нотатки скринінгу',
  tlSummary: 'Підсумок для тімліда',
};

const counters = async (vacancyId: string) =>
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
  const before = await counters(vacancyId);
  await recountStageCounts(adminDb);
  expect(await counters(vacancyId)).toEqual(before);
  return before;
};

const interviewsOf = (applicationId: string) =>
  adminDb
    .select()
    .from(schema.interview)
    .where(eq(schema.interview.applicationId, applicationId));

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

describe('start-screening and submit-to-tl on separate connections [PIPE-01, ADR-024 §5.2, §14]', () => {
  it('lets one of two simultaneous starts win, answers the other 409 STALE_STATE, and keeps one interview, one counter step', async () => {
    const world = await committedWorld();
    const vacancyId = await world.addVacancy();
    for (let round = 0; round < 4; round++) {
      const app = await world.addApplication(
        await world.addCandidate(),
        vacancyId,
      );
      const results = await Promise.allSettled([
        start(owner(world), app.id),
        start(head(world), app.id),
      ]);
      expect(
        results.filter(({ status }) => status === 'fulfilled'),
      ).toHaveLength(1);
      const lost = results.find(({ status }) => status === 'rejected');
      expect(lost).toMatchObject({
        reason: { status: 409, code: 'STALE_STATE' },
      });
      expect(await interviewsOf(app.id)).toHaveLength(1);
      const events = await adminDb
        .select({ type: schema.entityEvent.type })
        .from(schema.entityEvent)
        .where(eq(schema.entityEvent.applicationId, app.id));
      expect(events).toHaveLength(2);
    }
    expect(await recounted(vacancyId)).toEqual({ IN_WORK: 4 });
  });

  it('lets one of two simultaneous submits win with one completed interview and one event pair', async () => {
    const world = await committedWorld();
    const { vacancyId } = await teamLeadVacancy(world);
    for (let round = 0; round < 3; round++) {
      const app = await world.addApplication(
        await world.addCandidate(),
        vacancyId,
      );
      await start(owner(world), app.id);
      const results = await Promise.allSettled([
        submitToTeamLead(owner(world), app.id, submitBody, randomUUID()),
        submitToTeamLead(head(world), app.id, submitBody, randomUUID()),
      ]);
      expect(
        results.filter(({ status }) => status === 'fulfilled'),
      ).toHaveLength(1);
      expect(results.find(({ status }) => status === 'rejected')).toMatchObject(
        { reason: { status: 409, code: 'STALE_STATE' } },
      );
      const rows = await interviewsOf(app.id);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ status: 'COMPLETED', meetUrl: MEET });
      const completed = await adminDb
        .select({ id: schema.entityEvent.id })
        .from(schema.entityEvent)
        .where(eq(schema.entityEvent.applicationId, app.id));
      expect(completed).toHaveLength(4);
    }
    expect(await recounted(vacancyId)).toEqual({ SUBMITTED_TO_TL: 3 });
  });

  it('turns two parallel starts with one Idempotency-Key into one write and an identical replay', async () => {
    const world = await committedWorld();
    const vacancyId = await world.addVacancy();
    for (let round = 0; round < 4; round++) {
      const app = await world.addApplication(
        await world.addCandidate(),
        vacancyId,
      );
      const key = randomUUID();
      const [a, b] = await Promise.all([
        start(owner(world), app.id, key),
        start(owner(world), app.id, key),
      ]);
      expect(b).toEqual(a);
      expect(await interviewsOf(app.id)).toHaveLength(1);
    }
    expect(await recounted(vacancyId)).toEqual({ IN_WORK: 4 });
  });

  it.each([1, 0] as const)(
    'answers 409 STALE_STATE when a merge commits between reading the candidate and locking it (version step %i)',
    async (versionStep) => {
      const world = await committedWorld();
      const vacancyId = await world.addVacancy();
      const loserId = await world.addCandidate();
      const winnerId = await world.addCandidate();
      const app = await world.addApplication(loserId, vacancyId);
      const outcome = await raceWithLock(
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
          start(owner(world), app.id).then(
            () => 'started',
            (error: unknown) => error,
          ),
        'for no key update',
      );
      expect(outcome).toMatchObject({ status: 409, code: 'STALE_STATE' });
      const [row] = await adminDb
        .select()
        .from(schema.application)
        .where(eq(schema.application.id, app.id));
      expect(row).toMatchObject({ stage: 'NEW', candidateId: winnerId });
      expect(await interviewsOf(app.id)).toHaveLength(0);
      expect(await counters(vacancyId)).toEqual({ NEW: 1 });
    },
  );

  it('answers 409 STALE_STATE when the application moves to another vacancy between reading and locking the vacancy [D152]', async () => {
    const world = await committedWorld();
    const [vacancyId, otherId] = [
      await world.addVacancy(),
      await world.addVacancy(),
    ];
    const app = await world.addApplication(
      await world.addCandidate(),
      vacancyId,
    );
    const outcome = await raceWithLock(
      (tx) => tx`select id from app.vacancy where id = ${vacancyId} for update`,
      async (tx) => {
        await tx`update app.application set vacancy_id = ${otherId}, version = version + 1 where id = ${app.id}`;
      },
      () =>
        start(owner(world), app.id).then(
          () => 'started',
          (error: unknown) => error,
        ),
      'for share',
    );
    expect(outcome).toMatchObject({ status: 409, code: 'STALE_STATE' });
    expect(await interviewsOf(app.id)).toHaveLength(0);
    const rows = await adminDb
      .select({ stage: schema.application.stage })
      .from(schema.application)
      .where(inArray(schema.application.id, [app.id]));
    expect(rows).toEqual([{ stage: 'NEW' }]);
  });
});
