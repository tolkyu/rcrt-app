import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadAuthContext } from '../../server/context/request-context';
import { getCandidateCard } from '../../server/services/candidate-card';
import {
  addUser,
  type Args,
  type Identity,
} from '../support/application-world';
import { createAuthFixture } from '../support/auth-fixture';
import { forceScenario } from '../support/force-world';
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

async function cardOf(args: Args, identity: Identity, candidateId: string) {
  const ctx = {
    ...args.ctx,
    identity,
    auth: await loadAuthContext(args.ctx.db, identity, args.ctx.clock),
  };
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

  it('omits the field for every other reader', async () => {
    await fixture.run(async (args) => {
      const s = await forceScenario(args);
      const head = await cardOf(args, s.head.identity, s.candidateId);
      expect(head).not.toHaveProperty('forceTargets');
      expect(head.teamLeadName ?? null).toBeNull();
      const finance = await addUser(args, 'FINANCE', null);
      const read = await cardOf(args, finance.identity, s.candidateId).catch(
        () => null,
      );
      if (read) expect(read).not.toHaveProperty('forceTargets');
    });
  });

  it('omits the field for an Admin without the second factor', async () => {
    await fixture.run(async (args) => {
      const s = await forceScenario(args);
      const weak = await addUser(args, 'ADMIN', null, { aal: 'aal1' });
      const read = await cardOf(args, weak.identity, s.candidateId).catch(
        () => null,
      );
      if (read) expect(read).not.toHaveProperty('forceTargets');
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
