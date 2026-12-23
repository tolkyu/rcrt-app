import { randomUUID } from 'node:crypto';
import { asc, eq, sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import * as schema from '../../server/db/schema';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import {
  rejectApplication,
  withdrawApplication,
} from '../../server/services/application-close';
import { moveApplicationBack } from '../../server/services/application-move-back';
import { submitToTeamLead } from '../../server/services/application-transition-screening';
import {
  admin,
  adminDb,
  closeCommitted,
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
const COMMENT = 'Потрібне уточнення';

type World = Awaited<ReturnType<typeof committedWorld>>;
const owner = (world: World) => contextFor(world.recruiterId, world.verticalId);
const head = (world: World) =>
  contextFor(world.headId, world.verticalId, runtimeDb, 'HEAD_RECRUITER');

const reject = (ctx: ReturnType<typeof owner>, id: string) =>
  rejectApplication(
    ctx,
    id,
    { expectedVersion: 1, reasonCode: 'DUPLICATE' },
    randomUUID(),
  );
const withdraw = (ctx: ReturnType<typeof owner>, id: string) =>
  withdrawApplication(ctx, id, { expectedVersion: 1 }, randomUUID());
const moveBack = (
  ctx: ReturnType<typeof owner>,
  id: string,
  key = randomUUID(),
) =>
  moveApplicationBack(ctx, id, { expectedVersion: 1, comment: COMMENT }, key);
const submit = (ctx: ReturnType<typeof owner>, id: string) =>
  submitToTeamLead(
    ctx,
    id,
    {
      expectedVersion: 1,
      screeningNotes: 'Нотатки скринінгу',
      tlSummary: 'Підсумок для тімліда',
    },
    randomUUID(),
  );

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

async function placeAt(
  world: World,
  vacancy: { vacancyId: string; teamLeadId: string },
  stage: 'IN_WORK' | 'SUBMITTED_TO_TL',
) {
  const app = await world.addApplication(
    await world.addCandidate(),
    vacancy.vacancyId,
  );
  const submitted = stage === 'SUBMITTED_TO_TL';
  await adminDb
    .update(schema.application)
    .set({
      stage,
      maxStageReached: submitted ? 3 : 2,
      ...(submitted
        ? {
            teamLeadId: vacancy.teamLeadId,
            tlDecision: 'PENDING' as const,
            submittedAt: now,
            tlRemindOn: '2026-11-18',
            tlEscalateOn: '2026-11-20',
          }
        : {}),
    })
    .where(eq(schema.application.id, app.id));
  await adminDb.insert(schema.interview).values({
    applicationId: app.id,
    kind: 'SCREENING',
    status: submitted ? 'COMPLETED' : 'SCHEDULED',
    meetUrl: MEET,
    scheduledAt: now,
    interviewerId: world.recruiterId,
    createdBy: world.recruiterId,
    completedAt: submitted ? now : null,
  });
  await recountStageCounts(adminDb);
  return app;
}

const interviewsOf = (applicationId: string) =>
  adminDb
    .select()
    .from(schema.interview)
    .where(eq(schema.interview.applicationId, applicationId))
    .orderBy(asc(schema.interview.createdAt));

const rowOf = async (applicationId: string) =>
  (
    await adminDb
      .select()
      .from(schema.application)
      .where(eq(schema.application.id, applicationId))
  )[0]!;

const stageEvents = async (applicationId: string) =>
  adminDb
    .select({ id: schema.entityEvent.id })
    .from(schema.entityEvent)
    .where(
      sql`${schema.entityEvent.applicationId} = ${applicationId} and ${schema.entityEvent.type} = 'application.stage_changed'`,
    );

describe('reject, withdraw and move back on separate connections [PIPE-02, PIPE-06, ADR-024 §5.2, §14]', () => {
  it('lets one of a reject and a submit at IN_WORK win and answers the loser 409 STALE_STATE, with interview and counters matching the winner', async () => {
    const world = await committedWorld();
    const vacancy = await teamLeadVacancy(world);
    for (let round = 0; round < 4; round++) {
      const app = await placeAt(world, vacancy, 'IN_WORK');
      const results = await Promise.allSettled([
        reject(owner(world), app.id),
        submit(head(world), app.id),
      ]);
      expect(
        results.filter(({ status }) => status === 'fulfilled'),
      ).toHaveLength(1);
      expect(results.find(({ status }) => status === 'rejected')).toMatchObject(
        { reason: { status: 409, code: 'STALE_STATE' } },
      );
      const row = await rowOf(app.id);
      const [interview] = await interviewsOf(app.id);
      if (row.stage === 'REJECTED')
        expect(interview).toMatchObject({ status: 'CANCELLED' });
      else {
        expect(row.stage).toBe('SUBMITTED_TO_TL');
        expect(interview).toMatchObject({ status: 'COMPLETED' });
      }
      expect(row.version).toBe(2);
      expect(await stageEvents(app.id)).toHaveLength(1);
    }
    const totals = await recounted(vacancy.vacancyId);
    expect((totals.REJECTED ?? 0) + (totals.SUBMITTED_TO_TL ?? 0)).toBe(4);
  });

  it('lets one of a reject and a withdraw at SUBMITTED_TO_TL win with one event and one counter step', async () => {
    const world = await committedWorld();
    const vacancy = await teamLeadVacancy(world);
    for (let round = 0; round < 4; round++) {
      const app = await placeAt(world, vacancy, 'SUBMITTED_TO_TL');
      const results = await Promise.allSettled([
        reject(owner(world), app.id),
        withdraw(head(world), app.id),
      ]);
      expect(
        results.filter(({ status }) => status === 'fulfilled'),
      ).toHaveLength(1);
      expect(results.find(({ status }) => status === 'rejected')).toMatchObject(
        { reason: { status: 409, code: 'STALE_STATE' } },
      );
      const row = await rowOf(app.id);
      expect(row).toMatchObject({
        closedFromStage: 'SUBMITTED_TO_TL',
        version: 2,
      });
      expect(await stageEvents(app.id)).toHaveLength(1);
      expect((await interviewsOf(app.id))[0]).toMatchObject({
        status: 'COMPLETED',
      });
    }
    const totals = await recounted(vacancy.vacancyId);
    expect(totals.SUBMITTED_TO_TL ?? 0).toBe(0);
    expect((totals.REJECTED ?? 0) + (totals.WITHDRAWN ?? 0)).toBe(4);
  });

  it('lets one of a move back and a reject win; the state, interview and counters follow the winner', async () => {
    const world = await committedWorld();
    const vacancy = await teamLeadVacancy(world);
    for (let round = 0; round < 4; round++) {
      const app = await placeAt(world, vacancy, 'SUBMITTED_TO_TL');
      const results = await Promise.allSettled([
        moveBack(head(world), app.id),
        reject(owner(world), app.id),
      ]);
      expect(
        results.filter(({ status }) => status === 'fulfilled'),
      ).toHaveLength(1);
      expect(results.find(({ status }) => status === 'rejected')).toMatchObject(
        { reason: { status: 409, code: 'STALE_STATE' } },
      );
      const row = await rowOf(app.id);
      const [interview] = await interviewsOf(app.id);
      if (row.stage === 'IN_WORK') {
        expect(row).toMatchObject({
          tlDecision: null,
          tlRemindOn: null,
          maxStageReached: 2,
        });
        expect(interview).toMatchObject({ status: 'SCHEDULED' });
      } else {
        expect(row).toMatchObject({
          stage: 'REJECTED',
          tlDecision: 'PENDING',
          maxStageReached: 3,
        });
        expect(interview).toMatchObject({ status: 'COMPLETED' });
      }
      expect(await stageEvents(app.id)).toHaveLength(1);
    }
    const totals = await recounted(vacancy.vacancyId);
    expect((totals.IN_WORK ?? 0) + (totals.REJECTED ?? 0)).toBe(4);
  });

  it('answers a move back that waits behind a committed decline-like close 409 STALE_STATE and leaves the closed row, interview and counters alone', async () => {
    const world = await committedWorld();
    const vacancy = await teamLeadVacancy(world);
    const app = await placeAt(world, vacancy, 'SUBMITTED_TO_TL');
    const outcome = await raceWithLock(
      (tx) =>
        tx`select id from app.application where id = ${app.id} for update`,
      async (tx) => {
        await tx`update app.application set stage = 'REJECTED', closed_at = now(), closed_reason_code = 'TL_DECLINED_PROFILE', closed_from_stage = 'SUBMITTED_TO_TL', tl_rejected_at = now(), handover_due_at = now(), version = version + 1 where id = ${app.id}`;
        await tx`update app.vacancy_stage_count set count = count - 1 where vacancy_id = ${vacancy.vacancyId} and stage = 'SUBMITTED_TO_TL'`;
        await tx`insert into app.vacancy_stage_count (vacancy_id, stage, count) values (${vacancy.vacancyId}, 'REJECTED', 1) on conflict (vacancy_id, stage) do update set count = vacancy_stage_count.count + 1`;
      },
      () =>
        moveBack(head(world), app.id).then(
          () => 'moved',
          (error: unknown) => error,
        ),
      'select "id"',
    );
    expect(outcome).toMatchObject({ status: 409, code: 'STALE_STATE' });
    expect(await rowOf(app.id)).toMatchObject({
      stage: 'REJECTED',
      version: 2,
      tlDecision: 'PENDING',
      maxStageReached: 3,
    });
    expect((await interviewsOf(app.id))[0]).toMatchObject({
      status: 'COMPLETED',
    });
    expect(await stageEvents(app.id)).toHaveLength(0);
    expect(await recounted(vacancy.vacancyId)).toEqual({ REJECTED: 1 });
  });

  it('turns two parallel move backs with one Idempotency-Key into one write and an identical replay', async () => {
    const world = await committedWorld();
    const vacancy = await teamLeadVacancy(world);
    for (let round = 0; round < 3; round++) {
      const app = await placeAt(world, vacancy, 'SUBMITTED_TO_TL');
      const key = randomUUID();
      const [a, b] = await Promise.all([
        moveBack(head(world), app.id, key),
        moveBack(head(world), app.id, key),
      ]);
      expect(b).toEqual(a);
      expect(await stageEvents(app.id)).toHaveLength(1);
      expect((await interviewsOf(app.id))[0]).toMatchObject({
        status: 'SCHEDULED',
      });
    }
    expect(await recounted(vacancy.vacancyId)).toEqual({ IN_WORK: 3 });
  });
});
