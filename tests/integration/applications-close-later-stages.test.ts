import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildAuthContext } from '../../server/authz/context';
import type { RoleCode, UserId } from '../../server/authz/types';
import * as schema from '../../server/db/schema';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { listBoardColumn } from '../../server/services/application-board';
import { getCandidateCard } from '../../server/services/candidate-card';
import { listRejectionReasons } from '../../server/services/rejection-reasons';
import { addUser, problem, type Args } from '../support/application-world';
import { createAuthFixture } from '../support/auth-fixture';
import {
  auditsOf,
  closeRoutes,
  closeScenario,
  eventsOf,
  interviewsOf,
  MEET,
  placeApplication,
  recounted,
  stored,
} from '../support/close-world';
import { decisionRoutes } from '../support/decision-world';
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

const AT = new Date('2026-11-20T10:00:00Z');
const COMMENT = 'Помилка';
type Scenario = Awaited<ReturnType<typeof closeScenario>>;
type Later = 'TL_INTERVIEW' | 'POLYGRAPH';

async function atStage(
  args: Args,
  s: Scenario,
  stage: Later,
  options: { pending?: boolean } = {},
) {
  const placed = await placeApplication(args, s, 'SUBMITTED_TO_TL');
  const id = placed.application.id;
  await args.ctx.db
    .update(schema.application)
    .set({ stage, maxStageReached: stage === 'TL_INTERVIEW' ? 4 : 5 })
    .where(eq(schema.application.id, id));
  const held = stage === 'POLYGRAPH';
  const [row] = await args.ctx.db
    .insert(schema.interview)
    .values({
      applicationId: id,
      kind: 'TL_INTERVIEW',
      status: held
        ? 'COMPLETED'
        : options.pending
          ? 'RESCHEDULE_PENDING'
          : 'SCHEDULED',
      meetUrl: MEET,
      scheduledAt: AT,
      interviewerId: s.teamLead.id,
      createdBy: args.user.id,
      ...(held
        ? {
            result: 'PASS' as const,
            resultRecordedBy: s.teamLead.id,
            completedAt: AT,
          }
        : {}),
    })
    .returning({ id: schema.interview.id });
  if (options.pending)
    await args.ctx.db.insert(schema.rescheduleRequest).values({
      interviewId: row!.id,
      applicationId: id,
      requestedBy: s.teamLead.id,
      slots: [{ startsAt: '2026-11-25T10:00:00.000Z' }],
    });
  await recountStageCounts(args.ctx.db);
  return { id, candidateId: placed.candidateId, interviewId: row!.id };
}

const tlInterview = async (args: Args, id: string) =>
  (await interviewsOf(args, id)).find((row) => row.kind === 'TL_INTERVIEW')!;

const requestsOf = (args: Args, id: string) =>
  args.ctx.db
    .select()
    .from(schema.rescheduleRequest)
    .where(eq(schema.rescheduleRequest.applicationId, id));

const head = (args: Args, s: Scenario) => closeRoutes(args, s.head.identity);
const reject = { expectedVersion: 1, reasonCode: 'SALARY_MISMATCH' };

describe('close at the later stages [PIPE-02, ADR-025 §4]', () => {
  it.each(['reject', 'withdraw'] as const)(
    '%s cancels the interview and its open request, and undo restores only the interview',
    async (action) => {
      await fixture.run(async (args) => {
        const s = await closeScenario(args);
        const a = await atStage(args, s, 'TL_INTERVIEW', { pending: true });
        const response = await head(args, s)[action](
          a.id,
          action === 'reject' ? reject : { expectedVersion: 1 },
        );
        expect(response.status).toBe(200);
        const closed = await stored(args, a.id);
        expect(closed.closedFromStage).toBe('TL_INTERVIEW');
        expect(await tlInterview(args, a.id)).toMatchObject({
          status: 'CANCELLED',
          cancelledAt: closed.closedAt,
        });
        expect(await requestsOf(args, a.id)).toMatchObject([
          { status: 'CANCELLED', closedReason: 'CLOSED' },
        ]);
        await recounted(args, s.vacancyId);
        expect(await eventsOf(args, a.id)).toHaveLength(1);
        expect(await auditsOf(args, a.id)).toHaveLength(1);
        if (action === 'withdraw') return;

        const undone = await decisionRoutes(args, s.head.identity).undo(a.id, {
          expectedVersion: 2,
          comment: COMMENT,
        });
        expect(undone.status).toBe(200);
        expect(await stored(args, a.id)).toMatchObject({
          stage: 'TL_INTERVIEW',
          tlDecision: 'ACCEPTED',
          tlDecidedBy: s.teamLead.id,
        });
        expect(await tlInterview(args, a.id)).toMatchObject({
          status: 'SCHEDULED',
          cancelledAt: null,
          scheduleRevision: 2,
        });
        expect((await requestsOf(args, a.id))[0]!.status).toBe('CANCELLED');
        await recounted(args, s.vacancyId);
      });
    },
  );

  it('moves back from the interview, keeps the accept and cancels the interview', async () => {
    await fixture.run(async (args) => {
      const s = await closeScenario(args);
      const a = await atStage(args, s, 'TL_INTERVIEW', { pending: true });
      const response = await head(args, s).moveBack(a.id, {
        expectedVersion: 1,
        comment: COMMENT,
      });
      expect(response.status).toBe(200);
      expect(await stored(args, a.id)).toMatchObject({
        stage: 'SUBMITTED_TO_TL',
        tlDecision: 'ACCEPTED',
        tlDecidedBy: s.teamLead.id,
        maxStageReached: 3,
      });
      expect((await tlInterview(args, a.id)).status).toBe('CANCELLED');
      expect((await requestsOf(args, a.id))[0]!.closedReason).toBe('CLOSED');
      await recounted(args, s.vacancyId);
    });
  });

  it('moves back from polygraph, reopens the interview and keeps the result in history', async () => {
    await fixture.run(async (args) => {
      const s = await closeScenario(args);
      const a = await atStage(args, s, 'POLYGRAPH');
      await args.ctx.db.insert(schema.entityEvent).values({
        occurredAt: AT,
        actorKind: 'USER',
        actorId: s.teamLead.id,
        type: 'interview.result_recorded',
        verticalId: s.verticalId,
        candidateId: a.candidateId,
        applicationId: a.id,
        subjectType: 'application',
        subjectId: a.id,
        payload: {
          v: 1,
          kind: 'TL_INTERVIEW',
          interviewId: a.interviewId,
          result: 'PASS',
          onBehalf: false,
        },
      });
      const response = await head(args, s).moveBack(a.id, {
        expectedVersion: 1,
        comment: COMMENT,
      });
      expect(response.status).toBe(200);
      expect(await stored(args, a.id)).toMatchObject({
        stage: 'TL_INTERVIEW',
        maxStageReached: 4,
      });
      expect(await tlInterview(args, a.id)).toMatchObject({
        status: 'SCHEDULED',
        result: null,
        resultRecordedBy: null,
        completedAt: null,
        scheduleRevision: 2,
      });
      expect((await eventsOf(args, a.id)).map((event) => event.type)).toEqual([
        'interview.result_recorded',
        'application.stage_changed',
      ]);
      await recounted(args, s.vacancyId);
    });
  });

  it.each(['5S', '7D'] as const)(
    'undoes a failed Team Lead interview in the %s window and keeps the accept',
    async (window) => {
      await fixture.run(async (args) => {
        const s = await closeScenario(args);
        const a = await atStage(args, s, 'TL_INTERVIEW');
        const now = args.ctx.clock.now();
        await args.ctx.db
          .update(schema.interview)
          .set({
            status: 'COMPLETED',
            result: 'REJECT' as const,
            resultRecordedBy: s.teamLead.id,
            completedAt: now,
          })
          .where(eq(schema.interview.id, a.interviewId));
        await args.ctx.db
          .update(schema.application)
          .set({
            stage: 'REJECTED',
            closedAt: now,
            closedBy: s.teamLead.id,
            closedFromStage: 'TL_INTERVIEW',
            closedReasonCode: 'TL_INTERVIEW_FAILED',
            tlRejectedAt: now,
            handoverDueAt: new Date(now.getTime() + 5000),
          })
          .where(eq(schema.application.id, a.id));
        await recountStageCounts(args.ctx.db);
        const actor = window === '5S' ? s.teamLead : s.head;
        const response = await decisionRoutes(args, actor.identity).undo(a.id, {
          expectedVersion: 1,
          comment: COMMENT,
        });
        expect(response.status).toBe(200);
        expect(await stored(args, a.id)).toMatchObject({
          stage: 'TL_INTERVIEW',
          tlRejectedAt: null,
          handoverDueAt: null,
          tlDecidedBy: s.teamLead.id,
        });
        expect(await tlInterview(args, a.id)).toMatchObject({
          status: 'SCHEDULED',
          result: null,
          completedAt: null,
          scheduleRevision: 2,
        });
        await recounted(args, s.vacancyId);
      });
    },
  );

  it.each([
    ['a result recorded at another moment', true, -60_000],
    ['a rejection that was not a Team Lead rejection', false, 0],
  ] as const)(
    'leaves the completed interview alone on undo after %s',
    async (_name, byTeamLead, offsetMs) => {
      await fixture.run(async (args) => {
        const s = await closeScenario(args);
        const a = await atStage(args, s, 'TL_INTERVIEW');
        const now = args.ctx.clock.now();
        await args.ctx.db
          .update(schema.interview)
          .set({
            status: 'COMPLETED',
            result: 'REJECT' as const,
            resultRecordedBy: s.teamLead.id,
            completedAt: new Date(now.getTime() + offsetMs),
          })
          .where(eq(schema.interview.id, a.interviewId));
        await args.ctx.db
          .update(schema.application)
          .set({
            stage: 'REJECTED',
            closedAt: now,
            closedBy: s.teamLead.id,
            closedFromStage: 'TL_INTERVIEW',
            closedReasonCode: 'TL_INTERVIEW_FAILED',
            tlRejectedAt: byTeamLead ? now : null,
            handoverDueAt: byTeamLead ? new Date(now.getTime() + 5000) : null,
          })
          .where(eq(schema.application.id, a.id));
        await recountStageCounts(args.ctx.db);
        const response = await decisionRoutes(args, s.head.identity).undo(
          a.id,
          {
            expectedVersion: 1,
            comment: COMMENT,
          },
        );
        expect(response.status).toBe(200);
        expect(await tlInterview(args, a.id)).toMatchObject({
          status: 'COMPLETED',
          result: 'REJECT',
          scheduleRevision: 1,
        });
      });
    },
  );
});

const ROLES = [
  'ADMIN',
  'HEAD_RECRUITER',
  'RECRUITER',
  'HEAD_HR',
  'HR',
  'TEAM_LEAD',
  'FINANCE',
] as const;

describe('order of refusal over HTTP at the later stages [VIS-01, VIS-02, ADR-025 §6]', () => {
  it.each([
    ['reject', 'TL_INTERVIEW', '200 200 200 404 404 403 404'],
    ['reject', 'POLYGRAPH', '200 200 403 200 200 403 404'],
    ['withdraw', 'TL_INTERVIEW', '200 200 200 403 403 403 404'],
    ['withdraw', 'POLYGRAPH', '200 200 200 403 403 403 404'],
    ['moveBack', 'TL_INTERVIEW', '200 200 403 404 403 403 404'],
    ['moveBack', 'POLYGRAPH', '200 200 403 200 403 403 404'],
    ['undo', 'TL_INTERVIEW', '200 200 403 403 403 403 404'],
  ] as const)('%s from %s', async (action, stage, expected) => {
    await fixture.run(async (args) => {
      const s = await closeScenario(args);
      const identities = {
        ADMIN: (await addUser(args, 'ADMIN', null, { aal: 'aal2' })).identity,
        HEAD_RECRUITER: s.head.identity,
        RECRUITER: args.identity,
        HEAD_HR: (await addUser(args, 'HEAD_HR', s.verticalId)).identity,
        HR: (await addUser(args, 'HR', s.verticalId)).identity,
        TEAM_LEAD: s.teamLead.identity,
        FINANCE: (await addUser(args, 'FINANCE', null)).identity,
      };
      const statuses: number[] = [];
      for (const role of ROLES) {
        const a = await atStage(args, s, stage);
        const routes = closeRoutes(args, identities[role]);
        const version = { expectedVersion: 1 };
        if (action === 'undo') {
          await head(args, s).reject(a.id, reject);
          const response = await decisionRoutes(args, identities[role]).undo(
            a.id,
            { expectedVersion: 2, comment: COMMENT },
          );
          statuses.push(response.status);
          continue;
        }
        const response = await routes[action](
          a.id,
          action === 'reject'
            ? reject
            : action === 'moveBack'
              ? { ...version, comment: COMMENT }
              : version,
        );
        statuses.push(response.status);
      }
      expect(statuses.join(' ')).toBe(expected);
    });
  });

  it('refuses a right held only in another vertical: Recruiter here, HR there, own application at polygraph', async () => {
    await fixture.run(async (args) => {
      const s = await closeScenario(args);
      const a = await atStage(args, s, 'POLYGRAPH');
      const other = crypto.randomUUID();
      await args.ctx.db
        .insert(schema.vertical)
        .values({ id: other, name: `Вертикаль ${other}` });
      await args.ctx.db
        .insert(schema.userRole)
        .values({ userId: args.user.id, role: 'HR', verticalId: other });
      const response = await closeRoutes(args, args.identity).reject(
        a.id,
        reject,
      );
      expect(response.status).toBe(403);
      expect((await problem(response)).code).toBe('FORBIDDEN');
      expect((await stored(args, a.id)).stage).toBe('POLYGRAPH');
    });
  });
});

describe('a right of another role never widens to a sourced application [VIS-01, ADR-025 §6]', () => {
  it.each(['HR', 'HEAD_HR'] as const)(
    'refuses %s plus Recruiter who only sourced the application: reject, withdraw, move back and undo',
    async (role) => {
      await fixture.run(async (args) => {
        const s = await closeScenario(args);
        const both = await addUser(args, role, s.verticalId, { aal: 'aal2' });
        await args.ctx.db.insert(schema.userRole).values({
          userId: both.id,
          role: 'RECRUITER',
          verticalId: s.verticalId,
        });
        const sourced = (stage: Later) =>
          atStage(args, { ...s, sourcerId: both.id }, stage);
        const a = await sourced('TL_INTERVIEW');
        const routes = closeRoutes(args, both.identity);
        const attempts = {
          reject: () => routes.reject(a.id, reject),
          withdraw: () => routes.withdraw(a.id, { expectedVersion: 1 }),
          moveBack: () =>
            routes.moveBack(a.id, { expectedVersion: 1, comment: COMMENT }),
        };
        for (const [name, attempt] of Object.entries(attempts))
          expect((await attempt()).status, name).toBe(403);
        expect(await stored(args, a.id)).toMatchObject({
          stage: 'TL_INTERVIEW',
          version: 1,
        });

        await head(args, s).reject(a.id, reject);
        const undone = await decisionRoutes(args, both.identity).undo(a.id, {
          expectedVersion: 2,
          comment: COMMENT,
        });
        expect(undone.status).toBe(403);
        expect((await stored(args, a.id)).stage).toBe('REJECTED');

        const atPolygraph = await sourced('POLYGRAPH');
        expect((await routes.reject(atPolygraph.id, reject)).status).toBe(200);
      });
    },
  );
});

const serviceContext = (
  args: Args,
  userId: string,
  role: RoleCode,
  verticalId: string,
) => ({
  ...args.ctx,
  identity: {
    authUserId: crypto.randomUUID(),
    sessionId: crypto.randomUUID(),
    aal: 'aal2' as const,
  },
  auth: buildAuthContext({
    userId: userId as UserId,
    roles: [{ role, verticalId }],
    aal: 'aal2',
    timezone: 'Europe/Kyiv',
  }),
});

describe('card and board flags at the later stages [ADR-025 §14.1]', () => {
  it('offers close and move back per stage on the card and keeps the board without them', async () => {
    await fixture.run(async (args) => {
      const s = await closeScenario(args);
      const hr = await addUser(args, 'HR', s.verticalId);
      const interview = await atStage(args, s, 'TL_INTERVIEW');
      const polygraph = await atStage(args, s, 'POLYGRAPH');
      const flags = async (
        a: { id: string; candidateId: string },
        userId: string,
        role: RoleCode,
        stage: Later,
      ) => {
        const ctx = serviceContext(args, userId, role, s.verticalId);
        const card = await getCandidateCard(ctx, a.candidateId);
        const app = card.applications.find((item) => item.id === a.id)!;
        const column = await listBoardColumn(ctx, stage, {
          verticalId: s.verticalId,
          mine: false,
        });
        return {
          reject: app.canReject,
          withdraw: app.canWithdraw,
          card: app.actions.map((item) => item.action),
          board: column.items
            .find((item) => item.id === a.id)!
            .actions.map((item) => item.action),
        };
      };
      expect(
        await flags(interview, s.head.id, 'HEAD_RECRUITER', 'TL_INTERVIEW'),
      ).toEqual({
        reject: true,
        withdraw: true,
        card: ['REJECT', 'WITHDRAW', 'MOVE_BACK', 'INTERVIEW_UPDATE'],
        board: ['REJECT', 'WITHDRAW'],
      });
      expect(
        await flags(polygraph, args.user.id, 'RECRUITER', 'POLYGRAPH'),
      ).toEqual({
        reject: false,
        withdraw: true,
        card: ['WITHDRAW'],
        board: ['WITHDRAW'],
      });
      expect(await flags(polygraph, hr.id, 'HR', 'POLYGRAPH')).toEqual({
        reject: true,
        withdraw: false,
        card: ['REJECT'],
        board: [],
      });
      const reasons = await listRejectionReasons(
        serviceContext(args, hr.id, 'HR', s.verticalId),
        { audience: 'HR' },
      );
      expect(reasons).toEqual(
        await listRejectionReasons(
          serviceContext(args, s.head.id, 'HEAD_RECRUITER', s.verticalId),
          {},
        ),
      );
    });
  });
});

describe('the reason list of the polygraph reject dialog [ADR-025 §6]', () => {
  it('needs application.reject.hr: the owning Recruiter gets 403', async () => {
    await fixture.run(async (args) => {
      const s = await closeScenario(args);
      await expect(
        listRejectionReasons(
          serviceContext(args, args.user.id, 'RECRUITER', s.verticalId),
          { audience: 'HR' },
        ),
      ).rejects.toMatchObject({ status: 403 });
    });
  });
});
