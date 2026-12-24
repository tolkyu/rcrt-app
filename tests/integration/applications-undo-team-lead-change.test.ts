import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import * as schema from '../../server/db/schema';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { listBoardColumn } from '../../server/services/application-board';
import {
  getCandidateCard,
  getCandidateHistory,
} from '../../server/services/candidate-card';
import { listMyTasks } from '../../server/services/tasks';
import { addUser, problem, type Args } from '../support/application-world';
import { createAuthFixture } from '../support/auth-fixture';
import {
  closeRoutes,
  closeScenario,
  eventsOf,
  interviewsOf,
  MEET,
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

const AT = new Date('2026-11-20T10:00:00Z');
const COMMENT = 'Помилка';
type Scenario = Awaited<ReturnType<typeof closeScenario>>;
type Later = 'TL_INTERVIEW' | 'POLYGRAPH';

const teamLeadContext = (args: Args, userId: string, verticalId: string) => ({
  ...args.ctx,
  identity: {
    authUserId: randomUUID(),
    sessionId: randomUUID(),
    aal: 'aal2' as const,
  },
  auth: buildAuthContext({
    userId: userId as UserId,
    roles: [{ role: 'TEAM_LEAD', verticalId }],
    aal: 'aal2',
    timezone: 'Europe/Kyiv',
  }),
});

async function atStage(
  args: Args,
  s: Scenario,
  stage: Later,
  decidedBy: string,
) {
  const id = s.application.id;
  await args.ctx.db
    .update(schema.application)
    .set({
      stage,
      maxStageReached: stage === 'TL_INTERVIEW' ? 4 : 5,
      tlDecidedBy: decidedBy,
      tlDecidedFor: s.teamLead.id,
    })
    .where(eq(schema.application.id, id));
  const held = stage === 'POLYGRAPH';
  await args.ctx.db.insert(schema.interview).values({
    applicationId: id,
    kind: 'TL_INTERVIEW',
    status: held ? 'COMPLETED' : 'SCHEDULED',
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
  });
  await recountStageCounts(args.ctx.db);
}

const changeTeamLead = (args: Args, s: Scenario, teamLeadId: string | null) =>
  args.ctx.db
    .update(schema.vacancy)
    .set({ teamLeadId })
    .where(eq(schema.vacancy.id, s.vacancyId));

async function rejectThenUndo(args: Args, s: Scenario) {
  const head = closeRoutes(args, s.head.identity);
  expect(
    (
      await head.reject(s.application.id, {
        expectedVersion: 1,
        reasonCode: 'SALARY_MISMATCH',
      })
    ).status,
  ).toBe(200);
  const next = await addUser(args, 'TEAM_LEAD', s.verticalId);
  await changeTeamLead(args, s, next.id);
  expect(
    (
      await decisionRoutes(args, s.head.identity).undo(s.application.id, {
        expectedVersion: 2,
        comment: COMMENT,
      })
    ).status,
  ).toBe(200);
  return next;
}

async function viewOf(
  args: Args,
  s: Scenario,
  userId: string,
  stage: Later | 'SUBMITTED_TO_TL',
) {
  const ctx = teamLeadContext(args, userId, s.verticalId);
  const card = await getCandidateCard(ctx, s.candidateId).catch(
    (error: { status: number }) => error.status,
  );
  const column = await listBoardColumn(ctx, stage, {
    verticalId: s.verticalId,
    mine: false,
  });
  const tasks = await listMyTasks(ctx);
  return {
    card:
      typeof card === 'number'
        ? card
        : card.applications.map((item) => item.onBehalf),
    board: column.items.some((item) => item.id === s.application.id),
    recorded: serialized(tasks).includes('TL_RECORDED'),
  };
}

const interviewerOf = async (args: Args, id: string) =>
  (await interviewsOf(args, id)).find((row) => row.kind === 'TL_INTERVIEW')!
    .interviewerId;

describe('undo after the Team Lead of the vacancy changed [D189, D196]', () => {
  it.each(['TL_INTERVIEW', 'POLYGRAPH'] as const)(
    'moves the application at %s to the current Team Lead, who does not inherit an accept recorded for the earlier one',
    async (stage) => {
      await fixture.run(async (args) => {
        const s = await closeScenario(args, { stage: 'SUBMITTED_TO_TL' });
        await atStage(args, s, stage, s.head.id);
        expect((await viewOf(args, s, s.teamLead.id, stage)).recorded).toBe(
          true,
        );
        const next = await rejectThenUndo(args, s);
        expect(await stored(args, s.application.id)).toMatchObject({
          stage,
          teamLeadId: next.id,
          tlDecidedBy: s.head.id,
          tlDecidedFor: s.teamLead.id,
        });
        expect(await interviewerOf(args, s.application.id)).toBe(
          stage === 'TL_INTERVIEW' ? next.id : s.teamLead.id,
        );
        expect(await viewOf(args, s, next.id, stage)).toEqual({
          card: [true],
          board: true,
          recorded: false,
        });
        expect(await viewOf(args, s, s.teamLead.id, stage)).toEqual({
          card: 404,
          board: false,
          recorded: false,
        });
      });
    },
  );

  it.each(['TL_INTERVIEW', 'POLYGRAPH'] as const)(
    'never turns the own accept of the earlier Team Lead into an on-behalf one at %s',
    async (stage) => {
      await fixture.run(async (args) => {
        const s = await closeScenario(args, { stage: 'SUBMITTED_TO_TL' });
        await atStage(args, s, stage, s.teamLead.id);
        const next = await rejectThenUndo(args, s);
        expect(await viewOf(args, s, next.id, stage)).toEqual({
          card: [false],
          board: true,
          recorded: false,
        });
      });
    },
  );

  it('gives the reopened interview to the current Team Lead on a move back from polygraph', async () => {
    await fixture.run(async (args) => {
      const s = await closeScenario(args, { stage: 'SUBMITTED_TO_TL' });
      await atStage(args, s, 'POLYGRAPH', s.teamLead.id);
      const next = await rejectThenUndo(args, s);
      expect(
        (
          await closeRoutes(args, s.head.identity).moveBack(s.application.id, {
            expectedVersion: 3,
            comment: COMMENT,
          })
        ).status,
      ).toBe(200);
      expect(await interviewerOf(args, s.application.id)).toBe(next.id);
    });
  });

  it.each(['TL_INTERVIEW', 'POLYGRAPH'] as const)(
    'refuses the undo to %s while the vacancy has no Team Lead',
    async (stage) => {
      await fixture.run(async (args) => {
        const s = await closeScenario(args, { stage: 'SUBMITTED_TO_TL' });
        await atStage(args, s, stage, s.teamLead.id);
        const head = closeRoutes(args, s.head.identity);
        await head.reject(s.application.id, {
          expectedVersion: 1,
          reasonCode: 'SALARY_MISMATCH',
        });
        await changeTeamLead(args, s, null);
        const response = await decisionRoutes(args, s.head.identity).undo(
          s.application.id,
          { expectedVersion: 2, comment: COMMENT },
        );
        expect(response.status).toBe(409);
        expect((await problem(response)).code).toBe('VACANCY_HAS_NO_TEAM_LEAD');
      });
    },
  );
});

describe('the decline reason belongs to the Team Lead of that decision [STORY-HIST-01-1, D188]', () => {
  const reasonOf = async (args: Args, s: Scenario, userId: string) =>
    serialized(
      await getCandidateHistory(
        teamLeadContext(args, userId, s.verticalId),
        s.candidateId,
        { filter: 'all' },
      ),
    );

  it('shows him the reason of a decline recorded on his behalf and nothing to the next Team Lead', async () => {
    await fixture.run(async (args) => {
      const s = await pendingScenario(args);
      const response = await decisionRoutes(args, s.head.identity).decline(
        s.application.id,
        { expectedVersion: 1, reasonCode: 'SALARY_MISMATCH' },
      );
      expect(response.status).toBe(200);
      const own = await reasonOf(args, s, s.teamLead.id);
      expect(own).toContain('SALARY_MISMATCH');
      expect(own).not.toContain('teamLeadId');
      expect(
        (await eventsOf(args, s.application.id)).find(
          (event) => event.type === 'application.stage_changed',
        )!.payload,
      ).toMatchObject({ teamLeadId: s.teamLead.id, onBehalf: true });

      const next = await addUser(args, 'TEAM_LEAD', s.verticalId);
      await args.ctx.db
        .update(schema.application)
        .set({ teamLeadId: next.id })
        .where(eq(schema.application.id, s.application.id));
      expect(await reasonOf(args, s, next.id)).not.toContain('SALARY_MISMATCH');
    });
  });

  it('keeps the actor rule for a decline event without a stored Team Lead', async () => {
    await fixture.run(async (args) => {
      const s = await pendingScenario(args);
      await args.ctx.db.insert(schema.entityEvent).values({
        occurredAt: AT,
        actorKind: 'USER',
        actorId: s.head.id,
        type: 'application.stage_changed',
        verticalId: s.verticalId,
        candidateId: s.candidateId,
        applicationId: s.application.id,
        subjectType: 'application',
        subjectId: s.application.id,
        payload: {
          v: 1,
          from: 'SUBMITTED_TO_TL',
          to: 'REJECTED',
          via: 'TL_DECLINE',
          reasonCode: 'SALARY_MISMATCH',
          onBehalf: true,
        },
      });
      expect(await reasonOf(args, s, s.teamLead.id)).not.toContain(
        'SALARY_MISMATCH',
      );
    });
  });
});
