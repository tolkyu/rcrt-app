import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { withdrawApplication } from '../../server/services/application-close';
import {
  finalizeDueHandover,
  finalizeHandover,
  systemContextOf,
} from '../../server/services/application-handover';
import {
  acceptByTeamLead,
  declineByTeamLead,
} from '../../server/services/application-tl-decision';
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

const decline = (ctx: RequestContext, id: string, key = randomUUID()) =>
  declineByTeamLead(
    ctx,
    id,
    { expectedVersion: 1, reasonCode: 'TL_DECLINED_PROFILE' },
    key,
  );
const accept = (ctx: RequestContext, id: string, key = randomUUID()) =>
  acceptByTeamLead(ctx, id, { expectedVersion: 1 }, key);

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

async function placeSubmitted(world: World, vacancy: Vacancy) {
  const app = await world.addApplication(
    await world.addCandidate(),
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

const loser = (results: PromiseSettledResult<unknown>[]) =>
  results.find(({ status }) => status === 'rejected');

describe('Team Lead decisions on separate connections [PIPE-07, PIPE-08, ADR-024 §5.2, §6, §14]', () => {
  it('lets one of an accept and a decline win and answers the loser 409 STALE_STATE, with counters equal to a recount', async () => {
    const world = await committedWorld();
    const vacancy = await teamLeadVacancy(world);
    for (let round = 0; round < 4; round++) {
      const app = await placeSubmitted(world, vacancy);
      const results = await Promise.allSettled([
        accept(teamLead(world, vacancy), app.id),
        decline(head(world), app.id),
      ]);
      expect(
        results.filter(({ status }) => status === 'fulfilled'),
      ).toHaveLength(1);
      expect(loser(results)).toMatchObject({
        reason: { status: 409, code: 'STALE_STATE' },
      });
      const row = await rowOf(app.id);
      expect(row.version).toBe(2);
      const events = await eventsOf(app.id);
      expect(events).toHaveLength(1);
      if (row.stage === 'REJECTED') {
        expect(events[0]!.type).toBe('application.stage_changed');
        expect(row.handoverDueAt).toEqual(at(5000));
      } else {
        expect(events[0]!.type).toBe('application.tl_accepted');
        expect(row).toMatchObject({
          tlDecision: 'ACCEPTED',
          handoverDueAt: null,
        });
      }
    }
    const totals = await recounted(vacancy.vacancyId);
    expect((totals.REJECTED ?? 0) + (totals.SUBMITTED_TO_TL ?? 0)).toBe(4);
  });

  it('lets one of a decline and a withdraw win with one event, one counter step and a closed row that matches the winner', async () => {
    const world = await committedWorld();
    const vacancy = await teamLeadVacancy(world);
    for (let round = 0; round < 4; round++) {
      const app = await placeSubmitted(world, vacancy);
      const results = await Promise.allSettled([
        decline(teamLead(world, vacancy), app.id),
        withdrawApplication(
          owner(world),
          app.id,
          { expectedVersion: 1 },
          randomUUID(),
        ),
      ]);
      expect(
        results.filter(({ status }) => status === 'fulfilled'),
      ).toHaveLength(1);
      expect(loser(results)).toMatchObject({
        reason: { status: 409, code: 'STALE_STATE' },
      });
      const row = await rowOf(app.id);
      expect(row.version).toBe(2);
      expect(await eventsOf(app.id)).toHaveLength(1);
      if (row.stage === 'REJECTED') expect(row.handoverDueAt).not.toBeNull();
      else
        expect(row).toMatchObject({
          stage: 'WITHDRAWN',
          handoverDueAt: null,
          tlRejectedAt: null,
        });
    }
    const totals = await recounted(vacancy.vacancyId);
    expect((totals.REJECTED ?? 0) + (totals.WITHDRAWN ?? 0)).toBe(4);
  });

  it('turns two parallel declines with one Idempotency-Key into one write and an identical replay', async () => {
    const world = await committedWorld();
    const vacancy = await teamLeadVacancy(world);
    for (let round = 0; round < 3; round++) {
      const app = await placeSubmitted(world, vacancy);
      const key = randomUUID();
      const ctx = teamLead(world, vacancy);
      const [a, b] = await Promise.all([
        decline(ctx, app.id, key),
        decline(ctx, app.id, key),
      ]);
      expect(b).toEqual(a);
      expect(await eventsOf(app.id)).toHaveLength(1);
    }
    expect(await recounted(vacancy.vacancyId)).toEqual({ REJECTED: 3 });
  });

  it('writes one hand-over event when route calls and cron calls overlap', async () => {
    const world = await committedWorld();
    const vacancy = await teamLeadVacancy(world);
    for (let round = 0; round < 3; round++) {
      const app = await placeSubmitted(world, vacancy);
      await decline(teamLead(world, vacancy), app.id);
      const later = at(10_000);
      const reader = owner(world, later);
      await Promise.all([
        finalizeHandover(reader, app.id),
        finalizeHandover(head(world, later), app.id),
        finalizeDueHandover(systemContextOf(reader, runtimeDb), app.id),
        finalizeDueHandover(systemContextOf(reader, runtimeDb), app.id),
      ]);
      const handed = (await eventsOf(app.id)).filter(
        ({ type }) => type === 'application.handed_over',
      );
      expect(handed).toHaveLength(1);
      expect((await rowOf(app.id)).handoverAt).toEqual(later);
      expect((await rowOf(app.id)).version).toBe(2);
    }
  });

  it('answers a finalize that waits behind a committed undo and second decline with a no-op for the old window', async () => {
    const world = await committedWorld();
    const vacancy = await teamLeadVacancy(world);
    const app = await placeSubmitted(world, vacancy);
    await decline(teamLead(world, vacancy), app.id);
    const secondDue = at(20_000);
    await raceWithLock(
      (tx) =>
        tx`select id from app.application where id = ${app.id} for update`,
      async (tx) => {
        await tx`update app.application set handover_due_at = ${secondDue.toISOString()}::timestamptz, handover_at = null, version = version + 2 where id = ${app.id}`;
      },
      () => finalizeHandover(owner(world, at(10_000)), app.id),
      'for update',
    );
    const row = await rowOf(app.id);
    expect(row).toMatchObject({
      stage: 'REJECTED',
      handoverAt: null,
      version: 4,
    });
    expect(row.handoverDueAt).toEqual(secondDue);
    expect(
      (await eventsOf(app.id)).filter(
        ({ type }) => type === 'application.handed_over',
      ),
    ).toHaveLength(0);
    await finalizeHandover(owner(world, at(20_000)), app.id);
    expect((await rowOf(app.id)).handoverAt).toEqual(at(20_000));
  });

  it('makes a finalize that waits behind a committed undo a no-op for the reopened application', async () => {
    const world = await committedWorld();
    const vacancy = await teamLeadVacancy(world);
    const app = await placeSubmitted(world, vacancy);
    await decline(teamLead(world, vacancy), app.id);
    await raceWithLock(
      (tx) =>
        tx`select id from app.application where id = ${app.id} for update`,
      async (tx) => {
        await tx`update app.application set stage = 'SUBMITTED_TO_TL', closed_at = null, closed_by = null, closed_reason_code = null, closed_from_stage = null, tl_rejected_at = null, tl_decided_at = null, tl_decided_by = null, handover_due_at = null, version = version + 1 where id = ${app.id}`;
        await tx`update app.vacancy_stage_count set count = count - 1 where vacancy_id = ${vacancy.vacancyId} and stage = 'REJECTED'`;
        await tx`update app.vacancy_stage_count set count = count + 1 where vacancy_id = ${vacancy.vacancyId} and stage = 'SUBMITTED_TO_TL'`;
      },
      () => finalizeHandover(owner(world, at(10_000)), app.id),
      'for update',
    );
    expect(await rowOf(app.id)).toMatchObject({
      stage: 'SUBMITTED_TO_TL',
      handoverAt: null,
    });
    expect(
      (await eventsOf(app.id)).filter(
        ({ type }) => type === 'application.handed_over',
      ),
    ).toHaveLength(0);
    expect(await recounted(vacancy.vacancyId)).toEqual({ SUBMITTED_TO_TL: 1 });
  });

  it('never deadlocks against submit, decline, a vacancy Team Lead change and a merge-style candidate lock', async () => {
    const world = await committedWorld();
    const vacancy = await teamLeadVacancy(world);
    for (let round = 0; round < 5; round++) {
      const closed = await placeSubmitted(world, vacancy);
      await decline(teamLead(world, vacancy), closed.id);
      const other = await placeSubmitted(world, vacancy);
      const inWork = await world.addApplication(
        await world.addCandidate(),
        vacancy.vacancyId,
      );
      await adminDb
        .update(schema.application)
        .set({ stage: 'IN_WORK', maxStageReached: 2 })
        .where(eq(schema.application.id, inWork.id));
      await adminDb.insert(schema.interview).values({
        applicationId: inWork.id,
        kind: 'SCREENING',
        status: 'SCHEDULED',
        meetUrl: MEET,
        scheduledAt: now,
        interviewerId: world.recruiterId,
        createdBy: world.recruiterId,
      });
      await recountStageCounts(adminDb);
      const later = at(10_000);
      const results = await Promise.allSettled([
        finalizeHandover(owner(world, later), closed.id),
        finalizeDueHandover(
          systemContextOf(owner(world, later), runtimeDb),
          closed.id,
        ),
        decline(teamLead(world, vacancy, later), other.id),
        submitToTeamLead(
          owner(world, later),
          inWork.id,
          {
            expectedVersion: 1,
            screeningNotes: 'Нотатки',
            tlSummary: 'Підсумок',
          },
          randomUUID(),
        ),
        runtime.begin(async (tx) => {
          await tx`select id from app.vacancy where id = ${vacancy.vacancyId} for no key update`;
          await tx`select id from app.application where vacancy_id = ${vacancy.vacancyId} order by id for update`;
        }),
        runtime.begin(async (tx) => {
          await tx`select id from app.candidate where id = ${closed.candidateId} for no key update`;
          await tx`select id from app.application where candidate_id = ${closed.candidateId} order by id for update`;
        }),
      ]);
      for (const result of results)
        if (result.status === 'rejected')
          expect(JSON.stringify(result.reason)).not.toMatch(/deadlock|40P01/);
      expect(
        results.slice(0, 2).every(({ status }) => status === 'fulfilled'),
      ).toBe(true);
      expect(
        (await eventsOf(closed.id)).filter(
          ({ type }) => type === 'application.handed_over',
        ),
      ).toHaveLength(1);
    }
    await recounted(vacancy.vacancyId);
  });
});
