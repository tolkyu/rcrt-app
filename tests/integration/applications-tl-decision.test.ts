import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../../server/db/schema';
import {
  addUser,
  addVertical,
  problem,
  type Args,
} from '../support/application-world';
import { createAuthFixture } from '../support/auth-fixture';
import {
  auditsOf,
  eventsOf,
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
const COMMENT = 'Не підходить за досвідом';
const accept = { expectedVersion: 1 };
const decline = { expectedVersion: 1, reasonCode: 'TL_DECLINED_PROFILE' };

type Scenario = Awaited<ReturnType<typeof pendingScenario>>;

async function actors(args: Args, s: Scenario) {
  const otherVertical = await addVertical(args);
  return {
    otherVertical,
    admin: await addUser(args, 'ADMIN', null, { aal: 'aal2' }),
    otherTeamLead: await addUser(args, 'TEAM_LEAD', s.verticalId),
    otherHead: await addUser(args, 'HEAD_RECRUITER', otherVertical),
    otherRecruiter: await addUser(args, 'RECRUITER', otherVertical),
    hr: await addUser(args, 'HR', s.verticalId),
    headHr: await addUser(args, 'HEAD_HR', s.verticalId),
    finance: await addUser(args, 'FINANCE', null),
  };
}

describe('POST /api/v1/applications/{id}/tl-accept [PIPE-07, PIPE-08, T06]', () => {
  it('records the acceptance by the Team Lead without a stage change, with one event, one audit row and unchanged counters', async () => {
    await fixture.run(async (args) => {
      const s = await pendingScenario(args);
      args.at(NOW);
      const response = await decisionRoutes(args, s.teamLead.identity).accept(
        s.application.id,
        accept,
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        id: s.application.id,
        stage: 'SUBMITTED_TO_TL',
        version: 2,
      });
      const row = await stored(args, s.application.id);
      expect(row).toMatchObject({
        tlDecision: 'ACCEPTED',
        tlDecidedBy: s.teamLead.id,
        tlRemindOn: null,
        tlEscalateOn: null,
        teamLeadId: s.teamLead.id,
        maxStageReached: 3,
      });
      expect(row.tlDecidedAt).toEqual(NOW);
      expect(row.stageEnteredAt).not.toEqual(NOW);
      expect(row.lastActivityAt).toEqual(NOW);
      const events = await eventsOf(args, s.application.id);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        type: 'application.tl_accepted',
        actorId: s.teamLead.id,
        payload: { v: 1, onBehalf: false },
      });
      const audits = await auditsOf(args, s.application.id);
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        action: 'application.tl_accepted',
        actorId: s.teamLead.id,
        candidateId: s.candidateId,
        before: { stage: 'SUBMITTED_TO_TL', version: 1 },
        after: { stage: 'SUBMITTED_TO_TL', version: 2, onBehalf: false },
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
    'lets %s accept on behalf of the Team Lead',
    async (_name, who) => {
      await fixture.run(async (args) => {
        const s = await pendingScenario(args);
        const a = await actors(args, s);
        const identity = {
          owner: args.identity,
          head: s.head.identity,
          admin: a.admin.identity,
        }[who];
        const response = await decisionRoutes(args, identity).accept(
          s.application.id,
          accept,
        );
        expect(response.status).toBe(200);
        const [event] = await eventsOf(args, s.application.id);
        expect(event).toMatchObject({
          type: 'application.tl_accepted',
          payload: { v: 1, onBehalf: true },
        });
        expect((await auditsOf(args, s.application.id))[0]).toMatchObject({
          after: { onBehalf: true },
        });
        expect(await stored(args, s.application.id)).toMatchObject({
          tlDecision: 'ACCEPTED',
        });
      });
    },
  );

  it('refuses everyone who may not decide, and writes nothing', async () => {
    await fixture.run(async (args) => {
      const s = await pendingScenario(args);
      const a = await actors(args, s);
      const denied = [
        ['a Recruiter who only sourced the candidate', s.colleague, 403],
        ['HR', a.hr, 403],
        ['Head HR', a.headHr, 403],
        ['another Team Lead', a.otherTeamLead, 404],
        ['a Head Recruiter of another vertical', a.otherHead, 404],
        ['a Recruiter of another vertical', a.otherRecruiter, 404],
        ['Finance', a.finance, 404],
      ] as const;
      for (const [name, user, status] of denied) {
        const response = await decisionRoutes(args, user.identity).accept(
          s.application.id,
          accept,
        );
        expect(response.status, name).toBe(status);
      }
      expect(await stored(args, s.application.id)).toMatchObject({
        tlDecision: 'PENDING',
        version: 1,
      });
      expect(await eventsOf(args, s.application.id)).toHaveLength(0);
    });
  });

  it('does not let one code lend its scope to the other', async () => {
    await fixture.run(async (args) => {
      const s = await pendingScenario(args);
      const a = await actors(args, s);
      const mixed = await addUser(args, 'TEAM_LEAD', a.otherVertical);
      await args.ctx.db.insert(schema.userRole).values({
        userId: mixed.id,
        role: 'HEAD_RECRUITER',
        verticalId: s.verticalId,
      });
      await args.ctx.db
        .update(schema.application)
        .set({ teamLeadId: mixed.id })
        .where(eq(schema.application.id, s.application.id));
      for (const body of [
        () =>
          decisionRoutes(args, mixed.identity).accept(s.application.id, accept),
        () =>
          decisionRoutes(args, mixed.identity).decline(
            s.application.id,
            decline,
          ),
      ])
        expect((await body()).status).toBe(403);
      expect(await stored(args, s.application.id)).toMatchObject({
        tlDecision: 'PENDING',
        stage: 'SUBMITTED_TO_TL',
      });
    });
  });

  it('answers 404 to the Team Lead before the application reached the Team Lead scope, and 409 INVALID_TRANSITION to the owner', async () => {
    await fixture.run(async (args) => {
      const s = await pendingScenario(args);
      await args.ctx.db
        .update(schema.application)
        .set({ stage: 'IN_WORK', maxStageReached: 2, tlDecision: null })
        .where(eq(schema.application.id, s.application.id));
      expect(
        (
          await decisionRoutes(args, s.teamLead.identity).accept(
            s.application.id,
            accept,
          )
        ).status,
      ).toBe(404);
      const response = await decisionRoutes(args, args.identity).accept(
        s.application.id,
        accept,
      );
      expect(response.status).toBe(409);
      expect((await problem(response)).code).toBe('INVALID_TRANSITION');
    });
  });

  it('answers 409 for a second decision, a stale version and a vacancy that is not open', async () => {
    await fixture.run(async (args) => {
      const s = await pendingScenario(args);
      const routes = decisionRoutes(args, s.teamLead.identity);
      expect(
        (
          await problem(
            await routes.accept(s.application.id, { expectedVersion: 9 }),
          )
        ).code,
      ).toBe('STALE_STATE');
      expect((await routes.accept(s.application.id, accept)).status).toBe(200);
      expect(
        (
          await problem(
            await routes.accept(s.application.id, { expectedVersion: 2 }),
          )
        ).code,
      ).toBe('TL_DECISION_NOT_PENDING');
      expect(
        (
          await problem(
            await routes.decline(s.application.id, {
              ...decline,
              expectedVersion: 2,
            }),
          )
        ).code,
      ).toBe('TL_DECISION_NOT_PENDING');
    });
    for (const [status, code] of [
      ['ON_HOLD', 'VACANCY_ON_HOLD'],
      ['FILLED', 'VACANCY_NOT_OPEN'],
      ['CANCELLED', 'VACANCY_NOT_OPEN'],
    ] as const)
      await fixture.run(async (args) => {
        const s = await pendingScenario(args);
        await args.ctx.db
          .update(schema.vacancy)
          .set({
            status,
            closedAt: status === 'ON_HOLD' ? null : NOW,
            cancelledAt: status === 'CANCELLED' ? NOW : null,
          })
          .where(eq(schema.vacancy.id, s.vacancyId));
        const response = await decisionRoutes(args, s.teamLead.identity).accept(
          s.application.id,
          accept,
        );
        expect(response.status).toBe(409);
        expect((await problem(response)).code).toBe(code);
      });
  });

  it('replays the same key with an identical answer and one event, and refuses a changed body with the same key', async () => {
    await fixture.run(async (args) => {
      const s = await pendingScenario(args);
      const routes = decisionRoutes(args, s.teamLead.identity);
      const key = randomUUID();
      const first = await routes.accept(s.application.id, accept, key);
      const second = await routes.accept(s.application.id, accept, key);
      expect(second.status).toBe(200);
      expect(await second.json()).toEqual(await first.json());
      expect(await eventsOf(args, s.application.id)).toHaveLength(1);
      const reused = await routes.accept(
        s.application.id,
        { expectedVersion: 2 },
        key,
      );
      expect(reused.status).toBe(409);
      expect((await problem(reused)).code).toBe('IDEMPOTENCY_KEY_REUSED');
      expect((await routes.accept(s.application.id, accept, null)).status).toBe(
        400,
      );
      expect(
        (await routes.accept(s.application.id, { ...accept, extra: 1 })).status,
      ).toBe(400);
    });
  });
});

describe('write limit and MFA on the Team Lead decision routes [PIPE-07, SEC-CORE-09]', () => {
  it('refuses an Admin at aal1 on tl-accept and tl-decline and writes nothing', async () => {
    await fixture.run(async (args) => {
      const s = await pendingScenario(args);
      const admin = await addUser(args, 'ADMIN', null);
      const routes = decisionRoutes(args, admin.identity);
      for (const response of [
        await routes.accept(s.application.id, accept),
        await routes.decline(s.application.id, decline),
      ]) {
        expect(response.status).toBe(401);
        expect((await problem(response)).code).toBe('MFA_REQUIRED');
      }
      expect(await stored(args, s.application.id)).toMatchObject({
        tlDecision: 'PENDING',
        version: 1,
      });
      expect(await eventsOf(args, s.application.id)).toHaveLength(0);
    });
  });

  it.each(['accept', 'decline'] as const)(
    'limits tl-%s to 30 candidate writes per user per minute with 429 RATE_LIMITED',
    async (action) => {
      await fixture.run(async (args) => {
        const api = decisionRoutes(args, args.identity);
        const body = action === 'accept' ? accept : decline;
        for (let attempt = 0; attempt < 30; attempt++)
          expect((await api[action](randomUUID(), body)).status).toBe(404);
        const limited = await api[action](randomUUID(), body);
        expect(limited.status).toBe(429);
        expect((await problem(limited)).code).toBe('RATE_LIMITED');
      });
    },
  );
});

describe('POST /api/v1/applications/{id}/tl-decline [PIPE-07, PIPE-08, T07, D179]', () => {
  it('closes the application at once with a 5 second hand-over window, moves the counters and keeps the comment out of the timeline', async () => {
    await fixture.run(async (args) => {
      const s = await pendingScenario(args);
      args.at(NOW);
      const response = await decisionRoutes(args, s.teamLead.identity).decline(
        s.application.id,
        { ...decline, reasonCode: 'OTHER', comment: COMMENT },
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        stage: 'REJECTED',
        version: 2,
      });
      const row = await stored(args, s.application.id);
      expect(row).toMatchObject({
        stage: 'REJECTED',
        closedFromStage: 'SUBMITTED_TO_TL',
        closedBy: s.teamLead.id,
        closedReasonCode: 'OTHER',
        tlDecision: 'PENDING',
        tlDecidedBy: s.teamLead.id,
        handoverAt: null,
        routed: false,
        maxStageReached: 3,
      });
      expect(row.closedAt).toEqual(NOW);
      expect(row.tlRejectedAt).toEqual(NOW);
      expect(row.tlDecidedAt).toEqual(NOW);
      expect(row.handoverDueAt).toEqual(new Date(NOW.getTime() + 5000));
      expect(row.stageEnteredAt).toEqual(NOW);
      const events = await eventsOf(args, s.application.id);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        type: 'application.stage_changed',
        actorId: s.teamLead.id,
        payload: {
          v: 1,
          from: 'SUBMITTED_TO_TL',
          to: 'REJECTED',
          via: 'TL_DECLINE',
          onBehalf: false,
          reasonCode: 'OTHER',
        },
      });
      expect(serialized(events[0])).not.toContain(COMMENT);
      const [pii] = await args.ctx.db
        .select()
        .from(schema.entityEventPii)
        .where(eq(schema.entityEventPii.eventId, events[0]!.id));
      expect(pii!.data).toEqual({ comment: COMMENT });
      const audits = await auditsOf(args, s.application.id);
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        action: 'application.stage_changed',
        after: {
          stage: 'REJECTED',
          via: 'TL_DECLINE',
          onBehalf: false,
          reasonCode: 'OTHER',
        },
      });
      expect(serialized(audits[0])).not.toContain(COMMENT);
      expect(await recounted(args, s.vacancyId)).toEqual({ REJECTED: 1 });
    });
  });

  it.each(['TL_DECLINED_PROFILE', 'SALARY_MISMATCH'])(
    'accepts the offered reason %s without a comment',
    async (reasonCode) => {
      await fixture.run(async (args) => {
        const s = await pendingScenario(args);
        const response = await decisionRoutes(
          args,
          s.teamLead.identity,
        ).decline(s.application.id, { ...decline, reasonCode });
        expect(response.status).toBe(200);
        expect(await stored(args, s.application.id)).toMatchObject({
          closedReasonCode: reasonCode,
        });
      });
    },
  );

  it('refuses a reason the Team Lead is not offered, an unknown reason and OTHER without a comment, with field errors', async () => {
    await fixture.run(async (args) => {
      const s = await pendingScenario(args);
      const routes = decisionRoutes(args, s.teamLead.identity);
      for (const reasonCode of ['DUPLICATE', 'NO_SUCH_REASON']) {
        const response = await routes.decline(s.application.id, {
          ...decline,
          reasonCode,
        });
        expect(response.status).toBe(400);
        expect((await problem(response)).errors).toEqual([
          { path: 'body.reasonCode', code: 'unknown_reason' },
        ]);
      }
      const missing = await routes.decline(s.application.id, {
        ...decline,
        reasonCode: 'OTHER',
      });
      expect(missing.status).toBe(400);
      expect((await problem(missing)).errors).toEqual([
        { path: 'body.comment', code: 'required' },
      ]);
      expect(
        (await routes.decline(s.application.id, { ...decline, extra: 1 }))
          .status,
      ).toBe(400);
      expect(await stored(args, s.application.id)).toMatchObject({
        stage: 'SUBMITTED_TO_TL',
        version: 1,
      });
    });
  });

  it.each([
    ['the owning Recruiter', 'owner'],
    ['the Head Recruiter of the vertical', 'head'],
    ['an Admin', 'admin'],
  ] as const)(
    'flags the decline of %s as on behalf of the Team Lead',
    async (_name, who) => {
      await fixture.run(async (args) => {
        const s = await pendingScenario(args);
        const a = await actors(args, s);
        const identity = {
          owner: args.identity,
          head: s.head.identity,
          admin: a.admin.identity,
        }[who];
        const response = await decisionRoutes(args, identity).decline(
          s.application.id,
          decline,
        );
        expect(response.status).toBe(200);
        const [event] = await eventsOf(args, s.application.id);
        expect(event!.payload).toMatchObject({
          via: 'TL_DECLINE',
          onBehalf: true,
        });
        expect(await stored(args, s.application.id)).toMatchObject({
          closedBy: expect.not.stringMatching(s.teamLead.id),
          tlDecidedBy: expect.not.stringMatching(s.teamLead.id),
        });
      });
    },
  );

  it('refuses everyone who may not decide', async () => {
    await fixture.run(async (args) => {
      const s = await pendingScenario(args);
      const a = await actors(args, s);
      for (const [user, status] of [
        [s.colleague, 403],
        [a.hr, 403],
        [a.headHr, 403],
        [a.otherTeamLead, 404],
        [a.otherHead, 404],
        [a.finance, 404],
      ] as const)
        expect(
          (
            await decisionRoutes(args, user.identity).decline(
              s.application.id,
              decline,
            )
          ).status,
        ).toBe(status);
      expect(await stored(args, s.application.id)).toMatchObject({
        stage: 'SUBMITTED_TO_TL',
      });
    });
  });

  it('is allowed while the vacancy is ON_HOLD and takes no routing action', async () => {
    await fixture.run(async (args) => {
      const s = await pendingScenario(args);
      await args.ctx.db
        .update(schema.vacancy)
        .set({ status: 'ON_HOLD' })
        .where(eq(schema.vacancy.id, s.vacancyId));
      const before = await args.ctx.db.select().from(schema.application);
      const response = await decisionRoutes(args, s.teamLead.identity).decline(
        s.application.id,
        decline,
      );
      expect(response.status).toBe(200);
      expect(await args.ctx.db.select().from(schema.application)).toHaveLength(
        before.length,
      );
      expect((await stored(args, s.application.id)).routed).toBe(false);
    });
  });

  it('replays one key without a second write and refuses a changed body', async () => {
    await fixture.run(async (args) => {
      const s = await pendingScenario(args);
      const routes = decisionRoutes(args, s.teamLead.identity);
      const key = randomUUID();
      const first = await routes.decline(s.application.id, decline, key);
      const second = await routes.decline(s.application.id, decline, key);
      expect(await second.json()).toEqual(await first.json());
      expect(await eventsOf(args, s.application.id)).toHaveLength(1);
      const reused = await routes.decline(
        s.application.id,
        { ...decline, reasonCode: 'SALARY_MISMATCH' },
        key,
      );
      expect((await problem(reused)).code).toBe('IDEMPOTENCY_KEY_REUSED');
    });
  });
});
