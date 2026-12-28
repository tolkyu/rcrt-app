import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { loadAuthContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { requestReschedule } from '../../server/services/application-reschedule';
import { getCancellationText } from '../../server/services/cancellation-text';
import { NotFoundError, UnauthenticatedError } from '../../server/http/errors';
import {
  getCandidateCard,
  getCandidateHistory,
} from '../../server/services/candidate-card';
import {
  addUser,
  type Args,
  type Identity,
} from '../support/application-world';
import { createAuthFixture } from '../support/auth-fixture';
import { interviewsOf, stored } from '../support/close-world';
import {
  addAttempt,
  forceBody,
  forceScenario,
  FORCE_AT,
  FORCE_COMMENT,
} from '../support/force-world';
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

const contextOf = async (args: Args, identity: Identity) => ({
  ...args.ctx,
  identity,
  auth: await loadAuthContext(args.ctx.db, identity, args.ctx.clock),
});

async function cardOf(args: Args, identity: Identity, candidateId: string) {
  const ctx = await contextOf(args, identity);
  const card = await getCandidateCard(ctx, candidateId);
  return card.applications[0]!;
}

describe('card force targets [PIPE-02]', () => {
  it('sends the targets and the Team Lead name to the Admin at NEW', async () => {
    await fixture.run(async (args) => {
      const s = await forceScenario(args);
      const card = await cardOf(args, s.admin.identity, s.candidateId);
      expect(card.forceTargets).toEqual([
        'SUBMITTED_TO_TL',
        'TL_INTERVIEW',
        'POLYGRAPH',
      ]);
      expect(card.teamLeadName).toEqual(expect.any(String));
    });
  });

  it.each(['RECRUITER', 'HEAD_RECRUITER', 'TEAM_LEAD', 'HR'] as const)(
    'gives a %s no targets and no Team Lead name at NEW',
    async (role) => {
      await fixture.run(async (args) => {
        const s = await forceScenario(args);
        const identity = {
          RECRUITER: args.identity,
          HEAD_RECRUITER: s.head.identity,
          TEAM_LEAD: s.teamLead.identity,
          HR: (await addUser(args, 'HR', s.verticalId)).identity,
        }[role];
        const read = await cardOf(args, identity, s.candidateId).then(
          (card) => ({
            targets: card?.forceTargets ?? null,
            teamLeadName: card?.teamLeadName ?? null,
          }),
          (error: Error) => error.constructor.name,
        );
        expect(read).toEqual(
          role === 'TEAM_LEAD' || role === 'HR'
            ? 'NotFoundError'
            : { targets: null, teamLeadName: null },
        );
      });
    },
  );

  it('refuses the card to Finance', async () => {
    await fixture.run(async (args) => {
      const s = await forceScenario(args);
      const finance = await addUser(args, 'FINANCE', null);
      await expect(
        cardOf(args, finance.identity, s.candidateId),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  it('refuses the card to an Admin without the second factor', async () => {
    await fixture.run(async (args) => {
      const s = await forceScenario(args);
      const weak = await addUser(args, 'ADMIN', null);
      await expect(
        cardOf(args, weak.identity, s.candidateId),
      ).rejects.toBeInstanceOf(UnauthenticatedError);
    });
  });

  it('omits the field when nothing is left to force', async () => {
    await fixture.run(async (args) => {
      const s = await forceScenario(args, { stage: 'OFFER' });
      const card = await cardOf(args, s.admin.identity, s.candidateId);
      expect(card).not.toHaveProperty('forceTargets');
    });
  });
});

describe('force move reason in the candidate history [ADR-031 §5]', () => {
  it('shows it to the readers of the application and to nobody else', async () => {
    await fixture.run(async (args) => {
      const s = await forceScenario(args);
      args.at(FORCE_AT);
      const moved = await s.force(
        s.application.id,
        forceBody('SUBMITTED_TO_TL'),
      );
      expect(moved.status).toBe(200);
      const people = {
        admin: s.admin.identity,
        owner: args.identity,
        head: s.head.identity,
        teamLead: s.teamLead.identity,
        hr: (await addUser(args, 'HR', s.verticalId)).identity,
        finance: (await addUser(args, 'FINANCE', null)).identity,
      };
      const seen: Record<string, string | null> = {};
      for (const [name, identity] of Object.entries(people))
        seen[name] = await contextOf(args, identity)
          .then((ctx) =>
            getCandidateHistory(ctx, s.candidateId, { filter: 'stages' }),
          )
          .then(
            (page) =>
              page.items.find((item) => item.type === 'application.force_moved')
                ?.comment ?? null,
            (error: Error) => error.constructor.name,
          );
      expect(seen).toEqual({
        admin: FORCE_COMMENT,
        owner: FORCE_COMMENT,
        head: FORCE_COMMENT,
        teamLead: FORCE_COMMENT,
        hr: 'NotFoundError',
        finance: 'NotFoundError',
      });
    });
  });
});

describe('force move to the offer with an open interview [PIPE-02, D209]', () => {
  it('cancels the interview and the reschedule request and offers the message', async () => {
    await fixture.run(async (args) => {
      const s = await forceScenario(args);
      args.at(FORCE_AT);
      const first = await s.force(s.application.id, forceBody('TL_INTERVIEW'));
      expect(first.status).toBe(200);
      await requestReschedule(
        await contextOf(args, s.teamLead.identity),
        s.application.id,
        {
          expectedVersion: 2,
          slots: [{ startsAt: '2026-11-21T10:00:00.000Z' }],
          comment: FORCE_COMMENT,
        },
        randomUUID(),
      );
      await addAttempt(args, {
        applicationId: s.application.id,
        verticalId: s.verticalId,
        userId: s.colleague.id,
      });
      const { version } = await stored(args, s.application.id);
      const second = await s.force(
        s.application.id,
        forceBody('OFFER', { expectedVersion: version }),
      );
      expect(second.status).toBe(200);
      expect(
        (await interviewsOf(args, s.application.id)).map((row) => row.status),
      ).toEqual(['CANCELLED']);
      const requests = await args.ctx.db
        .select({ status: schema.rescheduleRequest.status })
        .from(schema.rescheduleRequest)
        .where(eq(schema.rescheduleRequest.applicationId, s.application.id));
      expect(requests).toEqual([{ status: 'CANCELLED' }]);
      const admin = await contextOf(args, s.admin.identity);
      expect(await getCancellationText(admin, s.application.id)).toEqual({
        text: expect.any(String),
      });
      const card = await cardOf(args, s.admin.identity, s.candidateId);
      expect(card.canManageInterview).toBe(true);
    });
  });
});
