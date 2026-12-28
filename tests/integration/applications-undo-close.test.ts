import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import * as schema from '../../server/db/schema';
import { getCandidateHistory } from '../../server/services/candidate-card';
import {
  addApplication,
  addCandidate,
  addUser,
  addVertical,
  problem,
  type Args,
  type Role,
} from '../support/application-world';
import { createAuthFixture } from '../support/auth-fixture';
import {
  auditsOf,
  closeRoutes,
  closeScenario,
  eventsOf,
  interviewsOf,
  recounted,
  serialized,
  stored,
} from '../support/close-world';
import { decisionRoutes, pendingScenario } from '../support/decision-world';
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

const NOW = new Date('2026-11-16T09:30:00Z');
const at = (ms: number) => new Date(NOW.getTime() + ms);
const COMMENT = 'Помилково відхилено';
const decline = { expectedVersion: 1, reasonCode: 'TL_DECLINED_PROFILE' };
const undo = { expectedVersion: 2 };

const FRIDAY = new Date('2026-11-20T08:00:00Z');

async function backdate(args: Args, applicationId: string, closedAt: Date) {
  await args.ctx.db
    .update(schema.application)
    .set({ closedAt })
    .where(eq(schema.application.id, applicationId));
  await args.ctx.db
    .update(schema.interview)
    .set({ cancelledAt: closedAt })
    .where(
      and(
        eq(schema.interview.applicationId, applicationId),
        eq(schema.interview.status, 'CANCELLED'),
      ),
    );
}

type Scenario = Awaited<ReturnType<typeof pendingScenario>>;

async function declined(args: Args, when: Date = NOW) {
  args.at(when);
  const s = await pendingScenario(args);
  const response = await decisionRoutes(args, s.teamLead.identity).decline(
    s.application.id,
    decline,
  );
  expect(response.status).toBe(200);
  return s;
}

async function actors(args: Args, s: Scenario) {
  const otherVertical = await addVertical(args);
  return {
    admin: await addUser(args, 'ADMIN', null, { aal: 'aal2' }),
    adminAal1: await addUser(args, 'ADMIN', null),
    otherTeamLead: await addUser(args, 'TEAM_LEAD', s.verticalId),
    otherHead: await addUser(args, 'HEAD_RECRUITER', otherVertical),
    otherRecruiter: await addUser(args, 'RECRUITER', otherVertical),
    hr: await addUser(args, 'HR', s.verticalId),
    headHr: await addUser(args, 'HEAD_HR', s.verticalId),
    finance: await addUser(args, 'FINANCE', null),
  };
}

const undoBy = (args: Args, identity: Parameters<typeof decisionRoutes>[1]) =>
  decisionRoutes(args, identity).undo;

describe('POST /api/v1/applications/{id}/undo-close, Team Lead decline [PIPE-05, D196]', () => {
  it('lets the Team Lead undo within the window: stage, columns, reminders, counters, event and audit', async () => {
    await fixture.run(async (args) => {
      const s = await declined(args);
      args.at(at(3000));
      const response = await undoBy(args, s.teamLead.identity)(
        s.application.id,
        { ...undo, comment: COMMENT },
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        stage: 'SUBMITTED_TO_TL',
        version: 3,
      });
      const row = await stored(args, s.application.id);
      expect(row).toMatchObject({
        stage: 'SUBMITTED_TO_TL',
        closedAt: null,
        closedBy: null,
        closedReasonCode: null,
        closedFromStage: null,
        tlRejectedAt: null,
        tlDecidedAt: null,
        tlDecidedBy: null,
        handoverDueAt: null,
        handoverAt: null,
        tlDecision: 'PENDING',
        teamLeadId: s.teamLead.id,
        tlRemindOn: '2026-11-18',
        tlEscalateOn: '2026-11-20',
        maxStageReached: 3,
      });
      expect(row.stageEnteredAt).toEqual(at(3000));
      const events = await eventsOf(args, s.application.id);
      expect(events).toHaveLength(2);
      expect(events[1]).toMatchObject({
        type: 'application.stage_changed',
        actorId: s.teamLead.id,
        payload: {
          v: 1,
          from: 'REJECTED',
          to: 'SUBMITTED_TO_TL',
          via: 'UNDO_REJECT',
          window: '5S',
        },
      });
      expect(serialized(events[1])).not.toContain(COMMENT);
      const [pii] = await args.ctx.db
        .select()
        .from(schema.entityEventPii)
        .where(eq(schema.entityEventPii.eventId, events[1]!.id));
      expect(pii!.data).toEqual({ comment: COMMENT });
      const audits = await auditsOf(args, s.application.id);
      expect(audits).toHaveLength(2);
      expect(audits[1]).toMatchObject({
        action: 'application.stage_changed',
        before: { stage: 'REJECTED', version: 2 },
        after: { stage: 'SUBMITTED_TO_TL', version: 3, via: 'UNDO_REJECT' },
      });
      expect(await recounted(args, s.vacancyId)).toEqual({
        SUBMITTED_TO_TL: 1,
      });
    });
  });

  it.each([
    ['the owning Recruiter', 'owner'],
    ['the Head Recruiter of the vertical', 'head'],
    ['an Admin', 'admin'],
  ] as const)(
    'lets %s undo their own on-behalf decline within the window',
    async (_name, who) => {
      await fixture.run(async (args) => {
        const s = await pendingScenario(args);
        const a = await actors(args, s);
        const identity = {
          owner: args.identity,
          head: s.head.identity,
          admin: a.admin.identity,
        }[who];
        args.at(NOW);
        await decisionRoutes(args, identity).decline(s.application.id, decline);
        args.at(at(4000));
        const response = await undoBy(args, identity)(s.application.id, undo);
        expect(response.status).toBe(200);
        const events = await eventsOf(args, s.application.id);
        expect(events[1]!.payload).toMatchObject({
          via: 'UNDO_REJECT',
          window: '5S',
        });
        expect(await stored(args, s.application.id)).toMatchObject({
          stage: 'SUBMITTED_TO_TL',
          tlDecidedBy: null,
        });
      });
    },
  );

  it('chooses the own code for an Admin who is the Team Lead of the row', async () => {
    await fixture.run(async (args) => {
      const s = await pendingScenario(args);
      const a = await actors(args, s);
      await args.ctx.db
        .update(schema.application)
        .set({ teamLeadId: a.admin.id })
        .where(eq(schema.application.id, s.application.id));
      args.at(NOW);
      const routes = decisionRoutes(args, a.admin.identity);
      expect((await routes.decline(s.application.id, decline)).status).toBe(
        200,
      );
      const [event] = await eventsOf(args, s.application.id);
      expect(event!.payload).toMatchObject({ onBehalf: false });
      args.at(at(1000));
      expect((await routes.undo(s.application.id, undo)).status).toBe(200);
    });
  });

  it('refuses a decider after the window and grace with UNDO_WINDOW_EXPIRED, and accepts the last grace millisecond', async () => {
    await fixture.run(async (args) => {
      const s = await declined(args);
      const routes = undoBy(args, s.teamLead.identity);
      args.at(at(7001));
      const late = await routes(s.application.id, undo);
      expect(late.status).toBe(409);
      expect((await problem(late)).code).toBe('UNDO_WINDOW_EXPIRED');
      expect(await stored(args, s.application.id)).toMatchObject({
        stage: 'REJECTED',
        version: 2,
      });
      args.at(at(7000));
      expect((await routes(s.application.id, undo)).status).toBe(200);
    });
  });

  it('undoes after the hand-over finalizer ran inside the grace and writes handover_revoked', async () => {
    await fixture.run(async (args) => {
      const s = await declined(args);
      args.at(at(5500));
      await decisionRoutes(args, args.identity).handover(s.application.id);
      expect((await stored(args, s.application.id)).handoverAt).toEqual(
        at(5500),
      );
      args.at(at(6500));
      const response = await undoBy(args, s.teamLead.identity)(
        s.application.id,
        undo,
      );
      expect(response.status).toBe(200);
      const types = (await eventsOf(args, s.application.id)).map(
        ({ type }) => type,
      );
      expect(types).toEqual([
        'application.stage_changed',
        'application.handed_over',
        'application.stage_changed',
        'application.handover_revoked',
      ]);
      expect(await stored(args, s.application.id)).toMatchObject({
        handoverAt: null,
        handoverDueAt: null,
      });
    });
  });

  it('opens a new window when the Team Lead declines again after an undo', async () => {
    await fixture.run(async (args) => {
      const s = await declined(args);
      const routes = decisionRoutes(args, s.teamLead.identity);
      args.at(at(2000));
      expect((await routes.undo(s.application.id, undo)).status).toBe(200);
      args.at(at(10_000));
      expect(
        (
          await routes.decline(s.application.id, {
            ...decline,
            expectedVersion: 3,
          })
        ).status,
      ).toBe(200);
      expect(await stored(args, s.application.id)).toMatchObject({
        stage: 'REJECTED',
        handoverAt: null,
        handoverDueAt: at(15_000),
        version: 4,
      });
      expect(await recounted(args, s.vacancyId)).toEqual({ REJECTED: 1 });
    });
  });
});

describe('undo-close: vacancy, Team Lead and group rules [D196]', () => {
  it.each(['OPEN', 'ON_HOLD', 'FILLED'] as const)(
    'restores the application while the vacancy is %s',
    async (status) => {
      await fixture.run(async (args) => {
        const s = await declined(args);
        await args.ctx.db
          .update(schema.vacancy)
          .set({
            status,
            closedAt: status === 'FILLED' ? NOW : null,
          })
          .where(eq(schema.vacancy.id, s.vacancyId));
        args.at(at(2000));
        const response = await undoBy(args, s.teamLead.identity)(
          s.application.id,
          undo,
        );
        expect(response.status).toBe(200);
      });
    },
  );

  it('refuses a cancelled vacancy with VACANCY_NOT_OPEN and writes nothing', async () => {
    await fixture.run(async (args) => {
      const s = await declined(args);
      await args.ctx.db
        .update(schema.vacancy)
        .set({ status: 'CANCELLED', closedAt: NOW, cancelledAt: NOW })
        .where(eq(schema.vacancy.id, s.vacancyId));
      args.at(at(2000));
      const response = await undoBy(args, s.teamLead.identity)(
        s.application.id,
        undo,
      );
      expect(response.status).toBe(409);
      expect((await problem(response)).code).toBe('VACANCY_NOT_OPEN');
      expect(await stored(args, s.application.id)).toMatchObject({
        stage: 'REJECTED',
        version: 2,
      });
      expect(await eventsOf(args, s.application.id)).toHaveLength(1);
    });
  });

  it('never shows a later Team Lead the decline reason of an earlier one [D188]', async () => {
    await fixture.run(async (args) => {
      const s = await declined(args);
      const next = await addUser(args, 'TEAM_LEAD', s.verticalId);
      const head = await addUser(args, 'HEAD_RECRUITER', s.verticalId);
      const reasonSeenBy = async (userId: string, role: Role) => {
        const page = await getCandidateHistory(
          {
            ...args.ctx,
            identity: {
              authUserId: randomUUID(),
              sessionId: randomUUID(),
              aal: 'aal2',
            },
            auth: buildAuthContext({
              userId: userId as UserId,
              roles: [{ role, verticalId: s.verticalId }],
              aal: 'aal2',
              timezone: 'Europe/Kyiv',
            }),
          },
          s.candidateId,
          { filter: 'all' },
        );
        const rejected = page.items.find(
          (item) =>
            item.type === 'application.stage_changed' &&
            item.data?.to === 'REJECTED',
        );
        expect(rejected).toBeDefined();
        return rejected!.type === 'application.stage_changed'
          ? rejected!.data?.reasonCode
          : undefined;
      };

      expect(await reasonSeenBy(s.teamLead.id, 'TEAM_LEAD')).toBe(
        'TL_DECLINED_PROFILE',
      );
      await args.ctx.db
        .update(schema.vacancy)
        .set({ teamLeadId: next.id })
        .where(eq(schema.vacancy.id, s.vacancyId));
      args.at(at(60_000));
      const response = await undoBy(args, head.identity)(
        s.application.id,
        undo,
      );
      expect(response.status).toBe(200);
      expect(await stored(args, s.application.id)).toMatchObject({
        teamLeadId: next.id,
      });

      expect(await reasonSeenBy(next.id, 'TEAM_LEAD')).toBeUndefined();
      expect(await reasonSeenBy(head.id, 'HEAD_RECRUITER')).toBe(
        'TL_DECLINED_PROFILE',
      );
    });
  });

  it('gives the restored application to the current Team Lead of the vacancy', async () => {
    await fixture.run(async (args) => {
      const s = await declined(args);
      const a = await actors(args, s);
      await args.ctx.db
        .update(schema.vacancy)
        .set({ teamLeadId: a.otherTeamLead.id })
        .where(eq(schema.vacancy.id, s.vacancyId));
      args.at(at(2000));
      const response = await undoBy(args, s.teamLead.identity)(
        s.application.id,
        undo,
      );
      expect(response.status).toBe(200);
      expect(await stored(args, s.application.id)).toMatchObject({
        teamLeadId: a.otherTeamLead.id,
      });
      const next = await decisionRoutes(args, a.otherTeamLead.identity).accept(
        s.application.id,
        { expectedVersion: 3 },
      );
      expect(next.status).toBe(200);
    });
  });

  it('refuses with VACANCY_HAS_NO_TEAM_LEAD when the vacancy lost its Team Lead', async () => {
    await fixture.run(async (args) => {
      const s = await declined(args);
      await args.ctx.db
        .update(schema.vacancy)
        .set({ teamLeadId: null })
        .where(eq(schema.vacancy.id, s.vacancyId));
      args.at(at(2000));
      const response = await undoBy(args, s.teamLead.identity)(
        s.application.id,
        undo,
      );
      expect(response.status).toBe(409);
      expect((await problem(response)).code).toBe('VACANCY_HAS_NO_TEAM_LEAD');
    });
  });

  it('refuses with ACTIVE_APPLICATION_IN_GROUP when the candidate has another active application for the position', async () => {
    await fixture.run(async (args) => {
      const s = await declined(args);
      const otherVacancy = await args.ctx.db
        .insert(schema.vacancy)
        .values({
          title: 'Медіабаєр — Facebook',
          verticalId: s.verticalId,
          positionId: s.positionId,
          createdBy: s.head.id,
          teamLeadId: s.teamLead.id,
          recruiterInitiated: true,
          status: 'OPEN',
          openedAt: NOW,
        })
        .returning({ id: schema.vacancy.id });
      await addApplication(args, {
        candidateId: s.candidateId,
        vacancyId: otherVacancy[0]!.id,
        verticalId: s.verticalId,
        positionId: s.positionId,
        ownerId: args.user.id,
        sourcerId: s.colleague.id,
      });
      args.at(at(2000));
      const response = await undoBy(args, s.teamLead.identity)(
        s.application.id,
        undo,
      );
      expect(response.status).toBe(409);
      expect((await problem(response)).code).toBe(
        'ACTIVE_APPLICATION_IN_GROUP',
      );
      expect((await stored(args, s.application.id)).stage).toBe('REJECTED');
    });
  });

  it('refuses a passed-on application with PASSED_ON_TO_NEXT_TL', async () => {
    await fixture.run(async (args) => {
      const s = await declined(args);
      const passed = await addApplication(args, {
        candidateId: await addCandidate(args, {
          verticalId: s.verticalId,
          sourcerId: s.colleague.id,
        }),
        vacancyId: s.vacancyId,
        verticalId: s.verticalId,
        positionId: s.positionId,
        ownerId: args.user.id,
        sourcerId: s.colleague.id,
        stage: 'REJECTED',
        maxStageReached: 3,
        teamLeadId: s.teamLead.id,
        tlDecision: 'PENDING',
        closedAt: NOW,
        closedBy: s.teamLead.id,
        closedReasonCode: 'TL_DECLINED_PROFILE',
        closedFromStage: 'SUBMITTED_TO_TL',
        tlRejectedAt: NOW,
        tlDecidedAt: NOW,
        tlDecidedBy: s.teamLead.id,
        handoverDueAt: NOW,
        handoverAt: at(6000),
        routed: true,
      });
      args.at(at(2000));
      const response = await undoBy(args, s.teamLead.identity)(passed.id, {
        expectedVersion: passed.version,
      });
      expect(response.status).toBe(409);
      expect((await problem(response)).code).toBe('PASSED_ON_TO_NEXT_TL');
    });
  });
});

describe('undo-close: who may undo [PIPE-05, D196 rule 6]', () => {
  it('refuses everyone who may not undo, with 403, 404 or 401 as the scope requires, and writes nothing', async () => {
    await fixture.run(async (args) => {
      const s = await declined(args);
      const a = await actors(args, s);
      args.at(at(2000));
      for (const [name, user, status] of [
        ['a Recruiter who only sourced', s.colleague, 403],
        ['HR', a.hr, 403],
        ['Head HR', a.headHr, 403],
        ['another Team Lead', a.otherTeamLead, 404],
        ['a Head Recruiter of another vertical', a.otherHead, 404],
        ['a Recruiter of another vertical', a.otherRecruiter, 404],
        ['Finance', a.finance, 404],
        ['an Admin at aal1', a.adminAal1, 401],
      ] as const) {
        const response = await undoBy(args, user.identity)(
          s.application.id,
          undo,
        );
        expect(response.status, name).toBe(status);
      }
      expect(await stored(args, s.application.id)).toMatchObject({
        stage: 'REJECTED',
        version: 2,
      });
      expect(await eventsOf(args, s.application.id)).toHaveLength(1);
    });
  });

  it('answers MFA_REQUIRED to an Admin at aal1', async () => {
    await fixture.run(async (args) => {
      const s = await declined(args);
      const admin = await addUser(args, 'ADMIN', null);
      const response = await undoBy(args, admin.identity)(
        s.application.id,
        undo,
      );
      expect(response.status).toBe(401);
      expect((await problem(response)).code).toBe('MFA_REQUIRED');
    });
  });

  it('gives no 5-second undo to a recruiter reject: the owner gets UNDO_NOT_AVAILABLE', async () => {
    await fixture.run(async (args) => {
      const s = await closeScenario(args, { stage: 'IN_WORK' });
      args.at(NOW);
      expect(
        (
          await closeRoutes(args, args.identity).reject(s.application.id, {
            expectedVersion: 1,
            reasonCode: 'SALARY_MISMATCH',
          })
        ).status,
      ).toBe(200);
      args.at(at(1000));
      const response = await undoBy(args, args.identity)(
        s.application.id,
        undo,
      );
      expect(response.status).toBe(409);
      expect((await problem(response)).code).toBe('UNDO_NOT_AVAILABLE');
    });
  });

  it('lets the Head Recruiter undo a recruiter reject within 7 days, restoring the screening with its Meet link', async () => {
    await fixture.run(async (args) => {
      const s = await closeScenario(args, { stage: 'IN_WORK' });
      args.at(NOW);
      await closeRoutes(args, args.identity).reject(s.application.id, {
        expectedVersion: 1,
        reasonCode: 'SALARY_MISMATCH',
      });
      const [cancelled] = await interviewsOf(args, s.application.id);
      expect(cancelled).toMatchObject({ status: 'CANCELLED' });
      await backdate(args, s.application.id, at(-3 * 86_400_000));
      args.at(at(1000));
      const response = await undoBy(args, s.head.identity)(
        s.application.id,
        undo,
      );
      expect(response.status).toBe(200);
      const [restored] = await interviewsOf(args, s.application.id);
      expect(restored).toMatchObject({
        id: cancelled!.id,
        status: 'SCHEDULED',
        cancelledAt: null,
        meetUrl: cancelled!.meetUrl,
      });
      expect(await stored(args, s.application.id)).toMatchObject({
        stage: 'IN_WORK',
        closedAt: null,
        closedFromStage: null,
      });
      expect(
        (await eventsOf(args, s.application.id))[1]!.payload,
      ).toMatchObject({ via: 'UNDO_REJECT', window: '7D' });
      expect(await recounted(args, s.vacancyId)).toEqual({ IN_WORK: 1 });
    });
  });

  it('refuses the Head Recruiter after 7 Kyiv days, and keeps an accepted decision untouched on a reject undo', async () => {
    await fixture.run(async (args) => {
      const s = await closeScenario(args, { stage: 'SUBMITTED_TO_TL' });
      args.at(NOW);
      await closeRoutes(args, args.identity).reject(s.application.id, {
        expectedVersion: 1,
        reasonCode: 'SALARY_MISMATCH',
      });
      args.at(at(1000));
      await backdate(args, s.application.id, at(-8 * 86_400_000));
      const late = await undoBy(args, s.head.identity)(s.application.id, undo);
      expect((await problem(late)).code).toBe('UNDO_WINDOW_EXPIRED');
      await backdate(args, s.application.id, at(-7 * 86_400_000));
      const response = await undoBy(args, s.head.identity)(
        s.application.id,
        undo,
      );
      expect(response.status).toBe(200);
      const row = await stored(args, s.application.id);
      expect(row).toMatchObject({
        tlDecision: 'ACCEPTED',
        tlDecidedBy: s.teamLead.id,
        tlRemindOn: '2026-11-17',
        tlEscalateOn: '2026-11-19',
      });
    });
  });

  it('recomputes the reminders from the undo day in working days: Friday gives Tuesday and Thursday', async () => {
    await fixture.run(async (args) => {
      const s = await declined(args, FRIDAY);
      args.at(new Date(FRIDAY.getTime() + 1000));
      const response = await undoBy(args, s.head.identity)(
        s.application.id,
        undo,
      );
      expect(response.status).toBe(200);
      expect(await stored(args, s.application.id)).toMatchObject({
        tlRemindOn: '2026-11-24',
        tlEscalateOn: '2026-11-26',
      });
    });
  });

  it('gives a withdrawn application no undo: INVALID_TRANSITION for the Head Recruiter and nothing changes', async () => {
    await fixture.run(async (args) => {
      const s = await closeScenario(args, { stage: 'IN_WORK' });
      args.at(NOW);
      expect(
        (
          await closeRoutes(args, args.identity).withdraw(s.application.id, {
            expectedVersion: 1,
          })
        ).status,
      ).toBe(200);
      args.at(at(1000));
      const response = await undoBy(args, s.head.identity)(
        s.application.id,
        undo,
      );
      expect(response.status).toBe(409);
      expect((await problem(response)).code).toBe('INVALID_TRANSITION');
      expect(await stored(args, s.application.id)).toMatchObject({
        stage: 'WITHDRAWN',
        version: 2,
      });
    });
  });

  it('undoes a first-day no-show, a reason that no reject form offers [PROB-02]', async () => {
    await fixture.run(async (args) => {
      const s = await declined(args);
      await args.ctx.db
        .update(schema.application)
        .set({ closedReasonCode: 'FIRST_DAY_NO_SHOW' })
        .where(eq(schema.application.id, s.application.id));
      args.at(at(1000));
      const response = await undoBy(args, s.teamLead.identity)(
        s.application.id,
        undo,
      );
      expect(response.status).toBe(200);
      expect(await stored(args, s.application.id)).toMatchObject({
        stage: 'SUBMITTED_TO_TL',
        closedReasonCode: null,
      });
    });
  });

  it('refuses a system reason and an application that is not rejected', async () => {
    await fixture.run(async (args) => {
      const s = await declined(args);
      await args.ctx.db
        .update(schema.application)
        .set({ closedReasonCode: 'VACANCY_DELETED' })
        .where(eq(schema.application.id, s.application.id));
      args.at(at(1000));
      const system = await undoBy(args, s.head.identity)(
        s.application.id,
        undo,
      );
      expect(system.status).toBe(409);
      expect((await problem(system)).code).toBe('UNDO_NOT_AVAILABLE');
      const open = await pendingScenario(args);
      const notClosed = await undoBy(args, open.head.identity)(
        open.application.id,
        {
          expectedVersion: 1,
        },
      );
      expect(notClosed.status).toBe(409);
      expect((await problem(notClosed)).code).toBe('INVALID_TRANSITION');
    });
  });
});

describe('undo-close: contract [PIPE-05]', () => {
  it('answers 409 STALE_STATE for an old version and 400 for unknown fields or a missing key', async () => {
    await fixture.run(async (args) => {
      const s = await declined(args);
      args.at(at(1000));
      const routes = undoBy(args, s.teamLead.identity);
      const stale = await routes(s.application.id, { expectedVersion: 1 });
      expect((await problem(stale)).code).toBe('STALE_STATE');
      expect(
        (await routes(s.application.id, { ...undo, extra: 1 })).status,
      ).toBe(400);
      expect((await routes(s.application.id, undo, null)).status).toBe(400);
      expect(
        (await routes(s.application.id, { ...undo, comment: 'a'.repeat(501) }))
          .status,
      ).toBe(400);
    });
  });

  it('replays one key with an identical answer, one event and refuses a changed body', async () => {
    await fixture.run(async (args) => {
      const s = await declined(args);
      args.at(at(1000));
      const routes = undoBy(args, s.teamLead.identity);
      const key = randomUUID();
      const first = await routes(s.application.id, undo, key);
      const second = await routes(s.application.id, undo, key);
      expect(second.status).toBe(200);
      expect(await second.json()).toEqual(await first.json());
      expect(await eventsOf(args, s.application.id)).toHaveLength(2);
      const reused = await routes(
        s.application.id,
        { ...undo, comment: COMMENT },
        key,
      );
      expect((await problem(reused)).code).toBe('IDEMPOTENCY_KEY_REUSED');
    });
  });

  it('limits undo-close to 30 candidate writes per user per minute with 429 RATE_LIMITED', async () => {
    await fixture.run(async (args) => {
      const api = undoBy(args, args.identity);
      for (let attempt = 0; attempt < 30; attempt++)
        expect((await api(randomUUID(), undo)).status).toBe(404);
      const limited = await api(randomUUID(), undo);
      expect(limited.status).toBe(429);
      expect((await problem(limited)).code).toBe('RATE_LIMITED');
    });
  });
});

describe('undo on a deleted candidate [PIPE-05, SEC-CORE-09]', () => {
  it('answers 404 and leaves the application closed', async () => {
    await fixture.run(async (args) => {
      const s = await declined(args);
      await args.ctx.db
        .update(schema.candidate)
        .set({
          deletedAt: at(1000),
          deletedBy: s.head.id,
          deleteReason: COMMENT,
        })
        .where(eq(schema.candidate.id, s.candidateId));
      args.at(at(3000));
      const response = await undoBy(args, s.teamLead.identity)(
        s.application.id,
        undo,
      );
      expect([response.status, (await problem(response)).code]).toEqual([
        404,
        'NOT_FOUND',
      ]);
      expect(await stored(args, s.application.id)).toMatchObject({
        stage: 'REJECTED',
        version: 2,
      });
    });
  });
});
