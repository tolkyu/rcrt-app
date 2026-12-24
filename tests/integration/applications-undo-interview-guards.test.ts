import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as Permissions from '../../server/authz/permissions';
import * as schema from '../../server/db/schema';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { createAuthFixture } from '../support/auth-fixture';
import { closeScenario, interviewsOf, MEET } from '../support/close-world';
import type { Args } from '../support/application-world';
import { decisionRoutes } from '../support/decision-world';
import { startJwksFixture } from '../unit/auth/jwks-fixture';

vi.mock('../../server/authz/permissions', async (importOriginal) => {
  const actual = await importOriginal<typeof Permissions>();
  return {
    ...actual,
    PERMISSIONS: {
      ...actual.PERMISSIONS,
      'application.interview.reject':
        actual.PERMISSIONS['application.force_move'],
    },
  };
});

let jwks: Awaited<ReturnType<typeof startJwksFixture>>;
let fixture: ReturnType<typeof createAuthFixture>;
beforeAll(async () => {
  jwks = await startJwksFixture();
  fixture = createAuthFixture(jwks);
});
afterAll(async () => {
  await Promise.all([jwks.stop(), fixture.close()]);
});

async function rejectedAtInterview(args: Args, closer: 'owner' | 'teamLead') {
  const s = await closeScenario(args, { stage: 'SUBMITTED_TO_TL' });
  const now = args.ctx.clock.now();
  const closedBy = closer === 'owner' ? args.user.id : s.teamLead.id;
  await args.ctx.db
    .update(schema.application)
    .set({
      stage: 'REJECTED',
      maxStageReached: 4,
      closedAt: now,
      closedBy,
      closedFromStage: 'TL_INTERVIEW',
      closedReasonCode: 'TL_INTERVIEW_FAILED',
      tlRejectedAt: now,
      handoverDueAt: new Date(now.getTime() + 5000),
    })
    .where(eq(schema.application.id, s.application.id));
  await args.ctx.db.insert(schema.interview).values({
    applicationId: s.application.id,
    kind: 'TL_INTERVIEW',
    status: 'COMPLETED',
    meetUrl: MEET,
    scheduledAt: now,
    interviewerId: s.teamLead.id,
    createdBy: args.user.id,
    result: 'REJECT',
    resultRecordedBy: closedBy,
    completedAt: now,
  });
  await recountStageCounts(args.ctx.db);
  return s;
}

describe('the 5 second undo at the interview needs interview.reject [ADR-025 §6]', () => {
  it.each(['owner', 'teamLead'] as const)(
    'refuses a closing %s who holds only the Team Lead decision rights',
    async (closer) => {
      await fixture.run(async (args) => {
        const s = await rejectedAtInterview(args, closer);
        const identity =
          closer === 'owner' ? args.identity : s.teamLead.identity;
        const response = await decisionRoutes(args, identity).undo(
          s.application.id,
          { expectedVersion: 1 },
        );
        expect(response.status).toBe(403);
        expect(
          (await interviewsOf(args, s.application.id)).find(
            (row) => row.kind === 'TL_INTERVIEW',
          ),
        ).toMatchObject({ status: 'COMPLETED' });
      });
    },
  );
});
