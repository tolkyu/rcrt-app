import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbExecutor } from '../../server/db';
import * as schema from '../../server/db/schema';
import type { AuthDependencies } from '../../server/services/auth/deps';
import { createApplication } from '../../server/services/application-create';
import { withdrawApplication } from '../../server/services/application-close';
import { reassignApplicationOwners } from '../../server/services/application-reassign';
import {
  startScreening,
  submitToTeamLead,
} from '../../server/services/application-transition-screening';
import { mergeCandidates } from '../../server/services/candidate-merge';
import { deactivateUser } from '../../server/services/user-activation';
import { setVacancyTeamLead } from '../../server/services/vacancy-team-lead-set';
import {
  addUser,
  contextFor,
  NOW,
  problem,
  rolesOf,
} from '../support/vacancy-write-harness';
import {
  createVacancyWorld,
  type VacancyWorld,
} from '../support/vacancy-world';
import { connectTestDatabase, testDatabaseUrls } from './database';

const urls = testDatabaseUrls();
const admin = connectTestDatabase(urls.migration);
const probe = connectTestDatabase(urls.migration);
const client = postgres(urls.runtime, {
  max: 8,
  prepare: false,
  connection: { lock_timeout: 3000, statement_timeout: 15000 },
});
const db = drizzle(client, { schema });
let world: VacancyWorld;
beforeAll(async () => {
  world = await createVacancyWorld(admin);
});
afterAll(async () => {
  await Promise.all([admin.end(), probe.end(), client.end()]);
});

async function fixture() {
  const who = await addUser(db, { roles: rolesOf(world).head });
  const lead = await addUser(db, { roles: rolesOf(world).teamLead });
  const vacancyId = await world.addVacancy();
  const candidates = [randomUUID(), randomUUID()];
  for (const [index, id] of candidates.entries())
    await db.insert(schema.candidate).values({
      id,
      fullName: 'Кандидат гонки D189',
      searchName: 'кандидат гонки d189',
      verticalId: world.verticals.v1,
      ownerId: who,
      sourcerId: who,
      sourcerSince: NOW,
      lastActivityAt: NOW,
      createdBy: who,
      createdAt: new Date(`2026-11-0${index + 1}T00:00:00Z`),
    });
  const [winnerId, loserId] = candidates;
  if (!winnerId || !loserId) throw new Error('Missing race candidates');
  return { who, lead, vacancyId, winnerId, loserId };
}
type World = Awaited<ReturnType<typeof fixture>>;
const ctx = (w: World, executor: DbExecutor = db) =>
  contextFor(executor, w.who, rolesOf(world).head);
const set = (w: World, executor: DbExecutor = db) =>
  setVacancyTeamLead(ctx(w, executor), w.vacancyId, {
    teamLeadId: w.lead,
    expectedVersion: 1,
  });
const merge = (w: World, executor: DbExecutor = db) =>
  mergeCandidates(
    ctx(w, executor),
    w.loserId,
    {
      intoCandidateId: w.winnerId,
      expectedVersion: 1,
      intoExpectedVersion: 1,
      reason: 'Дублікат D189',
    },
    randomUUID(),
  );

async function overlap<T>(
  before: (tx: DbExecutor) => Promise<void>,
  after: (tx: DbExecutor) => Promise<void>,
  write: () => Promise<T>,
  waitsOn: string,
): Promise<T> {
  let ready: () => void = () => undefined;
  let failed: (error: unknown) => void = () => undefined;
  const holding = new Promise<void>((resolve, reject) => {
    ready = resolve;
    failed = reject;
  });
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let ownerPid = 0;
  const owner = drizzle(admin, { schema }).transaction(async (tx) => {
    await tx.execute(sql`set local lock_timeout='3s'`);
    const [backend] = await tx.execute<{ pid: number }>(
      sql`select pg_backend_pid() as pid`,
    );
    if (!backend) throw new Error('Missing barrier backend');
    ownerPid = backend.pid;
    await before(tx);
    ready();
    await held;
    await after(tx);
  });
  void owner.catch(failed);
  await holding;
  const writing = write();
  const settled = Promise.allSettled([owner, writing]);
  try {
    const deadline = Date.now() + 10_000;
    for (;;) {
      const waiting =
        await probe`select 1 from pg_stat_activity where datname=current_database() and wait_event_type='Lock' and state='active' and ${ownerPid}=any(pg_blocking_pids(pid)) and query ilike ${`%${waitsOn}%`}`;
      if (waiting.length) break;
      if (Date.now() > deadline) throw new Error('D189 write never queued');
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  } finally {
    release();
    await settled;
  }
  await owner;
  return writing;
}

async function mergeApplications(w: World) {
  const ids = [randomUUID(), randomUUID()].sort();
  for (const [index, id] of [...ids].reverse().entries())
    await db.insert(schema.application).values({
      id,
      candidateId: w.loserId,
      vacancyId: w.vacancyId,
      verticalId: world.verticals.v1,
      positionId: world.positions.p1,
      teamLeadId: world.users.tlA,
      stage: index === 0 ? 'NEW' : 'WITHDRAWN',
      maxStageReached: 1,
      ownerId: w.who,
      sourcerId: w.who,
      sourceType: 'DIRECT',
      stageEnteredAt: NOW,
      lastActivityAt: NOW,
      closedAt: index === 0 ? null : NOW,
    });
  const firstId = ids[0];
  if (!firstId) throw new Error('Missing first application');
  return firstId;
}

describe('Team Lead locks [D189, ADR024 5.2]', () => {
  it.each(['close', 'reassign'] as const)(
    '%s owning the application finishes its event insert before queued propagation',
    async (operation) => {
      const w = await fixture();
      const manager = await addUser(db, { roles: rolesOf(world).head });
      const replacementOwner = await addUser(db, {
        roles: rolesOf(world).recruiter,
      });
      const created = await createApplication(
        ctx(w),
        { candidateId: w.loserId, vacancyId: w.vacancyId },
        randomUUID(),
      );
      await overlap(
        async (tx) => {
          await tx.execute(
            sql`select id from app.candidate where id=${w.loserId} for no key update`,
          );
          if (operation === 'close')
            await tx.execute(
              sql`select id from app.vacancy where id=${w.vacancyId} for share`,
            );
          await tx.execute(
            sql`select id from app.application where id=${created.id} for update`,
          );
        },
        async (tx) => {
          if (operation === 'close')
            await withdrawApplication(
              ctx(w, tx),
              created.id,
              { expectedVersion: 1 },
              randomUUID(),
            );
          else
            await reassignApplicationOwners(
              contextFor(tx, manager, rolesOf(world).head),
              {
                items: [
                  {
                    applicationId: created.id,
                    expectedVersion: 1,
                    ownerId: replacementOwner,
                  },
                ],
                reason: 'Зміна власника D189',
              },
              randomUUID(),
            );
        },
        () => set(w),
        operation === 'close' ? 'for no key update' : 'for update',
      );
      const [stored] = await db
        .select()
        .from(schema.application)
        .where(eq(schema.application.id, created.id));
      expect(stored).toMatchObject(
        operation === 'close'
          ? { stage: 'WITHDRAWN', teamLeadId: world.users.tlA, version: 2 }
          : {
              stage: 'NEW',
              ownerId: replacementOwner,
              teamLeadId: w.lead,
              version: 3,
            },
      );
      const events = await db
        .select()
        .from(schema.entityEvent)
        .where(eq(schema.entityEvent.applicationId, created.id));
      expect(
        events.filter(({ type }) => type === 'application.team_lead_changed'),
      ).toHaveLength(operation === 'close' ? 0 : 1);
      expect(
        events.filter(({ type }) => type === 'application.owner_reassigned'),
      ).toHaveLength(operation === 'reassign' ? 1 : 0);
    },
  );
  it.each(['close', 'reassign'] as const)(
    'propagation owning the application commits before queued %s receives stale state',
    async (operation) => {
      const w = await fixture();
      const manager = await addUser(db, { roles: rolesOf(world).head });
      const replacementOwner = await addUser(db, {
        roles: rolesOf(world).recruiter,
      });
      const created = await createApplication(
        ctx(w),
        { candidateId: w.loserId, vacancyId: w.vacancyId },
        randomUUID(),
      );
      const refusal = await overlap(
        async (tx) => {
          await tx.execute(
            sql`select id from app.vacancy where id=${w.vacancyId} for no key update`,
          );
          await tx.execute(
            sql`select id from app.application where id=${created.id} for update`,
          );
        },
        async (tx) => {
          await set(w, tx);
        },
        () =>
          problem(
            operation === 'close'
              ? withdrawApplication(
                  ctx(w),
                  created.id,
                  { expectedVersion: 1 },
                  randomUUID(),
                )
              : reassignApplicationOwners(
                  contextFor(db, manager, rolesOf(world).head),
                  {
                    items: [
                      {
                        applicationId: created.id,
                        expectedVersion: 1,
                        ownerId: replacementOwner,
                      },
                    ],
                    reason: 'Зміна власника D189',
                  },
                  randomUUID(),
                ),
          ),
        operation === 'close' ? 'for share' : 'for update',
      );
      expect(refusal).toEqual({ status: 409, code: 'STALE_STATE' });
      const [stored] = await db
        .select()
        .from(schema.application)
        .where(eq(schema.application.id, created.id));
      expect(stored).toMatchObject({
        stage: 'NEW',
        ownerId: w.who,
        teamLeadId: w.lead,
        version: 2,
      });
      const events = await db
        .select()
        .from(schema.entityEvent)
        .where(eq(schema.entityEvent.applicationId, created.id));
      expect(
        events.filter(({ type }) => type === 'application.owner_reassigned'),
      ).toHaveLength(0);
    },
  );
  it.each(['submit', 'replacement'] as const)(
    '%s holding the vacancy commits before the competing service refuses without partial writes',
    async (first) => {
      const w = await fixture();
      const created = await createApplication(
        ctx(w),
        { candidateId: w.loserId, vacancyId: w.vacancyId },
        randomUUID(),
      );
      await startScreening(
        ctx(w),
        created.id,
        { expectedVersion: 1, scheduledAt: '2026-11-17T10:00:00+02:00' },
        randomUUID(),
      );
      const interviews = () =>
        db
          .select()
          .from(schema.interview)
          .where(eq(schema.interview.applicationId, created.id))
          .orderBy(schema.interview.id);
      const counters = () =>
        db
          .select({
            stage: schema.vacancyStageCount.stage,
            count: schema.vacancyStageCount.count,
          })
          .from(schema.vacancyStageCount)
          .where(eq(schema.vacancyStageCount.vacancyId, w.vacancyId))
          .orderBy(schema.vacancyStageCount.stage);
      const events = () =>
        db
          .select()
          .from(schema.entityEvent)
          .where(eq(schema.entityEvent.vacancyId, w.vacancyId))
          .orderBy(schema.entityEvent.id);
      const audits = () =>
        db
          .select()
          .from(schema.auditLog)
          .where(eq(schema.auditLog.entityId, created.id))
          .orderBy(schema.auditLog.id);
      const [beforeInterviews, beforeCounters, beforeEvents, beforeAudits] =
        await Promise.all([interviews(), counters(), events(), audits()]);
      expect(beforeInterviews).toHaveLength(1);
      expect(beforeInterviews[0]).toMatchObject({ status: 'SCHEDULED' });
      const meetUrl = 'https://meet.google.com/abc-defg-hij';
      const submit = (executor: DbExecutor = db) =>
        submitToTeamLead(
          ctx(w, executor),
          created.id,
          {
            expectedVersion: 2,
            meetUrl,
            screeningNotes: 'Нотатки скринінгу D189',
            tlSummary: 'Підсумок для тімліда D189',
          },
          randomUUID(),
        );
      const refusal = await overlap(
        async (tx) => {
          if (first === 'submit') await submit(tx);
          else await set(w, tx);
        },
        async () => {},
        () => problem(first === 'submit' ? set(w) : submit()),
        first === 'submit' ? 'for no key update' : 'for share',
      );
      expect(refusal).toEqual({
        status: 409,
        code: first === 'submit' ? 'TEAM_LEAD_CHANGE_BLOCKED' : 'STALE_STATE',
      });
      const [application] = await db
        .select()
        .from(schema.application)
        .where(eq(schema.application.id, created.id));
      expect(application).toMatchObject({
        stage: first === 'submit' ? 'SUBMITTED_TO_TL' : 'IN_WORK',
        teamLeadId: first === 'submit' ? world.users.tlA : w.lead,
        version: 3,
        maxStageReached: first === 'submit' ? 3 : 2,
        tlDecision: first === 'submit' ? 'PENDING' : null,
        submittedAt: first === 'submit' ? NOW : null,
      });
      const [vacancy] = await db
        .select()
        .from(schema.vacancy)
        .where(eq(schema.vacancy.id, w.vacancyId));
      expect(vacancy).toMatchObject({
        version: first === 'submit' ? 1 : 2,
        teamLeadId: first === 'submit' ? world.users.tlA : w.lead,
      });
      const [afterInterviews, afterCounters, afterEvents, afterAudits] =
        await Promise.all([interviews(), counters(), events(), audits()]);
      if (first === 'submit') {
        expect(afterInterviews).toHaveLength(1);
        expect(afterInterviews[0]).toMatchObject({
          id: beforeInterviews[0]!.id,
          status: 'COMPLETED',
          meetUrl,
          completedAt: NOW,
        });
        expect(afterCounters.filter(({ count }) => count > 0)).toEqual([
          { stage: 'SUBMITTED_TO_TL', count: 1 },
        ]);
      } else {
        expect(afterInterviews).toEqual(beforeInterviews);
        expect(afterCounters).toEqual(beforeCounters);
      }
      expect(
        afterEvents
          .filter(({ id }) => !beforeEvents.some((event) => event.id === id))
          .map(({ type }) => type)
          .sort(),
      ).toEqual(
        first === 'submit'
          ? ['application.stage_changed', 'interview.completed']
          : ['application.team_lead_changed', 'vacancy.team_lead_changed'],
      );
      expect(
        afterAudits
          .filter(({ id }) => !beforeAudits.some((audit) => audit.id === id))
          .map(({ action }) => action),
      ).toEqual([
        first === 'submit'
          ? 'application.stage_changed'
          : 'application.team_lead_changed',
      ]);
    },
  );
  it('creation queued behind replacement snapshots the replacement lead', async () => {
    const w = await fixture();
    const created = await overlap(
      async (tx) => {
        await set(w, tx);
      },
      async () => {},
      () =>
        createApplication(
          ctx(w),
          { candidateId: w.loserId, vacancyId: w.vacancyId },
          randomUUID(),
        ),
      'for share',
    );
    const [application] = await db
      .select()
      .from(schema.application)
      .where(eq(schema.application.id, created.id));
    expect(application).toMatchObject({
      teamLeadId: w.lead,
      stage: 'NEW',
      version: 1,
    });
  });
  it('merge queues on the first ordered application without holding the later row needed by propagation', async () => {
    const w = await fixture();
    const firstId = await mergeApplications(w);
    await overlap(
      async (tx) => {
        await tx.execute(
          sql`select id from app.vacancy where id=${w.vacancyId} for no key update`,
        );
        await tx.execute(
          sql`select id from app.application where id=${firstId} for update`,
        );
      },
      async (tx) => {
        await set(w, tx);
      },
      () => merge(w),
      'application',
    );
    const applications = await db
      .select()
      .from(schema.application)
      .where(eq(schema.application.vacancyId, w.vacancyId));
    expect(applications.find(({ stage }) => stage === 'NEW')).toMatchObject({
      candidateId: w.winnerId,
      teamLeadId: w.lead,
      version: 3,
    });
    expect(
      applications.find(({ stage }) => stage === 'WITHDRAWN'),
    ).toMatchObject({
      candidateId: w.winnerId,
      teamLeadId: world.users.tlA,
      version: 2,
    });
    const audits = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, 'application.team_lead_changed'));
    expect(
      audits.filter(({ entityId }) =>
        applications.some(({ id }) => id === entityId),
      ),
    ).toMatchObject([{ candidateId: w.loserId }]);
  });
  it('propagation waiting on merge uses the newly locked candidate id for its event and audit', async () => {
    const w = await fixture();
    await mergeApplications(w);
    await overlap(
      async (tx) => {
        await merge(w, tx);
      },
      async () => {},
      () => set(w),
      'for update',
    );
    const events = await db
      .select()
      .from(schema.entityEvent)
      .where(eq(schema.entityEvent.vacancyId, w.vacancyId));
    const propagated = events.filter(
      ({ type }) => type === 'application.team_lead_changed',
    );
    expect(propagated).toMatchObject([
      {
        candidateId: w.winnerId,
        payload: { from: world.users.tlA, to: w.lead, by: w.who },
      },
    ]);
    const event = propagated[0];
    if (!event) throw new Error('Missing propagation event');
    const audits = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.entityId, event.subjectId));
    expect(
      audits.filter(({ action }) => action === 'application.team_lead_changed'),
    ).toMatchObject([{ candidateId: w.winnerId }]);
  });
});

describe('Deactivation against a Team Lead change with probation [D286]', () => {
  const unusedDeps = {} as unknown as AuthDependencies;
  async function probationFixture() {
    const w = await fixture();
    const oldLead = await addUser(db, { roles: rolesOf(world).teamLead });
    const admin = await addUser(db, { roles: rolesOf(world).admin });
    const vacancyId = await world.addVacancy({
      title: `Випробування ${randomUUID()}`,
      team_lead_id: oldLead,
      status: 'FILLED',
      closed_at: NOW,
    });
    await db.insert(schema.application).values({
      candidateId: w.loserId,
      vacancyId,
      verticalId: world.verticals.v1,
      positionId: world.positions.p1,
      teamLeadId: oldLead,
      stage: 'PROBATION',
      maxStageReached: 8,
      ownerId: w.who,
      sourcerId: w.who,
      sourceType: 'DIRECT',
      stageEnteredAt: NOW,
      lastActivityAt: NOW,
    });
    return { ...w, vacancyId, oldLead, admin };
  }
  type Takeover = Awaited<ReturnType<typeof probationFixture>>;
  const deactivate = (w: Takeover, userId: string, executor: DbExecutor = db) =>
    deactivateUser(
      unusedDeps,
      contextFor(executor, w.admin, rolesOf(world).admin),
      userId,
      { expectedVersion: 1 },
    );
  const activeLead = async (w: Takeover) => {
    const [row] = await db
      .select({
        teamLeadId: schema.vacancy.teamLeadId,
        isActive: schema.appUser.isActive,
      })
      .from(schema.vacancy)
      .innerJoin(
        schema.appUser,
        eq(schema.appUser.id, schema.vacancy.teamLeadId),
      )
      .where(eq(schema.vacancy.id, w.vacancyId));
    return row;
  };

  it('deactivating the new lead queues behind the change and is then refused', async () => {
    const w = await probationFixture();
    const refusal = await overlap(
      async (tx) => {
        await set(w, tx);
      },
      async () => {},
      () => problem(deactivate(w, w.lead)),
      'for no key update',
    );
    expect(refusal).toEqual({ status: 409, code: 'USER_HAS_OPEN_WORK' });
    expect(await activeLead(w)).toEqual({
      teamLeadId: w.lead,
      isActive: true,
    });
  });

  it('a change queued behind the deactivation of the new lead is refused', async () => {
    const w = await probationFixture();
    const refusal = await overlap(
      async (tx) => {
        await deactivate(w, w.lead, tx);
      },
      async () => {},
      () => problem(set(w)),
      'for share',
    );
    expect(refusal).toMatchObject({ status: 400 });
    expect(await activeLead(w)).toEqual({
      teamLeadId: w.oldLead,
      isActive: true,
    });
  });

  it('the old lead is refused without waiting while the change is open, then allowed', async () => {
    const w = await probationFixture();
    await db.transaction(async (tx) => {
      await set(w, tx);
      expect(await problem(deactivate(w, w.oldLead))).toEqual({
        status: 409,
        code: 'USER_HAS_OPEN_WORK',
      });
    });
    expect(await deactivate(w, w.oldLead)).toMatchObject({
      status: 'DEACTIVATED',
    });
    expect(await activeLead(w)).toEqual({
      teamLeadId: w.lead,
      isActive: true,
    });
  });
});
