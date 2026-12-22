import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { createApplication } from '../../server/services/application-create';
import {
  finalizeDueHandover,
  finalizeHandover,
  systemContextOf,
} from '../../server/services/application-handover';
import { declineByTeamLead } from '../../server/services/application-tl-decision';
import { undoApplicationClose } from '../../server/services/application-undo';
import {
  adminDb,
  closeCommitted,
  committedWorld,
  contextFor,
  now,
  runtimeDb,
} from '../support/committed-world';

afterAll(closeCommitted);

const MEET = 'https://meet.google.com/abc-defg-hij';
const at = (ms: number) => new Date(now.getTime() + ms);

type World = Awaited<ReturnType<typeof committedWorld>>;
type Vacancy = Awaited<ReturnType<typeof teamLeadVacancy>>;

const owner = (world: World, when: Date = now) => ({
  ...contextFor(world.recruiterId, world.verticalId),
  clock: { now: () => when },
});
const head = (world: World, when: Date = now) => ({
  ...contextFor(world.headId, world.verticalId, runtimeDb, 'HEAD_RECRUITER'),
  clock: { now: () => when },
});
const teamLead = (
  world: World,
  vacancy: Vacancy,
  when: Date = now,
): RequestContext => ({
  ...contextFor(world.recruiterId, world.verticalId),
  auth: buildAuthContext({
    userId: vacancy.teamLeadId as UserId,
    roles: [{ role: 'TEAM_LEAD', verticalId: world.verticalId as never }],
    aal: 'aal1',
    timezone: 'Europe/Kyiv',
  }),
  clock: { now: () => when },
});

const decline = (ctx: RequestContext, id: string, expectedVersion = 1) =>
  declineByTeamLead(
    ctx,
    id,
    { expectedVersion, reasonCode: 'TL_DECLINED_PROFILE' },
    randomUUID(),
  );
const undo = (ctx: RequestContext, id: string, expectedVersion = 2) =>
  undoApplicationClose(ctx, id, { expectedVersion }, randomUUID());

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

async function placeDeclined(
  world: World,
  vacancy: Vacancy,
  candidateId?: string,
) {
  const app = await world.addApplication(
    candidateId ?? (await world.addCandidate()),
    vacancy.vacancyId,
  );
  await adminDb
    .update(schema.application)
    .set({
      stage: 'SUBMITTED_TO_TL',
      maxStageReached: 3,
      teamLeadId: vacancy.teamLeadId,
      tlDecision: 'PENDING',
      submittedAt: now,
      tlRemindOn: '2026-11-18',
      tlEscalateOn: '2026-11-20',
    })
    .where(eq(schema.application.id, app.id));
  await adminDb.insert(schema.interview).values({
    applicationId: app.id,
    kind: 'SCREENING',
    status: 'COMPLETED',
    meetUrl: MEET,
    scheduledAt: now,
    interviewerId: world.recruiterId,
    createdBy: world.recruiterId,
    completedAt: now,
  });
  await recountStageCounts(adminDb);
  await decline(teamLead(world, vacancy), app.id);
  return app;
}

const rowOf = async (id: string) =>
  (
    await adminDb
      .select()
      .from(schema.application)
      .where(eq(schema.application.id, id))
  )[0]!;

const eventsOf = (id: string) =>
  adminDb
    .select()
    .from(schema.entityEvent)
    .where(eq(schema.entityEvent.applicationId, id))
    .orderBy(asc(schema.entityEvent.id));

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

const typed = (type: string, events: { type: string }[]) =>
  events.filter((event) => event.type === type).length;

describe('undo of a Team Lead decline on separate connections [PIPE-05, ADR-024 §5.6, §6]', () => {
  it('keeps one winner for two parallel undos and counters equal to a recount', async () => {
    const world = await committedWorld();
    const vacancy = await teamLeadVacancy(world);
    for (let round = 0; round < 4; round++) {
      const app = await placeDeclined(world, vacancy);
      const results = await Promise.allSettled([
        undo(teamLead(world, vacancy, at(2000)), app.id),
        undo(head(world, at(2000)), app.id),
      ]);
      expect(
        results.filter(({ status }) => status === 'fulfilled'),
      ).toHaveLength(1);
      const lost = results.find(({ status }) => status === 'rejected');
      expect([403, 409]).toContain(
        (lost as PromiseRejectedResult).reason.status,
      );
      expect(await rowOf(app.id)).toMatchObject({
        stage: 'SUBMITTED_TO_TL',
        version: 3,
      });
      expect(typed('application.stage_changed', await eventsOf(app.id))).toBe(
        2,
      );
    }
    expect(await recounted(vacancy.vacancyId)).toEqual({ SUBMITTED_TO_TL: 4 });
  });

  it('turns an undo against a second decline with the old version into one reopen and a refused decline', async () => {
    const world = await committedWorld();
    const vacancy = await teamLeadVacancy(world);
    for (let round = 0; round < 3; round++) {
      const app = await placeDeclined(world, vacancy);
      const results = await Promise.allSettled([
        undo(teamLead(world, vacancy, at(2000)), app.id),
        decline(head(world, at(2000)), app.id, 2),
      ]);
      expect(results[0]!.status).toBe('fulfilled');
      expect(results[1]).toMatchObject({
        status: 'rejected',
        reason: { status: 409 },
      });
      expect(await rowOf(app.id)).toMatchObject({
        stage: 'SUBMITTED_TO_TL',
        version: 3,
        handoverDueAt: null,
      });
    }
    expect(await recounted(vacancy.vacancyId)).toEqual({ SUBMITTED_TO_TL: 3 });
  });

  it('lets undo and a new application for the same position produce exactly one active application', async () => {
    const world = await committedWorld();
    const vacancy = await teamLeadVacancy(world);
    const other = await world.addVacancy();
    for (let round = 0; round < 6; round++) {
      const candidateId = await world.addCandidate();
      const app = await placeDeclined(world, vacancy, candidateId);
      const pair = [
        () => undo(teamLead(world, vacancy, at(2000)), app.id),
        () =>
          createApplication(
            owner(world, at(2000)),
            { candidateId, vacancyId: other },
            randomUUID(),
          ),
      ];
      const results = await Promise.allSettled(
        round % 2 === 0
          ? pair.map((run) => run())
          : pair.reverse().map((run) => run()),
      );
      const lost = results.filter(({ status }) => status === 'rejected');
      expect(lost).toHaveLength(1);
      expect((lost[0] as PromiseRejectedResult).reason).toMatchObject({
        status: 409,
        code: 'ACTIVE_APPLICATION_IN_GROUP',
      });
      const rows = await adminDb
        .select()
        .from(schema.application)
        .where(eq(schema.application.candidateId, candidateId));
      expect(
        rows.filter(
          ({ stage }) => stage !== 'REJECTED' && stage !== 'WITHDRAWN',
        ),
      ).toHaveLength(1);
    }
    await recounted(vacancy.vacancyId);
    await recounted(other);
  });

  it('never deadlocks against finalize and the cron, and revokes exactly the hand-overs it cancels', async () => {
    const world = await committedWorld();
    const vacancy = await teamLeadVacancy(world);
    for (let round = 0; round < 6; round++) {
      const app = await placeDeclined(world, vacancy);
      const later = at(6000);
      const reader = owner(world, later);
      const results = await Promise.allSettled([
        undo(teamLead(world, vacancy, at(6500)), app.id),
        finalizeHandover(reader, app.id),
        finalizeDueHandover(systemContextOf(reader, runtimeDb), app.id),
        finalizeDueHandover(systemContextOf(reader, runtimeDb), app.id),
      ]);
      for (const result of results)
        if (result.status === 'rejected')
          expect(JSON.stringify(result.reason)).not.toMatch(/deadlock|40P01/);
      expect(results[0]!.status).toBe('fulfilled');
      const row = await rowOf(app.id);
      expect(row).toMatchObject({
        stage: 'SUBMITTED_TO_TL',
        handoverAt: null,
        handoverDueAt: null,
      });
      const events = await eventsOf(app.id);
      expect(typed('application.handed_over', events)).toBe(
        typed('application.handover_revoked', events),
      );
      expect(typed('application.handed_over', events)).toBeLessThanOrEqual(1);
    }
    expect(await recounted(vacancy.vacancyId)).toEqual({ SUBMITTED_TO_TL: 6 });
  });
});
