import { eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { myTasksSchema, type MyTasks } from '../../lib/schemas/tasks';
import * as schema from '../../server/db/schema';
import { appendEvent } from '../../server/events';
import { createRouteFactory } from '../../server/http/define-route';
import { createApiRegistry } from '../../server/http/openapi';
import { listMyTasks } from '../../server/services/tasks';
import {
  addApplication,
  addCandidate,
  addPosition,
  addUser,
  addVacancy,
  addVertical,
  type Args,
  type Identity,
  type StageValue,
} from '../support/application-world';
import { TEST_APP_URL } from '../support/auth-fakes';
import { createAuthFixture } from '../support/auth-fixture';
import { startJwksFixture } from '../unit/auth/jwks-fixture';

let jwks: Awaited<ReturnType<typeof startJwksFixture>>;
let fixture: ReturnType<typeof createAuthFixture>;
beforeAll(async () => {
  jwks = await startJwksFixture();
  fixture = createAuthFixture(jwks);
});
afterAll(async () => {
  await Promise.all([jwks.stop(), fixture.close()]);
});

const SUBMITTED = new Date('2026-11-13T10:00:00Z');
const MON = '2026-11-16T09:00:00Z';
const TUE = '2026-11-17T09:00:00Z';
const WED = '2026-11-18T09:00:00Z';
const THU = '2026-11-19T09:00:00Z';
const THU_LATE = '2026-11-19T21:30:00Z';
const FRI_EARLY = '2026-11-19T22:30:00Z';
const RECORDED = new Date('2026-11-16T10:00:00Z');
const EMAIL = 'private.contact@example.test';
const PHONE = '+380501234567';

async function at(args: Args, value: string) {
  args.at(new Date(value));
  const instant = new Date(value).toISOString();
  await args.ctx.db.execute(
    sql`update app.user_session set started_at = ${instant}::timestamptz, last_seen_at = ${instant}::timestamptz,
      mfa_verified_at = case when mfa_verified_at is null then null else ${instant}::timestamptz end`,
  );
}

function tasksRoute(args: Args, identity: Identity | null) {
  const defineRoute = createRouteFactory({
    db: () => args.ctx.db,
    clock: args.ctx.clock,
    appUrl: () => TEST_APP_URL,
    registry: createApiRegistry(),
    verifyIdentity: async () => identity,
    onComplete: () => undefined,
  });
  const handler = defineRoute(
    {
      method: 'GET',
      path: '/me/tasks',
      operationId: 'listMyTasks',
      permission: 'application.read',
      summary: 'Tasks',
      tags: ['Tasks'],
      response: myTasksSchema,
      errors: [404],
    },
    (ctx) => listMyTasks(ctx),
  );
  return async () => {
    const response = await handler(
      new Request(`${TEST_APP_URL}/api/v1/me/tasks`),
      { params: Promise.resolve({}) },
    );
    const text = await response.text();
    return {
      status: response.status,
      text,
      body: response.status === 200 ? (JSON.parse(text) as MyTasks) : null,
    };
  };
}

async function world(args: Args) {
  const verticalId = args.user.verticalId;
  const otherVertical = await addVertical(args);
  const head = await addUser(args, 'HEAD_RECRUITER', verticalId);
  const teamLead = await addUser(args, 'TEAM_LEAD', verticalId);
  const otherTeamLead = await addUser(args, 'TEAM_LEAD', verticalId);
  const colleague = await addUser(args, 'RECRUITER', verticalId);
  const admin = await addUser(args, 'ADMIN', null, { aal: 'aal2' });
  const people = {
    hr: await addUser(args, 'HR', verticalId),
    headHr: await addUser(args, 'HEAD_HR', verticalId),
    finance: await addUser(args, 'FINANCE', null),
    foreignHead: await addUser(args, 'HEAD_RECRUITER', otherVertical),
    foreignLead: await addUser(args, 'TEAM_LEAD', otherVertical),
  };
  const positionId = await addPosition(args, verticalId, head.id);
  const vacancy = (
    teamLeadId: string,
    vertical = verticalId,
    position = positionId,
  ) =>
    addVacancy(args, {
      verticalId: vertical,
      positionId: position,
      createdBy: head.id,
      teamLeadId,
    });
  const ownVacancy = await vacancy(teamLead.id);
  const otherVacancy = await vacancy(otherTeamLead.id);
  const foreignPosition = await addPosition(
    args,
    otherVertical,
    people.foreignHead.id,
  );
  const foreignVacancy = await vacancy(
    people.foreignLead.id,
    otherVertical,
    foreignPosition,
  );

  const place = async (
    stage: StageValue,
    options: {
      ownerId?: string;
      vacancyId?: string;
      verticalId?: string;
      positionId?: string;
      teamLeadId?: string;
      candidate?: Partial<typeof schema.candidate.$inferInsert>;
      application?: Partial<typeof schema.application.$inferInsert>;
    } = {},
  ) => {
    const ownerId = options.ownerId ?? args.user.id;
    const vertical = options.verticalId ?? verticalId;
    const candidateId = await addCandidate(args, {
      verticalId: vertical,
      sourcerId: ownerId,
      email: EMAIL,
      phone: PHONE,
      ...options.candidate,
    });
    return addApplication(args, {
      candidateId,
      vacancyId: options.vacancyId ?? ownVacancy,
      verticalId: vertical,
      positionId: options.positionId ?? positionId,
      ownerId,
      sourcerId: ownerId,
      stage,
      ...(options.teamLeadId ? { teamLeadId: options.teamLeadId } : {}),
      stageEnteredAt: SUBMITTED,
      ...options.application,
    });
  };
  const pending = (options: Parameters<typeof place>[1] = {}) =>
    place('SUBMITTED_TO_TL', {
      teamLeadId: teamLead.id,
      ...options,
      application: {
        maxStageReached: 3,
        tlDecision: 'PENDING',
        submittedAt: SUBMITTED,
        tlRemindOn: '2026-11-17',
        tlEscalateOn: '2026-11-19',
        ...options.application,
      },
    });
  return {
    verticalId,
    otherVertical,
    head,
    teamLead,
    otherTeamLead,
    colleague,
    admin,
    ...people,
    ownVacancy,
    otherVacancy,
    foreignVacancy,
    foreignPosition,
    place,
    pending,
  };
}

const kinds = (body: MyTasks | null) =>
  body?.items.map((item) => [item.kind, item.applicationId]);

describe('GET /api/v1/me/tasks: Team Lead [UI-01, PIPE-09, PIPE-08]', () => {
  it('shows own pending decisions with the overdue flag on the second working day and nothing of another Team Lead', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const mine = await w.pending();
      await w.pending({
        vacancyId: w.otherVacancy,
        teamLeadId: w.otherTeamLead.id,
      });
      await w.pending({
        vacancyId: w.foreignVacancy,
        verticalId: w.otherVertical,
        positionId: w.foreignPosition,
        teamLeadId: w.teamLead.id,
      });
      const read = tasksRoute(args, w.teamLead.identity);
      await at(args, MON);
      const monday = await read();
      expect(monday.status).toBe(200);
      expect(monday.body?.items).toHaveLength(1);
      expect(monday.body?.items[0]).toMatchObject({
        kind: 'TL_DECISION',
        applicationId: mine.id,
        overdue: false,
        source: 'SYSTEM',
        vacancyTitle: 'Медіабаєр — Facebook',
      });
      expect(monday.body?.total).toBe(1);
      await at(args, TUE);
      expect((await read()).body?.items[0]).toMatchObject({
        kind: 'TL_DECISION',
        overdue: true,
        recruiterName: 'Тестовий користувач',
      });
    });
  });

  it('puts overdue first, then the oldest', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const fresh = await w.pending({
        application: {
          submittedAt: new Date('2026-11-12T10:00:00Z'),
          tlRemindOn: '2026-11-25',
          tlEscalateOn: '2026-12-01',
        },
      });
      const late = await w.pending();
      const early = await w.pending({
        application: {
          submittedAt: new Date('2026-11-11T10:00:00Z'),
          tlRemindOn: '2026-11-13',
          tlEscalateOn: '2026-11-17',
        },
      });
      await at(args, TUE);
      const { body } = await tasksRoute(args, w.teamLead.identity)();
      expect(body?.items.map((item) => item.applicationId)).toEqual([
        early.id,
        late.id,
        fresh.id,
      ]);
    });
  });

  it('keeps a decision recorded on behalf until the end of Kyiv day 3 and then drops it', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const accepted = await w.place('SUBMITTED_TO_TL', {
        teamLeadId: w.teamLead.id,
        application: {
          maxStageReached: 3,
          tlDecision: 'ACCEPTED',
          tlDecidedAt: RECORDED,
          tlDecidedBy: w.head.id,
          submittedAt: SUBMITTED,
        },
      });
      const declined = await w.place('REJECTED', {
        teamLeadId: w.teamLead.id,
        application: {
          maxStageReached: 3,
          tlDecision: 'PENDING',
          tlDecidedAt: RECORDED,
          tlDecidedBy: args.user.id,
          tlRemindOn: '2026-11-17',
          tlEscalateOn: '2026-11-19',
          submittedAt: SUBMITTED,
        },
      });
      await w.place('SUBMITTED_TO_TL', {
        teamLeadId: w.teamLead.id,
        application: {
          maxStageReached: 3,
          tlDecision: 'ACCEPTED',
          tlDecidedAt: RECORDED,
          tlDecidedBy: w.teamLead.id,
          submittedAt: SUBMITTED,
        },
      });
      const read = tasksRoute(args, w.teamLead.identity);
      await at(args, THU_LATE);
      const visible = await read();
      expect(visible.body?.items).toHaveLength(2);
      expect(visible.body?.items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            kind: 'TL_RECORDED',
            applicationId: accepted.id,
            outcome: 'ACCEPTED',
            actorName: 'Користувач HEAD_RECRUITER',
          }),
          expect.objectContaining({
            kind: 'TL_RECORDED',
            applicationId: declined.id,
            outcome: 'DECLINED',
            actorName: 'Тестовий користувач',
          }),
        ]),
      );
      await at(args, FRI_EARLY);
      expect((await read()).body).toEqual({ items: [], total: 0 });
    });
  });

  it('drops the pending decision once the application is closed or moved back, and never lists a deleted one', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const closed = await w.pending();
      const back = await w.pending();
      await w.pending({
        application: {
          deletedAt: new Date(TUE),
          deletedBy: w.head.id,
          deleteReason: 'Дублікат',
        },
      });
      const stays = await w.pending();
      await at(args, TUE);
      const read = tasksRoute(args, w.teamLead.identity);
      expect((await read()).body?.total).toBe(3);
      const set = (
        id: string,
        values: Partial<typeof schema.application.$inferInsert>,
      ) =>
        args.ctx.db
          .update(schema.application)
          .set(values)
          .where(eq(schema.application.id, id));
      await set(closed.id, {
        stage: 'REJECTED',
        closedAt: new Date(TUE),
        closedReasonCode: 'TL_DECLINED_PROFILE',
      });
      await set(back.id, {
        stage: 'IN_WORK',
        tlDecision: null,
        tlRemindOn: null,
        tlEscalateOn: null,
      });
      expect(kinds((await read()).body)).toEqual([['TL_DECISION', stays.id]]);
    });
  });
});

describe('GET /api/v1/me/tasks: Recruiter and Head Recruiter [UI-01]', () => {
  it('lists own NEW and IN_WORK with the missing Meet link flag and nothing only sourced', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const fresh = await w.place('NEW');
      const withMeet = await w.place('IN_WORK', {
        application: { maxStageReached: 2 },
      });
      const withoutMeet = await w.place('IN_WORK', {
        application: { maxStageReached: 2 },
      });
      await args.ctx.db.insert(schema.interview).values({
        applicationId: withMeet.id,
        kind: 'SCREENING',
        status: 'SCHEDULED',
        meetUrl: 'https://meet.google.com/abc-defg-hij',
        scheduledAt: new Date('2026-11-18T08:00:00Z'),
        interviewerId: args.user.id,
        createdBy: args.user.id,
      });
      await w.place('NEW', {
        ownerId: w.colleague.id,
        application: { sourcerId: args.user.id },
      });
      await w.pending();
      await at(args, TUE);
      const { body, text } = await tasksRoute(args, args.identity)();
      expect(body?.total).toBe(3);
      expect(body?.items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            kind: 'START_SCREENING',
            applicationId: fresh.id,
          }),
          expect.objectContaining({
            kind: 'HAND_OVER',
            applicationId: withMeet.id,
            meetMissing: false,
            at: '2026-11-18T08:00:00.000Z',
          }),
          expect.objectContaining({
            kind: 'HAND_OVER',
            applicationId: withoutMeet.id,
            meetMissing: true,
          }),
        ]),
      );
      expect(text).not.toContain(EMAIL);
      expect(text).not.toContain(PHONE);
    });
  });

  it('shows the whole vertical silent Team Lead item to the Head Recruiter only from the fourth working day', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const silent = await w.pending();
      await w.place('NEW');
      const read = tasksRoute(args, w.head.identity);
      for (const day of [MON, TUE, WED]) {
        await at(args, day);
        expect((await read()).body).toEqual({ items: [], total: 0 });
      }
      await at(args, THU);
      const { body } = await read();
      expect(body?.items).toEqual([
        expect.objectContaining({
          kind: 'TL_SILENT',
          applicationId: silent.id,
          teamLeadName: 'Користувач TEAM_LEAD',
        }),
      ]);
      await at(args, THU);
      const recruiter = await tasksRoute(args, args.identity)();
      expect(recruiter.body?.items.map((item) => item.kind)).toEqual([
        'START_SCREENING',
      ]);
    });
  });

  it('never shows another vertical to a Head Recruiter or Team Lead of another vertical', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      await w.pending();
      await w.place('NEW');
      await at(args, THU);
      for (const person of [
        w.foreignHead,
        w.foreignLead,
        w.otherTeamLead,
        w.colleague,
      ]) {
        expect((await tasksRoute(args, person.identity)()).body).toEqual({
          items: [],
          total: 0,
        });
      }
    });
  });
});

describe('GET /api/v1/me/tasks: Admin, HR, Finance [UI-01]', () => {
  it('gives an Admin only the silent Team Lead items, across verticals', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const own = await w.pending();
      const foreign = await w.pending({
        vacancyId: w.foreignVacancy,
        verticalId: w.otherVertical,
        positionId: w.foreignPosition,
        teamLeadId: w.foreignLead.id,
      });
      await w.place('NEW', { ownerId: w.admin.id });
      await at(args, THU);
      const { body } = await tasksRoute(args, w.admin.identity)();
      expect(kinds(body)?.map(([kind]) => kind)).toEqual([
        'TL_SILENT',
        'TL_SILENT',
      ]);
      expect(body?.items.map((item) => item.applicationId).sort()).toEqual(
        [own.id, foreign.id].sort(),
      );
    });
  });

  it('answers an empty list for HR and Head HR, 404 for Finance and 401 without a session', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      await w.pending();
      await at(args, THU);
      for (const person of [w.hr, w.headHr])
        expect((await tasksRoute(args, person.identity)()).body).toEqual({
          items: [],
          total: 0,
        });
      expect((await tasksRoute(args, w.finance.identity)()).status).toBe(404);
      expect((await tasksRoute(args, null)()).status).toBe(401);
    });
  });
});

describe('GET /api/v1/me/tasks: size cap [PERF-02]', () => {
  it('returns at most 99 items and caps the total at 99', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      for (let n = 0; n < 60; n++) {
        await w.place('NEW');
        await w.place('IN_WORK', { application: { maxStageReached: 2 } });
      }
      await at(args, TUE);
      const { body } = await tasksRoute(args, args.identity)();
      expect(body?.items).toHaveLength(99);
      expect(body?.total).toBe(99);
    });
  }, 60_000);
});

const NOTES = 'ЗАМІТКИ-СКРИНІНГУ-71ab';
const SUMMARY = 'Резюме для тімліда: три роки у Facebook Ads';

describe('GET /api/v1/me/tasks: review fixes [UI-01, PIPE-09, D196]', () => {
  it('lists an application once for a user who is Team Lead and Head Recruiter, as the decision only', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      await args.ctx.db.insert(schema.userRole).values({
        userId: w.teamLead.id,
        role: 'HEAD_RECRUITER',
        verticalId: w.verticalId,
      });
      const mine = await w.pending();
      await at(args, THU);
      const { body } = await tasksRoute(args, w.teamLead.identity)();
      expect(kinds(body)).toEqual([['TL_DECISION', mine.id]]);
      expect(body?.total).toBe(1);
    });
  });

  it('shows the recruiter summary only to the Team Lead who may decide, and never the screening notes', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const pending = await w.pending();
      await appendEvent(args.ctx.db, args.ctx, {
        type: 'interview.completed',
        subjectType: 'application',
        subjectId: pending.id,
        verticalId: w.verticalId,
        vacancyId: w.ownVacancy,
        candidateId: pending.candidateId,
        applicationId: pending.id,
        payload: { kind: 'SCREENING', interviewId: randomUUID() },
        pii: { screeningNotes: NOTES, tlSummary: SUMMARY },
      });
      await at(args, THU);
      const lead = await tasksRoute(args, w.teamLead.identity)();
      expect(lead.body?.items[0]).toMatchObject({
        kind: 'TL_DECISION',
        recruiterSummary: SUMMARY,
      });
      expect(lead.text).not.toContain(NOTES);
      for (const person of [args, w.head, w.admin, w.otherTeamLead]) {
        const response = await tasksRoute(
          args,
          'identity' in person ? person.identity : person,
        )();
        expect(response.text).not.toContain(SUMMARY);
        expect(response.text).not.toContain(NOTES);
        expect(response.text).not.toContain('recruiterSummary');
      }
    });
  });

  it('answers 401 MFA_REQUIRED for an Admin who has not passed the second factor', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const admin = await addUser(args, 'ADMIN', null);
      await w.pending();
      await at(args, THU);
      expect((await tasksRoute(args, admin.identity)()).status).toBe(401);
    });
  });

  it('leaves out a merged candidate and keeps tasks of a vacancy on hold', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const survivor = await addCandidate(args, {
        verticalId: w.verticalId,
        sourcerId: args.user.id,
      });
      const merged = await w.place('NEW');
      await args.ctx.db
        .update(schema.candidate)
        .set({ mergedIntoId: survivor })
        .where(eq(schema.candidate.id, merged.candidateId));
      const held = await addVacancy(args, {
        verticalId: w.verticalId,
        positionId: (
          await args.ctx.db
            .select()
            .from(schema.position)
            .where(eq(schema.position.verticalId, w.verticalId))
            .limit(1)
        )[0]!.id,
        createdBy: w.head.id,
        teamLeadId: w.teamLead.id,
        status: 'ON_HOLD',
      });
      const onHold = await w.place('NEW', { vacancyId: held });
      await at(args, TUE);
      const { body } = await tasksRoute(args, args.identity)();
      expect(kinds(body)).toEqual([['START_SCREENING', onHold.id]]);
    });
  });

  it('gives a handover without a screening interview no date', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      await w.place('IN_WORK', { application: { maxStageReached: 2 } });
      await at(args, TUE);
      const { body } = await tasksRoute(args, args.identity)();
      expect(body?.items[0]).toMatchObject({
        kind: 'HAND_OVER',
        at: null,
        meetMissing: true,
      });
    });
  });
});
