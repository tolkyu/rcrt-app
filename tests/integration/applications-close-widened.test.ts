import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../../server/db/schema';
import { loadAuthContext } from '../../server/context/request-context';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { listRejectionReasons } from '../../server/services/rejection-reasons';
import {
  addUser,
  addVertical,
  problem,
  type Args,
  type Identity,
  type StageValue,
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
let privileged: ReturnType<typeof createAuthFixture>;
beforeAll(async () => {
  jwks = await startJwksFixture();
  fixture = createAuthFixture(jwks);
  privileged = createAuthFixture(jwks, 'migration');
});
afterAll(async () => {
  await Promise.all([jwks.stop(), fixture.close(), privileged.close()]);
});

const STAGES = ['NEW', 'IN_WORK', 'SUBMITTED_TO_TL'] as const;
const NOW = new Date('2026-11-16T09:30:00Z');
const COMMENT = 'Передумав після розмови';

const bodyOf = (action: 'reject' | 'withdraw', extra: object = {}) =>
  action === 'reject'
    ? {
        expectedVersion: 1,
        reasonCode: 'SALARY_MISMATCH',
        comment: COMMENT,
        ...extra,
      }
    : { expectedVersion: 1, comment: COMMENT, ...extra };

describe('reject and withdraw at NEW, IN_WORK and SUBMITTED_TO_TL [PIPE-02, D178, T23, T24]', () => {
  describe.each(STAGES)('from %s', (stage) => {
    it.each(['reject', 'withdraw'] as const)(
      '%s closes with closed_from_stage, moves the counters, writes one event with the comment only in the side row and one audit row',
      async (action) => {
        await fixture.run(async (args) => {
          const s = await closeScenario(args, { stage });
          args.at(NOW);
          const target = action === 'reject' ? 'REJECTED' : 'WITHDRAWN';
          const before = await stored(args, s.application.id);

          const response = await closeRoutes(args, args.identity)[action](
            s.application.id,
            bodyOf(action),
          );
          expect(response.status).toBe(200);
          expect(await response.json()).toMatchObject({
            id: s.application.id,
            stage: target,
            version: 2,
          });

          const row = await stored(args, s.application.id);
          expect(row).toMatchObject({
            stage: target,
            closedFromStage: stage,
            closedBy: args.user.id,
            closedReasonCode: action === 'reject' ? 'SALARY_MISMATCH' : null,
            version: 2,
            maxStageReached: before.maxStageReached,
            tlDecision: before.tlDecision,
            tlRemindOn: before.tlRemindOn,
            tlEscalateOn: before.tlEscalateOn,
            teamLeadId: before.teamLeadId,
          });
          expect(row.closedAt).toEqual(NOW);
          expect(row.stageEnteredAt).toEqual(NOW);
          expect(await recounted(args, s.vacancyId)).toEqual({
            [target]: 1,
          });

          const events = await eventsOf(args, s.application.id);
          expect(events).toHaveLength(1);
          expect(events[0]).toMatchObject({
            type: 'application.stage_changed',
            actorId: args.user.id,
            payload: {
              v: 1,
              from: stage,
              to: target,
              ...(action === 'reject' ? { reasonCode: 'SALARY_MISMATCH' } : {}),
            },
          });
          expect(events[0]!.payload).not.toHaveProperty('via');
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
            actorId: args.user.id,
            candidateId: s.candidateId,
            before: { stage, version: 1 },
            after: {
              stage: target,
              version: 2,
              ...(action === 'reject' ? { reasonCode: 'SALARY_MISMATCH' } : {}),
            },
          });
          expect(serialized(audits[0])).not.toContain(COMMENT);

          const changes = await args.ctx.db
            .select()
            .from(schema.changeFeed)
            .where(eq(schema.changeFeed.entityId, s.application.id));
          expect(changes.map((change) => change.kind)).toEqual([
            'stage_changed',
          ]);
        });
      },
    );
  });

  it.each(['reject', 'withdraw'] as const)(
    '%s sets an open SCHEDULED screening to CANCELLED with cancelled_at and leaves a completed one alone',
    async (action) => {
      await fixture.run(async (args) => {
        const api = closeRoutes(args, args.identity);
        const working = await closeScenario(args, { stage: 'IN_WORK' });
        args.at(NOW);
        expect(
          (await api[action](working.application.id, bodyOf(action))).status,
        ).toBe(200);
        const [cancelled] = await interviewsOf(args, working.application.id);
        expect(cancelled).toMatchObject({
          kind: 'SCREENING',
          status: 'CANCELLED',
          meetUrl: MEET,
          completedAt: null,
        });
        expect(cancelled!.cancelledAt).toEqual(NOW);
        expect(cancelled!.updatedAt).toEqual(NOW);

        const submitted = await closeScenario(args, {
          stage: 'SUBMITTED_TO_TL',
        });
        expect(
          (await api[action](submitted.application.id, bodyOf(action))).status,
        ).toBe(200);
        const [completed] = await interviewsOf(args, submitted.application.id);
        expect(completed).toMatchObject({
          status: 'COMPLETED',
          cancelledAt: null,
        });
        expect(completed!.completedAt).toEqual(SUBMITTED_AT);

        const fresh = await closeScenario(args);
        expect(
          (await api[action](fresh.application.id, bodyOf(action))).status,
        ).toBe(200);
        expect(await interviewsOf(args, fresh.application.id)).toHaveLength(0);
      });
    },
  );

  it.each(['ON_HOLD', 'FILLED', 'CANCELLED'] as const)(
    'closes at every stage while the vacancy is %s [D182, Q8]',
    async (status) => {
      await fixture.run(async (args) => {
        const api = closeRoutes(args, args.identity);
        for (const stage of STAGES)
          for (const action of ['reject', 'withdraw'] as const) {
            const s = await closeScenario(args, {
              stage,
              vacancy: { status },
            });
            const response = await api[action](
              s.application.id,
              bodyOf(action),
            );
            expect(response.status, `${status} ${stage} ${action}`).toBe(200);
            expect(await recounted(args, s.vacancyId)).toEqual({
              [action === 'reject' ? 'REJECTED' : 'WITHDRAWN']: 1,
            });
          }
      });
    },
  );

  it.each(STAGES)(
    'lets the owner, a Head Recruiter of the vertical and an Admin close at %s and refuses everyone else [ADR-024 §8]',
    async (stage) => {
      await fixture.run(async (args) => {
        const s = await closeScenario(args, { stage });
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
          ['sourcer only', s.colleague.identity, 403],
          ['team lead', s.teamLead.identity, 403],
          ['hr', hr.identity, 403],
          ['head hr', headHr.identity, 403],
          ['finance', finance.identity, 404],
          ['stranger', stranger.identity, 404],
          ['other vertical', outsider.identity, 404],
        ];
        for (const action of ['reject', 'withdraw'] as const)
          for (const [label, identity, status] of denied) {
            const response = await closeRoutes(args, identity)[action](
              s.application.id,
              bodyOf(action),
            );
            expect(response.status, `${action} ${label}`).toBe(
              action === 'reject' && label.endsWith('hr') ? 404 : status,
            );
          }
        expect((await stored(args, s.application.id)).stage).toBe(stage);
        expect((await eventsOf(args, s.application.id)).length).toBe(0);

        const owned = [
          [args.identity, 'reject'],
          [s.head.identity, 'withdraw'],
          [admin.identity, 'reject'],
        ] as const;
        for (const [identity, action] of owned) {
          const target = await placeApplication(args, s, stage);
          await recountStageCounts(args.ctx.db);
          const response = await closeRoutes(args, identity)[action](
            target.application.id,
            bodyOf(action),
          );
          expect(response.status, action).toBe(200);
        }
        const [first] = owned;
        expect(
          (
            await closeRoutes(args, first[0])[first[1]](
              s.application.id,
              bodyOf(first[1]),
            )
          ).status,
        ).toBe(200);
      });
    },
  );

  it.each(['OFFER', 'PROBATION'] as const)(
    'keeps 409 INVALID_TRANSITION at %s and 409 STALE_STATE for another version',
    async (stage) => {
      await fixture.run(async (args) => {
        const s = await closeScenario(args, { stage });
        const api = closeRoutes(args, args.identity);
        for (const action of ['reject', 'withdraw'] as const) {
          const refused = await api[action](s.application.id, bodyOf(action));
          expect(refused.status).toBe(409);
          expect((await problem(refused)).code).toBe('INVALID_TRANSITION');
          const stale = await api[action](
            s.application.id,
            bodyOf(action, { expectedVersion: 5 }),
          );
          expect(stale.status).toBe(409);
          expect((await problem(stale)).code).toBe('STALE_STATE');
        }
        expect((await stored(args, s.application.id)).stage).toBe(stage);
      });
    },
  );

  it.each(STAGES.filter((stage) => stage !== 'NEW'))(
    'answers 409 STALE_STATE for another version at %s and 409 INVALID_TRANSITION after the close; nothing is written twice',
    async (stage) => {
      await fixture.run(async (args) => {
        const s = await closeScenario(args, { stage });
        const api = closeRoutes(args, args.identity);
        const stale = await api.reject(
          s.application.id,
          bodyOf('reject', { expectedVersion: 4 }),
        );
        expect((await problem(stale)).code).toBe('STALE_STATE');
        expect(
          (await api.reject(s.application.id, bodyOf('reject'))).status,
        ).toBe(200);
        const again = await api.withdraw(
          s.application.id,
          bodyOf('withdraw', { expectedVersion: 2 }),
        );
        expect(again.status).toBe(409);
        expect((await problem(again)).code).toBe('INVALID_TRANSITION');
        expect(await eventsOf(args, s.application.id)).toHaveLength(1);
        expect(await recounted(args, s.vacancyId)).toEqual({ REJECTED: 1 });
      });
    },
  );

  it('refuses a bad reason at IN_WORK with 400 and leaves the interview, counters and rows alone [Q-69, Q-118]', async () => {
    await fixture.run(async (args) => {
      const s = await closeScenario(args, { stage: 'IN_WORK' });
      const api = closeRoutes(args, args.identity);
      const refused = async (body: unknown) => {
        const response = await api.reject(s.application.id, body);
        expect(response.status).toBe(400);
        return (await problem(response)).errors;
      };
      expect(
        await refused({ expectedVersion: 1, reasonCode: 'VACANCY_DELETED' }),
      ).toEqual([{ path: 'body.reasonCode', code: 'unknown_reason' }]);
      expect(
        await refused({ expectedVersion: 1, reasonCode: 'NO_SUCH_REASON' }),
      ).toEqual([{ path: 'body.reasonCode', code: 'unknown_reason' }]);
      expect(
        await refused({ expectedVersion: 1, reasonCode: 'OTHER' }),
      ).toEqual([{ path: 'body.comment', code: 'required' }]);
      const row = await stored(args, s.application.id);
      expect(row).toMatchObject({ stage: 'IN_WORK', version: 1 });
      expect((await interviewsOf(args, s.application.id))[0]!.status).toBe(
        'SCHEDULED',
      );
      expect(await recounted(args, s.vacancyId)).toEqual({ IN_WORK: 1 });
      expect(await eventsOf(args, s.application.id)).toHaveLength(0);
    });
  });

  it('replays by Idempotency-Key at IN_WORK into one close and refuses the key with another body [PIPE-02]', async () => {
    await fixture.run(async (args) => {
      const s = await closeScenario(args, { stage: 'IN_WORK' });
      const api = closeRoutes(args, args.identity);
      const key = randomUUID();
      const body = bodyOf('reject');
      const first = await api.reject(s.application.id, body, key);
      expect(first.status).toBe(200);
      const replay = await api.reject(s.application.id, body, key);
      expect(replay.status).toBe(200);
      expect(await replay.json()).toEqual(await first.json());
      expect(await eventsOf(args, s.application.id)).toHaveLength(1);
      expect(await auditsOf(args, s.application.id)).toHaveLength(1);
      const reused = await api.reject(
        s.application.id,
        { ...body, comment: 'Інший коментар' },
        key,
      );
      expect(reused.status).toBe(409);
      expect((await problem(reused)).code).toBe('IDEMPOTENCY_KEY_REUSED');
      expect(await recounted(args, s.vacancyId)).toEqual({ REJECTED: 1 });
    });
  });

  it('lets the reject keep the interview timestamps of the scheduled screening', async () => {
    await fixture.run(async (args) => {
      const s = await closeScenario(args, { stage: 'IN_WORK' });
      args.at(NOW);
      await closeRoutes(args, args.identity).withdraw(
        s.application.id,
        bodyOf('withdraw'),
      );
      const [interview] = await interviewsOf(args, s.application.id);
      expect(interview!.scheduledAt).toEqual(SCHEDULED_AT);
    });
  });
});

describe('GET /api/v1/rejection-reasons audience [PIPE-07, D194 Q4]', () => {
  const asUser = async (args: Args, identity: Identity) => ({
    ...args.ctx,
    identity,
    auth: await loadAuthContext(args.ctx.db, identity, args.ctx.clock),
  });

  it('lists the three Team Lead reasons, never a system reason, for the Team Lead decision rights', async () => {
    await privileged.run(async (args) => {
      const s = await closeScenario(args);
      const admin = await addUser(args, 'ADMIN', null, { aal: 'aal2' });
      for (const [label, identity] of [
        ['team lead', s.teamLead.identity],
        ['head recruiter', s.head.identity],
        ['recruiter', args.identity],
        ['admin', admin.identity],
      ] as const) {
        const { items } = await listRejectionReasons(
          await asUser(args, identity),
          { audience: 'TEAM_LEAD' },
        );
        expect(
          items.map((item) => item.code),
          label,
        ).toEqual(['TL_DECLINED_PROFILE', 'SALARY_MISMATCH', 'OTHER']);
        expect(items.find((item) => item.code === 'OTHER')).toMatchObject({
          requiresComment: true,
        });
      }
    });
  });

  it('checks each audience by its own grant', async () => {
    await privileged.run(async (args) => {
      const s = await closeScenario(args);
      const team = await asUser(args, s.teamLead.identity);
      await expect(listRejectionReasons(team)).rejects.toMatchObject({
        status: 403,
      });
      await expect(
        listRejectionReasons(team, { audience: 'RECRUITER' }),
      ).rejects.toMatchObject({ status: 403 });
      const hr = await addUser(args, 'HR', s.verticalId, { aal: 'aal2' });
      const headHr = await addUser(args, 'HEAD_HR', s.verticalId, {
        aal: 'aal2',
      });
      const finance = await addUser(args, 'FINANCE', null, { aal: 'aal2' });
      for (const audience of ['RECRUITER', 'TEAM_LEAD'] as const) {
        for (const user of [hr, headHr])
          await expect(
            listRejectionReasons(await asUser(args, user.identity), {
              audience,
            }),
          ).rejects.toMatchObject({ status: 403 });
        await expect(
          listRejectionReasons(await asUser(args, finance.identity), {
            audience,
          }),
        ).rejects.toMatchObject({ status: 404 });
      }
      const recruiter = await listRejectionReasons(
        await asUser(args, args.identity),
        { audience: 'RECRUITER' },
      );
      expect(recruiter.items.map((item) => item.code)).not.toContain(
        'VACANCY_DELETED',
      );
    });
  });

  it('leaves an inactive reason out of the Team Lead list', async () => {
    await privileged.run(async (args) => {
      const s = await closeScenario(args);
      await args.ctx.db.insert(schema.rejectionReason).values({
        code: 'RETIRED_TL_REASON',
        labelUk: 'Знята причина',
        isActive: false,
        offeredToTeamLead: true,
      });
      const { items } = await listRejectionReasons(
        await asUser(args, s.teamLead.identity),
        { audience: 'TEAM_LEAD' },
      );
      expect(items.map((item) => item.code)).toEqual([
        'TL_DECLINED_PROFILE',
        'SALARY_MISMATCH',
        'OTHER',
      ]);
    });
  });
});

describe('stage counter drift at the widened stages [ADR-024 §5.4]', () => {
  it.each(['IN_WORK', 'SUBMITTED_TO_TL'] as const satisfies StageValue[])(
    'rolls the close back with a 500 when the %s counter is already zero',
    async (stage) => {
      await fixture.run(async (args) => {
        const s = await closeScenario(args, { stage });
        await args.ctx.db
          .update(schema.vacancyStageCount)
          .set({ count: 0 })
          .where(eq(schema.vacancyStageCount.vacancyId, s.vacancyId));
        const response = await closeRoutes(args, args.identity).reject(
          s.application.id,
          bodyOf('reject'),
        );
        expect(response.status).toBe(500);
        expect(await stored(args, s.application.id)).toMatchObject({
          stage,
          version: 1,
        });
        expect(await eventsOf(args, s.application.id)).toHaveLength(0);
        expect(
          (await interviewsOf(args, s.application.id))[0]!.cancelledAt,
        ).toBeNull();
      });
    },
  );
});
