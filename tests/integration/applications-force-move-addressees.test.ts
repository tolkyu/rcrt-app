import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadAuthContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { getCandidateHistory } from '../../server/services/candidate-card';
import { listVacancyHistoryPage } from '../../server/services/vacancy-history';
import { addUser, type Args } from '../support/application-world';
import { createAuthFixture } from '../support/auth-fixture';
import {
  addAttempt,
  forceBody,
  forcedEventsOf,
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

type Scenario = Awaited<ReturnType<typeof forceScenario>>;

const moved = async (args: Args, s: Scenario, to: string) => {
  args.at(FORCE_AT);
  expect((await s.force(s.application.id, forceBody(to))).status).toBe(200);
  const [event] = await forcedEventsOf(args, s.application.id);
  return event!.payload as { recipientUserIds?: string[] };
};

const sorted = (ids: readonly string[]) => [...ids].sort();

const assigned = (
  args: Args,
  s: Scenario,
  values: Partial<typeof schema.application.$inferInsert>,
) =>
  args.ctx.db
    .update(schema.application)
    .set(values)
    .where(eq(schema.application.id, s.application.id));

const polygraphHr = async (
  args: Args,
  s: Scenario,
  status: 'ASSIGNED' | 'SCHEDULED',
) => {
  const hr = await addUser(args, 'HR', s.verticalId);
  const target = { applicationId: s.application.id, verticalId: s.verticalId };
  await addAttempt(args, { ...target, userId: hr.id });
  await addAttempt(
    args,
    { ...target, userId: hr.id },
    { attemptNo: 2, status, result: false },
  );
  return hr.id;
};

describe('force move stores the addressees of later notices [PIPE-02, D300]', () => {
  it.each([
    ['NEW', 'SUBMITTED_TO_TL'],
    ['IN_WORK', 'TL_INTERVIEW'],
    ['TL_INTERVIEW', 'POLYGRAPH'],
  ] as const)(
    'names the owner and the Team Lead from %s',
    async (stage, to) => {
      await fixture.run(async (args) => {
        const s = await forceScenario(args, { stage });
        const target = to === 'POLYGRAPH' ? 'OFFER' : to;
        if (target === 'OFFER')
          await addAttempt(args, {
            applicationId: s.application.id,
            verticalId: s.verticalId,
            userId: s.colleague.id,
          });
        const payload = await moved(args, s, target);
        expect(sorted(payload.recipientUserIds!)).toEqual(
          sorted([s.ownerId, s.teamLead.id]),
        );
        expect(JSON.stringify(payload)).not.toContain(FORCE_COMMENT);
      });
    },
  );

  it.each([
    ['SCHEDULED', true],
    ['ASSIGNED', false],
  ] as const)(
    'names the HR of a cancelled %s polygraph: %s',
    async (status, named) => {
      await fixture.run(async (args) => {
        const s = await forceScenario(args, { stage: 'POLYGRAPH' });
        const hrId = await polygraphHr(args, s, status);
        const payload = await moved(args, s, 'OFFER');
        expect(sorted(payload.recipientUserIds!)).toEqual(
          sorted([s.ownerId, s.teamLead.id, ...(named ? [hrId] : [])]),
        );
      });
    },
  );

  it('adds nothing for a missing Team Lead', async () => {
    await fixture.run(async (args) => {
      const s = await forceScenario(args, { stage: 'POLYGRAPH' });
      await assigned(args, s, { teamLeadId: null });
      await addAttempt(args, {
        applicationId: s.application.id,
        verticalId: s.verticalId,
        userId: s.colleague.id,
      });
      const payload = await moved(args, s, 'OFFER');
      expect(payload.recipientUserIds).toEqual([s.ownerId]);
    });
  });

  it('leaves out the acting Admin and names a person once', async () => {
    await fixture.run(async (args) => {
      const s = await forceScenario(args, { stage: 'SUBMITTED_TO_TL' });
      await assigned(args, s, { teamLeadId: s.ownerId });
      await addAttempt(args, {
        applicationId: s.application.id,
        verticalId: s.verticalId,
        userId: s.colleague.id,
      });
      expect((await moved(args, s, 'OFFER')).recipientUserIds).toEqual([
        s.ownerId,
      ]);
    });
    await fixture.run(async (args) => {
      const s = await forceScenario(args);
      await assigned(args, s, { ownerId: s.admin.id });
      expect((await moved(args, s, 'POLYGRAPH')).recipientUserIds).toEqual([
        s.teamLead.id,
      ]);
    });
  });

  it('leaves out an inactive Team Lead', async () => {
    await fixture.run(async (args) => {
      const s = await forceScenario(args, { stage: 'TL_INTERVIEW' });
      await args.ctx.db
        .update(schema.appUser)
        .set({ isActive: false, deactivatedAt: FORCE_AT })
        .where(eq(schema.appUser.id, s.teamLead.id));
      await addAttempt(args, {
        applicationId: s.application.id,
        verticalId: s.verticalId,
        userId: s.colleague.id,
      });
      expect((await moved(args, s, 'OFFER')).recipientUserIds).toEqual([
        s.ownerId,
      ]);
    });
  });

  it('keeps the list out of both histories', async () => {
    await fixture.run(async (args) => {
      const s = await forceScenario(args);
      await moved(args, s, 'POLYGRAPH');
      const ctx = {
        ...args.ctx,
        identity: s.admin.identity,
        auth: await loadAuthContext(
          args.ctx.db,
          s.admin.identity,
          args.ctx.clock,
        ),
      };
      const pages = [
        await getCandidateHistory(ctx, s.candidateId, { filter: 'stages' }),
        await listVacancyHistoryPage(ctx, s.vacancyId, {}),
      ];
      for (const page of pages) {
        expect(page.items).toContainEqual(
          expect.objectContaining({
            type: 'application.force_moved',
            data: { from: 'NEW', to: 'POLYGRAPH' },
          }),
        );
        expect(JSON.stringify(page)).not.toContain('recipientUserIds');
      }
    });
  });
});
