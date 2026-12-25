import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { expect } from 'vitest';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { appendEvent } from '../../server/events';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import {
  finalizeDueHandover,
  systemContextOf,
} from '../../server/services/application-handover';
import { declineByTeamLead } from '../../server/services/application-tl-decision';
import {
  adminDb,
  committedWorld,
  contextFor,
  now,
  runtimeDb,
} from './committed-world';

export const MEET = 'https://meet.google.com/abc-defg-hij';
export const NOTES = 'Нотатки скринінгу для маршрутизації';
export const SUMMARY = 'Підсумок скринінгу для тімліда';
export const at = (ms: number) => new Date(now.getTime() + ms);
export const DUE = at(5000);

export type RoutingWorld = Awaited<ReturnType<typeof routingWorld>>;
export type RoutingVacancy = Awaited<
  ReturnType<RoutingWorld['teamLeadVacancy']>
>;

export async function addUser(
  role: 'TEAM_LEAD' | 'RECRUITER',
  verticalId: string,
) {
  const id = randomUUID();
  await adminDb.insert(schema.appUser).values({
    id,
    authUserId: randomUUID(),
    email: `${id}@fixture.test`,
    fullName: `Маршрут ${role}`,
    activatedAt: now,
  });
  await adminDb
    .insert(schema.userRole)
    .values({ userId: id, role, verticalId });
  return id;
}

export async function routingWorld() {
  const base = await committedWorld();

  const teamLeadVacancy = async (
    priority: number | null,
    extra: Partial<typeof schema.vacancy.$inferInsert> = {},
    teamLeadId?: string,
  ) => {
    const leadId = teamLeadId ?? (await addUser('TEAM_LEAD', base.verticalId));
    if (priority !== null && !teamLeadId)
      await adminDb.insert(schema.teamLeadPriority).values({
        verticalId: base.verticalId,
        userId: leadId,
        priority,
      });
    const vacancyId = randomUUID();
    await adminDb.insert(schema.vacancy).values({
      id: vacancyId,
      title: 'Медіабаєр — Facebook',
      verticalId: base.verticalId,
      positionId: base.positionId,
      createdBy: base.headId,
      recruiterInitiated: true,
      teamLeadId: leadId,
      status: 'OPEN',
      openedAt: now,
      ...extra,
    });
    return { vacancyId, teamLeadId: leadId };
  };

  const pending = async (
    vacancy: { vacancyId: string; teamLeadId: string },
    options: {
      candidateId?: string;
      sourceType?: 'DIRECT' | 'POSITION';
      stage?: 'SUBMITTED_TO_TL' | 'TL_INTERVIEW';
    } = {},
  ) => {
    const app = await base.addApplication(
      options.candidateId ?? (await base.addCandidate()),
      vacancy.vacancyId,
    );
    const stage = options.stage ?? 'SUBMITTED_TO_TL';
    await adminDb
      .update(schema.application)
      .set({
        stage,
        createdAt: now,
        sourceType: options.sourceType ?? 'POSITION',
        maxStageReached: stage === 'TL_INTERVIEW' ? 4 : 3,
        teamLeadId: vacancy.teamLeadId,
        tlDecision: stage === 'TL_INTERVIEW' ? 'ACCEPTED' : 'PENDING',
        ...(stage === 'TL_INTERVIEW'
          ? { tlDecidedAt: now, tlDecidedBy: vacancy.teamLeadId }
          : {}),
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
      interviewerId: base.recruiterId,
      createdBy: base.recruiterId,
      completedAt: now,
    });
    if (stage === 'TL_INTERVIEW')
      await adminDb.insert(schema.interview).values({
        applicationId: app.id,
        kind: 'TL_INTERVIEW',
        status: 'SCHEDULED',
        meetUrl: MEET,
        scheduledAt: at(-3_600_000),
        durationMinutes: 30,
        interviewerId: vacancy.teamLeadId,
        createdBy: base.recruiterId,
      });
    await appendEvent(adminDb, contextFor(base.recruiterId, base.verticalId), {
      type: 'interview.completed',
      subjectType: 'application',
      subjectId: app.id,
      verticalId: base.verticalId,
      vacancyId: vacancy.vacancyId,
      candidateId: app.candidateId,
      applicationId: app.id,
      payload: { kind: 'SCREENING', interviewId: randomUUID() },
      pii: { screeningNotes: NOTES, tlSummary: SUMMARY },
    });
    await recountStageCounts(adminDb);
    return app;
  };

  return { ...base, teamLeadVacancy, pending };
}

export const teamLeadContext = (
  world: RoutingWorld,
  teamLeadId: string,
  when: Date = now,
): RequestContext => ({
  ...contextFor(world.recruiterId, world.verticalId),
  auth: buildAuthContext({
    userId: teamLeadId as UserId,
    roles: [{ role: 'TEAM_LEAD', verticalId: world.verticalId as never }],
    aal: 'aal1',
    timezone: 'Europe/Kyiv',
  }),
  clock: { now: () => when },
});

export const ownerContext = (world: RoutingWorld, when: Date = now) => ({
  ...contextFor(world.recruiterId, world.verticalId),
  clock: { now: () => when },
});

export async function declined(
  world: RoutingWorld,
  vacancy: RoutingVacancy,
  options: Parameters<RoutingWorld['pending']>[1] = {},
  comment?: string,
) {
  const app = await world.pending(vacancy, options);
  await declineByTeamLead(
    teamLeadContext(world, vacancy.teamLeadId),
    app.id,
    {
      expectedVersion: 1,
      reasonCode: 'TL_DECLINED_PROFILE',
      ...(comment ? { comment } : {}),
    },
    randomUUID(),
  );
  return app;
}

export const handOver = (
  world: RoutingWorld,
  applicationId: string,
  when: Date = DUE,
) =>
  finalizeDueHandover(
    systemContextOf(ownerContext(world, when), runtimeDb),
    applicationId,
  );

export const rowOf = async (id: string) =>
  (
    await adminDb
      .select()
      .from(schema.application)
      .where(eq(schema.application.id, id))
  )[0]!;

export const successorsOf = (id: string) =>
  adminDb
    .select()
    .from(schema.application)
    .where(eq(schema.application.routedFromApplicationId, id));

export const eventsOf = (applicationId: string) =>
  adminDb
    .select()
    .from(schema.entityEvent)
    .where(eq(schema.entityEvent.applicationId, applicationId))
    .orderBy(asc(schema.entityEvent.id));

export const counters = async (vacancyId: string) =>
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

export const reconciled = async (...vacancyIds: string[]) => {
  const read = () => Promise.all(vacancyIds.map(counters));
  const before = await read();
  await recountStageCounts(adminDb);
  expect(await read()).toEqual(before);
  return before;
};
