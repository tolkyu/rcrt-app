import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../../server/db/schema';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import {
  addUser,
  addVertical,
  problem,
  type Args,
} from '../support/application-world';
import { createAuthFixture } from '../support/auth-fixture';
import { eventsOf, recounted, stored } from '../support/close-world';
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
const after = (ms: number) => new Date(NOW.getTime() + ms);
const decline = { expectedVersion: 1, reasonCode: 'TL_DECLINED_PROFILE' };

type Scenario = Awaited<ReturnType<typeof pendingScenario>>;

async function declined(args: Args) {
  const s = await pendingScenario(args);
  args.at(NOW);
  const response = await decisionRoutes(args, s.teamLead.identity).decline(
    s.application.id,
    decline,
  );
  expect(response.status).toBe(200);
  return s;
}

const handedOver = async (args: Args, s: Scenario) =>
  (await eventsOf(args, s.application.id)).filter(
    ({ type }) => type === 'application.handed_over',
  );

const changes = async (args: Args, s: Scenario) =>
  (
    await args.ctx.db
      .select()
      .from(schema.changeFeed)
      .where(
        and(
          eq(schema.changeFeed.entityId, s.application.id),
          eq(schema.changeFeed.kind, 'handed_over'),
        ),
      )
  ).length;

describe('POST /api/v1/applications/{id}/handover [PIPE-07, D179, D180]', () => {
  it('changes nothing one millisecond before the due time and finalizes exactly at it, once', async () => {
    await fixture.run(async (args) => {
      const s = await declined(args);
      const routes = decisionRoutes(args, args.identity);

      args.at(after(4999));
      const early = await routes.handover(s.application.id);
      expect(early.status).toBe(200);
      expect(await early.json()).toMatchObject({
        id: s.application.id,
        stage: 'REJECTED',
      });
      expect((await stored(args, s.application.id)).handoverAt).toBeNull();
      expect(await handedOver(args, s)).toHaveLength(0);

      args.at(after(5000));
      expect((await routes.handover(s.application.id)).status).toBe(200);
      const row = await stored(args, s.application.id);
      expect(row.handoverAt).toEqual(after(5000));
      expect(row).toMatchObject({
        version: 2,
        stage: 'REJECTED',
        routed: false,
      });
      expect(row.updatedAt).toEqual(NOW);
      const events = await handedOver(args, s);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        actorId: null,
        actorKind: 'SYSTEM',
        payload: { v: 1 },
        vacancyId: s.vacancyId,
        candidateId: s.candidateId,
      });
      expect(await changes(args, s)).toBe(1);

      args.at(after(60_000));
      expect((await routes.handover(s.application.id)).status).toBe(200);
      expect(await handedOver(args, s)).toHaveLength(1);
      expect(await changes(args, s)).toBe(1);
      expect((await stored(args, s.application.id)).handoverAt).toEqual(
        after(5000),
      );
      expect(await recounted(args, s.vacancyId)).toEqual({ REJECTED: 1 });
    });
  });

  it.each([
    ['the owning Recruiter', 'owner'],
    ['the Team Lead', 'teamLead'],
    ['the Head Recruiter', 'head'],
    ['a Recruiter who only sourced the candidate', 'colleague'],
  ] as const)('lets %s finalize', async (_name, who) => {
    await fixture.run(async (args) => {
      const s = await declined(args);
      args.at(after(5000));
      const identity = {
        owner: args.identity,
        teamLead: s.teamLead.identity,
        head: s.head.identity,
        colleague: s.colleague.identity,
      }[who];
      expect(
        (await decisionRoutes(args, identity).handover(s.application.id))
          .status,
      ).toBe(200);
      expect(await handedOver(args, s)).toHaveLength(1);
    });
  });

  it('answers 404 to readers outside the scope exactly as for an application that does not exist', async () => {
    await fixture.run(async (args) => {
      const s = await declined(args);
      args.at(after(5000));
      const otherVertical = await addVertical(args);
      const outsiders = [
        await addUser(args, 'TEAM_LEAD', s.verticalId),
        await addUser(args, 'HEAD_RECRUITER', otherVertical),
        await addUser(args, 'RECRUITER', otherVertical),
        await addUser(args, 'HR', s.verticalId),
        await addUser(args, 'FINANCE', null),
      ];
      for (const user of outsiders) {
        const routes = decisionRoutes(args, user.identity);
        const hidden = await routes.handover(s.application.id);
        const missing = await routes.handover(randomUUID());
        expect(hidden.status).toBe(404);
        expect(missing.status).toBe(404);
        const hiddenBody = await problem(hidden);
        const missingBody = await problem(missing);
        expect({ ...hiddenBody, requestId: null }).toEqual({
          ...missingBody,
          requestId: null,
        });
      }
      expect((await stored(args, s.application.id)).handoverAt).toBeNull();
      expect(await handedOver(args, s)).toHaveLength(0);
    });
  });

  it('limits handover calls to 30 candidate writes per user per minute with 429 RATE_LIMITED', async () => {
    await fixture.run(async (args) => {
      const api = decisionRoutes(args, args.identity);
      for (let attempt = 0; attempt < 30; attempt++)
        expect((await api.handover(randomUUID())).status).toBe(404);
      const limited = await api.handover(randomUUID());
      expect(limited.status).toBe(429);
      expect((await problem(limited)).code).toBe('RATE_LIMITED');
    });
  });

  it('is a no-op for an application that is not rejected and for one whose decline was undone', async () => {
    await fixture.run(async (args) => {
      const pending = await pendingScenario(args);
      args.at(after(60_000));
      const routes = decisionRoutes(args, args.identity);
      expect((await routes.handover(pending.application.id)).status).toBe(200);
      expect(await handedOver(args, pending)).toHaveLength(0);

      const s = await declined(args);
      await undo(args, s);
      args.at(after(60_000));
      const response = await routes.handover(s.application.id);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ stage: 'SUBMITTED_TO_TL' });
      expect(await handedOver(args, s)).toHaveLength(0);
      expect((await stored(args, s.application.id)).handoverAt).toBeNull();
    });
  });

  it('opens a new 5 second window after an undone decline and finalizes only that window', async () => {
    await fixture.run(async (args) => {
      const s = await declined(args);
      const routes = decisionRoutes(args, args.identity);
      args.at(after(5000));
      await routes.handover(s.application.id);
      expect(await handedOver(args, s)).toHaveLength(1);

      await undo(args, s);
      args.at(after(10_000));
      const again = await decisionRoutes(args, s.teamLead.identity).decline(
        s.application.id,
        { ...decline, expectedVersion: 3 },
      );
      expect(again.status).toBe(200);
      expect((await stored(args, s.application.id)).handoverDueAt).toEqual(
        after(15_000),
      );

      args.at(after(14_999));
      await routes.handover(s.application.id);
      expect(await handedOver(args, s)).toHaveLength(1);
      args.at(after(15_000));
      await routes.handover(s.application.id);
      expect(await handedOver(args, s)).toHaveLength(2);
      expect((await stored(args, s.application.id)).handoverAt).toEqual(
        after(15_000),
      );
      expect(await recounted(args, s.vacancyId)).toEqual({ REJECTED: 1 });
    });
  });
});

async function undo(args: Args, s: Scenario) {
  await args.ctx.db
    .update(schema.application)
    .set({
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
      version: 3,
    })
    .where(eq(schema.application.id, s.application.id));
  await recountStageCounts(args.ctx.db);
}
