import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../../server/db/schema';
import { applicationReadWhere } from '../../server/authz/candidate-scope';
import { loadAuthContext } from '../../server/context/request-context';
import { findReadableApplication } from '../../server/repositories/application';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { submitToTeamLead } from '../../server/services/application-transition-screening';
import {
  addUser,
  addVertical,
  problem,
  type Args,
  type Identity,
} from '../support/application-world';
import { createAuthFixture } from '../support/auth-fixture';
import {
  auditsOf,
  closeRoutes,
  closeScenario,
  eventsOf,
  interviewsOf,
  placeApplication,
  recounted,
  serialized,
  stored,
  MEET,
  SCHEDULED_AT,
  SUBMITTED_AT,
} from '../support/close-world';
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
const COMMENT = 'Тімлід просить уточнити досвід';
const body = (extra: object = {}) => ({
  expectedVersion: 1,
  comment: COMMENT,
  ...extra,
});

const readableBy = async (args: Args, identity: Identity, id: string) => {
  const auth = await loadAuthContext(args.ctx.db, identity, args.ctx.clock);
  return findReadableApplication(args.ctx.db, applicationReadWhere(auth), id);
};

describe('reject, withdraw and move back: MFA and write limit [PIPE-02, PIPE-06, SEC-CORE-09]', () => {
  const calls = (
    api: ReturnType<typeof closeRoutes>,
    applicationId: string,
  ) => [
    () =>
      api.reject(applicationId, {
        expectedVersion: 1,
        reasonCode: 'SALARY_MISMATCH',
      }),
    () => api.withdraw(applicationId, { expectedVersion: 1 }),
    () => api.moveBack(applicationId, body()),
  ];

  it('answers 401 MFA_REQUIRED to an Admin at aal1 and writes nothing', async () => {
    await fixture.run(async (args) => {
      const s = await closeScenario(args, { stage: 'SUBMITTED_TO_TL' });
      const admin = await addUser(args, 'ADMIN', null);
      for (const call of calls(
        closeRoutes(args, admin.identity),
        s.application.id,
      )) {
        const response = await call();
        expect(response.status).toBe(401);
        expect((await problem(response)).code).toBe('MFA_REQUIRED');
      }
      expect(await stored(args, s.application.id)).toMatchObject({
        stage: 'SUBMITTED_TO_TL',
        version: 1,
      });
      expect(await eventsOf(args, s.application.id)).toHaveLength(0);
    });
  });

  it('refuses all three with 429 RATE_LIMITED after 30 candidate writes in a minute', async () => {
    await fixture.run(async (args) => {
      const s = await closeScenario(args, { stage: 'SUBMITTED_TO_TL' });
      const api = closeRoutes(args, s.head.identity);
      for (let attempt = 0; attempt < 30; attempt++)
        expect((await api.moveBack(randomUUID(), body())).status).toBe(404);
      for (const call of calls(api, s.application.id)) {
        const response = await call();
        expect(response.status).toBe(429);
        expect((await problem(response)).code).toBe('RATE_LIMITED');
      }
      expect((await stored(args, s.application.id)).version).toBe(1);
    });
  });
});

describe('POST /api/v1/applications/{id}/move-back [PIPE-06, T25, D181]', () => {
  it('returns SUBMITTED_TO_TL to IN_WORK: clears the decision and reminders, keeps submitted_at, re-opens the screening, recomputes max_stage_reached, moves the counters', async () => {
    await fixture.run(async (args) => {
      const s = await closeScenario(args, { stage: 'SUBMITTED_TO_TL' });
      args.at(NOW);
      expect(
        await readableBy(args, s.teamLead.identity, s.application.id),
      ).not.toBeNull();

      const response = await closeRoutes(args, s.head.identity).moveBack(
        s.application.id,
        body(),
      );
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      expect(await response.json()).toMatchObject({
        id: s.application.id,
        stage: 'IN_WORK',
        version: 2,
      });

      const row = await stored(args, s.application.id);
      expect(row).toMatchObject({
        stage: 'IN_WORK',
        version: 2,
        maxStageReached: 2,
        tlDecision: null,
        tlDecidedAt: null,
        tlDecidedBy: null,
        tlRemindOn: null,
        tlEscalateOn: null,
        teamLeadId: s.teamLead.id,
        closedAt: null,
        closedBy: null,
        closedFromStage: null,
        closedReasonCode: null,
      });
      expect(row.submittedAt).toEqual(SUBMITTED_AT);
      expect(row.stageEnteredAt).toEqual(NOW);
      expect(row.lastActivityAt).toEqual(NOW);

      const [interview] = await interviewsOf(args, s.application.id);
      expect(interview).toMatchObject({
        status: 'SCHEDULED',
        meetUrl: MEET,
        completedAt: null,
        cancelledAt: null,
      });
      expect(interview!.scheduledAt).toEqual(SCHEDULED_AT);
      expect(interview!.updatedAt).toEqual(NOW);

      expect(await recounted(args, s.vacancyId)).toEqual({ IN_WORK: 1 });

      const events = await eventsOf(args, s.application.id);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        type: 'application.stage_changed',
        actorId: s.head.id,
        payload: {
          v: 1,
          from: 'SUBMITTED_TO_TL',
          to: 'IN_WORK',
          via: 'MOVE_BACK',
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
        actorId: s.head.id,
        candidateId: s.candidateId,
        before: { stage: 'SUBMITTED_TO_TL', version: 1 },
        after: { stage: 'IN_WORK', version: 2, via: 'MOVE_BACK' },
      });
      expect(serialized(audits[0])).not.toContain(COMMENT);

      const changes = await args.ctx.db
        .select()
        .from(schema.changeFeed)
        .where(eq(schema.changeFeed.entityId, s.application.id));
      expect(changes.map((change) => change.kind)).toEqual(['stage_changed']);
    });
  });

  it('takes the application out of the Team Lead scope and lets the owner submit it again with the kept Meet link', async () => {
    await fixture.run(async (args) => {
      const s = await closeScenario(args, { stage: 'SUBMITTED_TO_TL' });
      await closeRoutes(args, s.head.identity).moveBack(
        s.application.id,
        body(),
      );
      expect(
        await readableBy(args, s.teamLead.identity, s.application.id),
      ).toBeNull();
      expect(
        await readableBy(args, args.identity, s.application.id),
      ).not.toBeNull();

      args.at(NOW);
      const owner = {
        ...args.ctx,
        identity: args.identity,
        auth: await loadAuthContext(args.ctx.db, args.identity, args.ctx.clock),
      };
      const resubmitted = await submitToTeamLead(
        owner,
        s.application.id,
        {
          expectedVersion: 2,
          screeningNotes: 'Уточнено досвід',
          tlSummary: 'Готовий до співбесіди',
        },
        randomUUID(),
      );
      expect(resubmitted.stage).toBe('SUBMITTED_TO_TL');
      const row = await stored(args, s.application.id);
      expect(row).toMatchObject({
        tlDecision: 'PENDING',
        maxStageReached: 3,
        tlRemindOn: '2026-11-18',
        tlEscalateOn: '2026-11-20',
      });
      expect(row.submittedAt).toEqual(NOW);
      const interviews = await interviewsOf(args, s.application.id);
      expect(interviews).toHaveLength(1);
      expect(interviews[0]).toMatchObject({
        status: 'COMPLETED',
        meetUrl: MEET,
      });
      expect(
        await readableBy(args, s.teamLead.identity, s.application.id),
      ).not.toBeNull();
      expect(await recounted(args, s.vacancyId)).toEqual({
        SUBMITTED_TO_TL: 1,
      });
    });
  });

  it('works while the decision is still pending and re-opens only the latest completed screening', async () => {
    await fixture.run(async (args) => {
      const s = await closeScenario(args, { stage: 'SUBMITTED_TO_TL' });
      await args.ctx.db
        .update(schema.application)
        .set({ tlDecision: 'PENDING', tlDecidedAt: null, tlDecidedBy: null })
        .where(eq(schema.application.id, s.application.id));
      await args.ctx.db.insert(schema.interview).values({
        applicationId: s.application.id,
        kind: 'SCREENING',
        status: 'COMPLETED',
        meetUrl: MEET,
        scheduledAt: new Date('2026-11-10T08:00:00Z'),
        interviewerId: s.ownerId,
        createdBy: s.ownerId,
        completedAt: new Date('2026-11-10T09:00:00Z'),
        createdAt: new Date('2026-11-10T08:00:00Z'),
      });
      const response = await closeRoutes(args, s.head.identity).moveBack(
        s.application.id,
        body(),
      );
      expect(response.status).toBe(200);
      const statuses = (await interviewsOf(args, s.application.id)).map(
        (item) => [item.completedAt?.toISOString() ?? null, item.status],
      );
      expect(statuses).toEqual([
        ['2026-11-10T09:00:00.000Z', 'COMPLETED'],
        [null, 'SCHEDULED'],
      ]);
    });
  });

  it('moves back an application that has no screening row without inventing one', async () => {
    await fixture.run(async (args) => {
      const s = await closeScenario(args, {
        stage: 'SUBMITTED_TO_TL',
        interview: false,
      });
      const response = await closeRoutes(args, s.head.identity).moveBack(
        s.application.id,
        body(),
      );
      expect(response.status).toBe(200);
      expect(await interviewsOf(args, s.application.id)).toHaveLength(0);
    });
  });

  it('lets a Head Recruiter of the vertical and an Admin move back; the owner, sourcer, Team Lead, HR, Head HR, a stranger and another vertical are refused [ADR-024 §8]', async () => {
    await fixture.run(async (args) => {
      const s = await closeScenario(args, { stage: 'SUBMITTED_TO_TL' });
      const admin = await addUser(args, 'ADMIN', null, { aal: 'aal2' });
      const stranger = await addUser(args, 'RECRUITER', s.verticalId);
      const outsider = await addUser(
        args,
        'HEAD_RECRUITER',
        await addVertical(args),
      );
      const hr = await addUser(args, 'HR', s.verticalId, { aal: 'aal2' });
      const headHr = await addUser(args, 'HEAD_HR', s.verticalId, {
        aal: 'aal2',
      });
      const finance = await addUser(args, 'FINANCE', null, { aal: 'aal2' });
      const denied: [string, Identity, number][] = [
        ['owner', args.identity, 403],
        ['sourcer only', s.colleague.identity, 403],
        ['stranger recruiter', stranger.identity, 403],
        ['team lead', s.teamLead.identity, 403],
        ['hr', hr.identity, 403],
        ['head hr', headHr.identity, 404],
        ['finance', finance.identity, 404],
        ['other vertical', outsider.identity, 404],
      ];
      for (const [label, identity, status] of denied) {
        const response = await closeRoutes(args, identity).moveBack(
          s.application.id,
          label === 'team lead' ? { unexpected: true } : body(),
        );
        expect(response.status, label).toBe(status);
      }
      expect((await stored(args, s.application.id)).stage).toBe(
        'SUBMITTED_TO_TL',
      );
      expect(await eventsOf(args, s.application.id)).toHaveLength(0);
      expect(
        (await closeRoutes(args, args.identity).moveBack(randomUUID(), body()))
          .status,
      ).toBe(403);

      const second = await placeApplication(args, s, 'SUBMITTED_TO_TL');
      await recountStageCounts(args.ctx.db);
      expect(
        (
          await closeRoutes(args, admin.identity).moveBack(
            second.application.id,
            body(),
          )
        ).status,
      ).toBe(200);
      expect(
        (
          await closeRoutes(args, s.head.identity).moveBack(
            s.application.id,
            body(),
          )
        ).status,
      ).toBe(200);
      expect(await recounted(args, s.vacancyId)).toEqual({ IN_WORK: 2 });
    });
  });

  it.each(['ON_HOLD', 'FILLED'] as const)(
    'moves back while the vacancy is %s [D182, Q8]',
    async (status) => {
      await fixture.run(async (args) => {
        const s = await closeScenario(args, {
          stage: 'SUBMITTED_TO_TL',
          vacancy: { status },
        });
        const response = await closeRoutes(args, s.head.identity).moveBack(
          s.application.id,
          body(),
        );
        expect(response.status).toBe(200);
        expect(await recounted(args, s.vacancyId)).toEqual({ IN_WORK: 1 });
      });
    },
  );

  it.each(['NEW', 'IN_WORK', 'PROBATION', 'REJECTED', 'WITHDRAWN'] as const)(
    'refuses %s with 409 (IN_WORK to NEW is not offered, Q7)',
    async (stage) => {
      await fixture.run(async (args) => {
        const s = await closeScenario(args, { stage });
        const response = await closeRoutes(args, s.head.identity).moveBack(
          s.application.id,
          body(),
        );
        expect(response.status).toBe(409);
        expect((await problem(response)).code).toBe(
          stage === 'PROBATION' ? 'PROBATION_IMMUTABLE' : 'INVALID_TRANSITION',
        );
        const row = await stored(args, s.application.id);
        expect(row).toMatchObject({ stage, version: 1 });
        expect(await eventsOf(args, s.application.id)).toHaveLength(0);
      });
    },
  );

  it('refuses a cancelled vacancy with VACANCY_NOT_OPEN and writes nothing [D202]', async () => {
    await fixture.run(async (args) => {
      const s = await closeScenario(args, {
        stage: 'SUBMITTED_TO_TL',
        vacancy: { status: 'CANCELLED' },
      });
      const response = await closeRoutes(args, s.head.identity).moveBack(
        s.application.id,
        body(),
      );
      expect(response.status).toBe(409);
      expect((await problem(response)).code).toBe('VACANCY_NOT_OPEN');
      expect(await stored(args, s.application.id)).toMatchObject({
        stage: 'SUBMITTED_TO_TL',
        version: 1,
      });
      expect(await eventsOf(args, s.application.id)).toHaveLength(0);
    });
  });

  it('answers 409 STALE_STATE for another version and writes nothing', async () => {
    await fixture.run(async (args) => {
      const s = await closeScenario(args, { stage: 'SUBMITTED_TO_TL' });
      const response = await closeRoutes(args, s.head.identity).moveBack(
        s.application.id,
        body({ expectedVersion: 7 }),
      );
      expect(response.status).toBe(409);
      expect((await problem(response)).code).toBe('STALE_STATE');
      expect(await stored(args, s.application.id)).toMatchObject({
        stage: 'SUBMITTED_TO_TL',
        tlDecision: 'ACCEPTED',
      });
      expect((await interviewsOf(args, s.application.id))[0]!.status).toBe(
        'COMPLETED',
      );
      expect(await recounted(args, s.vacancyId)).toEqual({
        SUBMITTED_TO_TL: 1,
      });
    });
  });

  it('answers 400 for a missing, empty or malformed comment, unknown fields and a missing key, and writes nothing', async () => {
    await fixture.run(async (args) => {
      const s = await closeScenario(args, { stage: 'SUBMITTED_TO_TL' });
      const api = closeRoutes(args, s.head.identity);
      for (const payload of [
        { expectedVersion: 1 },
        body({ comment: '' }),
        body({ comment: '   ' }),
        body({ comment: 'a\u0007' }),
        body({ comment: 'а'.repeat(501) }),
        body({ expectedVersion: 0 }),
        body({ reasonCode: 'OTHER' }),
      ])
        expect(
          (await api.moveBack(s.application.id, payload)).status,
          JSON.stringify(payload),
        ).toBe(400);
      expect((await api.moveBack(s.application.id, body(), null)).status).toBe(
        400,
      );
      expect((await stored(args, s.application.id)).version).toBe(1);
    });
  });

  it('replays a retry with the same key into one move back and refuses the key with another body', async () => {
    await fixture.run(async (args) => {
      const s = await closeScenario(args, { stage: 'SUBMITTED_TO_TL' });
      const api = closeRoutes(args, s.head.identity);
      const key = randomUUID();
      const first = await api.moveBack(s.application.id, body(), key);
      expect(first.status).toBe(200);
      const replay = await api.moveBack(s.application.id, body(), key);
      expect(replay.status).toBe(200);
      expect(await replay.json()).toEqual(await first.json());
      expect(await eventsOf(args, s.application.id)).toHaveLength(1);
      expect(await auditsOf(args, s.application.id)).toHaveLength(1);
      const reused = await api.moveBack(
        s.application.id,
        body({ comment: 'Інший коментар' }),
        key,
      );
      expect(reused.status).toBe(409);
      expect((await problem(reused)).code).toBe('IDEMPOTENCY_KEY_REUSED');
      expect(await recounted(args, s.vacancyId)).toEqual({ IN_WORK: 1 });
    });
  });

  it('rolls everything back with a 500 when the SUBMITTED_TO_TL counter is already zero', async () => {
    await fixture.run(async (args) => {
      const s = await closeScenario(args, { stage: 'SUBMITTED_TO_TL' });
      await args.ctx.db
        .update(schema.vacancyStageCount)
        .set({ count: 0 })
        .where(eq(schema.vacancyStageCount.vacancyId, s.vacancyId));
      const response = await closeRoutes(args, s.head.identity).moveBack(
        s.application.id,
        body(),
      );
      expect(response.status).toBe(500);
      expect(await stored(args, s.application.id)).toMatchObject({
        stage: 'SUBMITTED_TO_TL',
        version: 1,
        tlDecision: 'ACCEPTED',
      });
      expect((await interviewsOf(args, s.application.id))[0]!.status).toBe(
        'COMPLETED',
      );
      expect(await eventsOf(args, s.application.id)).toHaveLength(0);
    });
  });
});
