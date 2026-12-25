import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import { appendEvent } from '../../server/events';
import {
  getCandidateCard,
  getCandidateHistory,
} from '../../server/services/candidate-card';
import { listVacancyHistoryPage } from '../../server/services/vacancy-history';
import type { Args } from '../support/application-world';
import { createAuthFixture } from '../support/auth-fixture';
import { at, tasksRoute, tasksWorld } from '../support/tasks-world';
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

const NOW = '2026-11-17T15:30:00.000Z';
const NOTES = 'Нотатки перенесеного скринінгу';
const SUMMARY = 'Перенесений підсумок для тімліда';

const headContext = (args: Args, userId: string, verticalId: string) => ({
  ...args.ctx,
  identity: {
    authUserId: randomUUID(),
    sessionId: randomUUID(),
    aal: 'aal2' as const,
  },
  auth: buildAuthContext({
    userId: userId as UserId,
    roles: [{ role: 'HEAD_RECRUITER', verticalId }],
    aal: 'aal2',
    timezone: 'Europe/Kyiv',
  }),
});

describe('readers accept the routing events [ROUTE-02, ROUTE-03, ADR-026 §5, §9]', () => {
  it('shows carried screening data and lists no unknown history type', async () => {
    await fixture.run(async (args) => {
      const w = await tasksWorld(args);
      const successor = await w.pending();
      await at(args, NOW);
      const head = headContext(args, w.head.id, w.verticalId);
      const subject = {
        subjectType: 'application',
        subjectId: successor.id,
        verticalId: successor.verticalId,
        vacancyId: successor.vacancyId,
        candidateId: successor.candidateId,
        applicationId: successor.id,
      };
      await appendEvent(args.ctx.db, head, {
        ...subject,
        type: 'application.screening_carried',
        payload: {},
        pii: { screeningNotes: NOTES, tlSummary: SUMMARY },
      });
      await appendEvent(args.ctx.db, head, {
        ...subject,
        type: 'application.routed',
        payload: {
          fromTeamLeadId: w.otherTeamLead.id,
          toTeamLeadId: w.teamLead.id,
          mode: 'AUTO',
        },
      });
      await appendEvent(args.ctx.db, head, {
        ...subject,
        type: 'application.reactivated',
        payload: { side: 'TO' },
      });
      await appendEvent(args.ctx.db, head, {
        type: 'vacancy.priority_override_changed',
        subjectType: 'vacancy',
        subjectId: successor.vacancyId,
        verticalId: successor.verticalId,
        vacancyId: successor.vacancyId,
        payload: { from: null, to: 0 },
      });

      const tasks = await tasksRoute(args, w.teamLead.identity)();
      expect(tasks.body!.items).toEqual([
        expect.objectContaining({
          kind: 'TL_DECISION',
          recruiterSummary: SUMMARY,
        }),
      ]);
      const card = await getCandidateCard(head, successor.candidateId);
      expect(card.applications[0]!.screening).toEqual({
        notes: NOTES,
        summary: SUMMARY,
      });
      const history = await getCandidateHistory(head, successor.candidateId, {
        filter: 'all',
      });
      const vacancyHistory = await listVacancyHistoryPage(
        head,
        successor.vacancyId,
        {},
      );
      const routingTypes = (listed: readonly { readonly type: string }[]) =>
        listed
          .map((item) => item.type)
          .filter((type) => /rout|carr|react|override/.test(type));
      expect(routingTypes(history.items)).toEqual(['application.reactivated']);
      expect(routingTypes(vacancyHistory.items)).toEqual([
        'vacancy.priority_override_changed',
      ]);
    });
  });
});
