import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadAuthContext } from '../../server/context/request-context';
import {
  getCandidateCard,
  getCandidateHistory,
} from '../../server/services/candidate-card';
import { createAuthFixture } from '../support/auth-fixture';
import {
  auditsOf,
  eventsOf,
  interviewsOf,
  recounted,
  serialized,
  stored,
  MEET,
  SUBMITTED_AT,
} from '../support/close-world';
import {
  addAttempt,
  attemptsOf,
  forceBody,
  forcedEventsOf,
  forceScenario,
  FORCE_AT,
  FORCE_COMMENT,
  INTERVIEW_AT,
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

const RANK = {
  SUBMITTED_TO_TL: 3,
  TL_INTERVIEW: 4,
  POLYGRAPH: 5,
  OFFER: 6,
} as const;

const PAIRS = [
  ['NEW', 'SUBMITTED_TO_TL'],
  ['NEW', 'TL_INTERVIEW'],
  ['NEW', 'POLYGRAPH'],
  ['NEW', 'OFFER'],
  ['IN_WORK', 'TL_INTERVIEW'],
  ['IN_WORK', 'POLYGRAPH'],
  ['IN_WORK', 'OFFER'],
  ['SUBMITTED_TO_TL', 'POLYGRAPH'],
  ['SUBMITTED_TO_TL', 'OFFER'],
  ['TL_INTERVIEW', 'OFFER'],
  ['POLYGRAPH', 'OFFER'],
] as const;

describe('POST /api/v1/applications/{id}/force-move allowed pairs [PIPE-02, D181, D297]', () => {
  it.each(PAIRS)('%s to %s', async (from, to) => {
    await fixture.run(async (args) => {
      const s = await forceScenario(args, { stage: from });
      const id = s.application.id;
      const attempt = {
        applicationId: id,
        verticalId: s.verticalId,
        userId: s.colleague.id,
      };
      if (to === 'OFFER') await addAttempt(args, attempt);
      args.at(FORCE_AT);

      const response = await s.force(id, forceBody(to));
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        id,
        stage: to,
        version: 2,
      });

      const early = from === 'NEW' || from === 'IN_WORK';
      const row = await stored(args, id);
      expect(row).toMatchObject({
        stage: to,
        version: 2,
        maxStageReached: RANK[to],
        teamLeadId: s.teamLead.id,
        tlDecision: to === 'SUBMITTED_TO_TL' ? 'PENDING' : 'ACCEPTED',
        ownerId: s.ownerId,
        sourcerId: s.sourcerId,
        routed: false,
      });
      expect(row.stageEnteredAt).toEqual(FORCE_AT);
      expect(row.lastActivityAt).toEqual(FORCE_AT);
      if (early) expect(row.submittedAt).toEqual(FORCE_AT);
      else
        expect(row.submittedAt).toEqual(
          from === 'SUBMITTED_TO_TL' ? SUBMITTED_AT : null,
        );
      if (to === 'SUBMITTED_TO_TL')
        expect(row).toMatchObject({
          tlRemindOn: '2026-11-18',
          tlEscalateOn: '2026-11-20',
          tlDecidedAt: null,
        });

      const interviews = await interviewsOf(args, id);
      const tlInterviews = interviews.filter(
        (item) => item.kind === 'TL_INTERVIEW',
      );
      if (to === 'TL_INTERVIEW')
        expect(tlInterviews).toEqual([
          expect.objectContaining({
            status: 'SCHEDULED',
            meetUrl: MEET,
            durationMinutes: 45,
            interviewerId: s.teamLead.id,
            scheduledAt: new Date(INTERVIEW_AT),
          }),
        ]);
      else expect(tlInterviews).toEqual([]);
      if (from === 'IN_WORK')
        expect(
          interviews.find((item) => item.kind === 'SCREENING'),
        ).toMatchObject({ status: 'CANCELLED', completedAt: null });

      const attempts = await attemptsOf(args, id);
      if (to === 'POLYGRAPH')
        expect(attempts).toMatchObject([
          { status: 'UNASSIGNED', attemptNo: 1, hrUserId: null },
        ]);

      expect(await forcedEventsOf(args, id)).toEqual([
        {
          actorId: s.admin.id,
          actorKind: 'ADMIN_FORCE',
          payload: { v: 1, from, to, recipientUserIds: expect.any(Array) },
          pii: { comment: FORCE_COMMENT },
        },
      ]);
      const types = (await eventsOf(args, id)).map((event) => event.type);
      expect(types).not.toContain('application.stage_changed');
      expect(types.includes('interview.scheduled')).toBe(to === 'TL_INTERVIEW');
      const audits = await auditsOf(args, id);
      expect(audits).toMatchObject([
        {
          action: 'application.force_moved',
          actorKind: 'ADMIN_FORCE',
          before: { stage: from, version: 1 },
          after: { stage: to, version: 2 },
        },
      ]);
      expect(serialized(audits)).not.toContain(FORCE_COMMENT);
      expect(await recounted(args, s.vacancyId)).toEqual({ [to]: 1 });
    });
  });

  it('cancels the open attempt on the way out of POLYGRAPH and keeps the proven one', async () => {
    await fixture.run(async (args) => {
      const s = await forceScenario(args, { stage: 'POLYGRAPH' });
      const id = s.application.id;
      const target = {
        applicationId: id,
        verticalId: s.verticalId,
        userId: s.colleague.id,
      };
      await addAttempt(args, target);
      await addAttempt(args, target, {
        attemptNo: 2,
        status: 'UNASSIGNED',
        result: false,
      });

      expect((await s.force(id, forceBody('OFFER'))).status).toBe(200);
      expect((await attemptsOf(args, id)).map((row) => row.status)).toEqual([
        'PASSED',
        'CANCELLED',
      ]);
      expect((await eventsOf(args, id)).map((event) => event.type)).toContain(
        'polygraph.cancelled',
      );
    });
  });

  it('shows the forced move with its comment in the history and dates only the target on the stage bar', async () => {
    await fixture.run(async (args) => {
      const s = await forceScenario(args);
      args.at(FORCE_AT);
      expect(
        (await s.force(s.application.id, forceBody('POLYGRAPH'))).status,
      ).toBe(200);
      const ctx = {
        ...args.ctx,
        identity: s.head.identity,
        auth: await loadAuthContext(
          args.ctx.db,
          s.head.identity,
          args.ctx.clock,
        ),
      };
      const history = await getCandidateHistory(ctx, s.candidateId, {
        filter: 'all',
      });
      expect(history.items).toContainEqual(
        expect.objectContaining({
          type: 'application.force_moved',
          data: { from: 'NEW', to: 'POLYGRAPH' },
          comment: FORCE_COMMENT,
        }),
      );
      const card = await getCandidateCard(ctx, s.candidateId);
      expect(
        card.applications[0]?.stageEntries?.map((entry) => entry.stage),
      ).toEqual(['POLYGRAPH']);
    });
  });
});
