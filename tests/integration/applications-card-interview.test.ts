import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { candidateCardApplicationSchema } from '../../lib/schemas/candidate-card';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import * as schema from '../../server/db/schema';
import { NotFoundError } from '../../server/http/errors';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { passTlInterview } from '../../server/services/application-interview-result';
import {
  counterReschedule,
  requestReschedule,
} from '../../server/services/application-reschedule';
import { listApplicationBoard } from '../../server/services/application-board';
import { interviewCalendarFile } from '../../server/services/calendar';
import { getCandidateCard } from '../../server/services/candidate-card';
import {
  addUser,
  addVertical,
  type Args,
  type Role,
} from '../support/application-world';
import { createAuthFixture } from '../support/auth-fixture';
import { closeScenario, MEET } from '../support/close-world';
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

const HOUR = 3_600_000;
const FEEDBACK = 'Добре знає воронку та метрики';
const TL_COMMENT = 'Не зможу у цей час';
const RECRUITER_COMMENT = 'Кандидат може лише ввечері';

const serviceContext = (
  args: Args,
  userId: string,
  role: Role,
  verticalId: string | null,
) => ({
  ...args.ctx,
  identity: {
    authUserId: randomUUID(),
    sessionId: randomUUID(),
    aal: 'aal2' as const,
  },
  auth: buildAuthContext({
    userId: userId as UserId,
    roles: [{ role, verticalId }],
    aal: 'aal2',
    timezone: 'Europe/Kyiv',
  }),
});

async function scenario(
  args: Args,
  startsInMs: number,
  kind: 'SCREENING' | 'TL_INTERVIEW' = 'TL_INTERVIEW',
) {
  const s = await closeScenario(args, {
    stage: kind === 'SCREENING' ? 'NEW' : 'SUBMITTED_TO_TL',
  });
  const id = s.application.id;
  await args.ctx.db
    .update(schema.application)
    .set(
      kind === 'SCREENING'
        ? { stage: 'IN_WORK', maxStageReached: 2 }
        : { stage: 'TL_INTERVIEW', maxStageReached: 4 },
    )
    .where(eq(schema.application.id, id));
  const startsAt = new Date(args.ctx.clock.now().getTime() + startsInMs);
  await args.ctx.db.insert(schema.interview).values({
    applicationId: id,
    kind,
    status: 'SCHEDULED',
    meetUrl: MEET,
    scheduledAt: startsAt,
    interviewerId: kind === 'SCREENING' ? null : s.teamLead.id,
    createdBy: args.user.id,
  });
  await recountStageCounts(args.ctx.db);
  const add = async (role: Role, verticalId: string | null) =>
    (await addUser(args, role, verticalId, { aal: 'aal2' })).id;
  const v = s.verticalId;
  const people = {
    admin: serviceContext(args, await add('ADMIN', null), 'ADMIN', null),
    head: serviceContext(args, s.head.id, 'HEAD_RECRUITER', v),
    owner: serviceContext(args, args.user.id, 'RECRUITER', v),
    sourcer: serviceContext(args, s.colleague.id, 'RECRUITER', v),
    teamLead: serviceContext(args, s.teamLead.id, 'TEAM_LEAD', v),
    otherTeamLead: serviceContext(
      args,
      await add('TEAM_LEAD', v),
      'TEAM_LEAD',
      v,
    ),
    hr: serviceContext(args, await add('HR', v), 'HR', v),
    headHr: serviceContext(args, await add('HEAD_HR', v), 'HEAD_HR', v),
    finance: serviceContext(args, await add('FINANCE', null), 'FINANCE', null),
    otherVertical: serviceContext(
      args,
      s.head.id,
      'HEAD_RECRUITER',
      await addVertical(args),
    ),
  };
  return { ...s, id, startsAt, people };
}
type Scenario = Awaited<ReturnType<typeof scenario>>;
type Person = keyof Scenario['people'];

const cardOf = async (s: Scenario, person: Person) => {
  const card = await getCandidateCard(s.people[person], s.candidateId);
  return card.applications.find((row) => row.id === s.id)!;
};

const unreadable = async (s: Scenario, names: readonly Person[]) => {
  for (const name of names)
    await expect(cardOf(s, name), name).rejects.toBeInstanceOf(NotFoundError);
};

const later = (s: Scenario, hours: number) =>
  new Date(s.startsAt.getTime() + hours * HOUR).toISOString();

const request = (s: Scenario) =>
  requestReschedule(
    s.people.teamLead,
    s.id,
    {
      expectedVersion: 1,
      slots: [{ startsAt: later(s, 24) }],
      comment: TL_COMMENT,
    },
    randomUUID(),
  );

const codes = async (s: Scenario, person: Person) =>
  (await cardOf(s, person)).actions.map((item) => item.action);

describe('card interview facts [PIPE-08, RESCH-01..03, ADR-025 §6]', () => {
  it('shows time, duration and Meet to every reader of the application and nobody else', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args, 48 * HOUR);
      for (const name of [
        'admin',
        'head',
        'owner',
        'sourcer',
        'teamLead',
      ] as const) {
        const card = await cardOf(s, name);
        expect(card.interview, name).toEqual({
          id: expect.any(String),
          status: 'SCHEDULED',
          scheduledAt: s.startsAt.toISOString(),
          durationMinutes: 45,
          meetUrl: MEET,
          result: null,
          completedAt: null,
          recordedOnBehalf: false,
          reschedule: null,
        });
        expect(card.interviewAt, name).toBe(s.startsAt.toISOString());
        expect(card.teamLeadName, name).toEqual(expect.any(String));
        expect(card.canManageInterview, name).toBe(
          ['admin', 'head', 'owner'].includes(name),
        );
        expect(() =>
          candidateCardApplicationSchema.parse({ ...card, actions: [] }),
        ).not.toThrow();
      }
      await unreadable(s, [
        'otherTeamLead',
        'hr',
        'headHr',
        'finance',
        'otherVertical',
      ]);
    });
  });

  it('gives the interview id only to those who may download its calendar file', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args, 48 * HOUR);
      for (const name of [
        'admin',
        'head',
        'owner',
        'sourcer',
        'teamLead',
      ] as const) {
        const { id } = (await cardOf(s, name)).interview!;
        await expect(
          interviewCalendarFile(s.people[name], id!),
          name,
        ).resolves.toContain('BEGIN:VCALENDAR');
      }
      const { id } = (await cardOf(s, 'owner')).interview!;
      for (const name of ['otherTeamLead', 'hr', 'finance'] as const)
        await expect(
          interviewCalendarFile(s.people[name], id!),
          name,
        ).rejects.toThrow();
      await args.ctx.db
        .update(schema.vacancy)
        .set({
          deletedAt: args.ctx.clock.now(),
          deletedBy: args.user.id,
          deleteReason: 'Дубль',
        })
        .where(eq(schema.vacancy.id, s.application.vacancyId));
      expect((await cardOf(s, 'admin')).interview).not.toHaveProperty('id');
      await expect(
        interviewCalendarFile(s.people.admin, id!),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  it('gives the slots to the two sides and the comment only to the side that must answer', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args, 48 * HOUR);
      await request(s);
      const slots = [later(s, 24)];
      for (const name of ['admin', 'head', 'owner'] as const)
        expect((await cardOf(s, name)).interview!.reschedule, name).toEqual({
          status: 'PENDING_RECRUITER',
          slots,
          counterSlots: null,
          comment: TL_COMMENT,
        });
      expect((await cardOf(s, 'teamLead')).interview!.reschedule).toEqual({
        status: 'PENDING_RECRUITER',
        slots,
        counterSlots: null,
      });
      expect((await cardOf(s, 'sourcer')).interview!.reschedule).toEqual({
        status: 'PENDING_RECRUITER',
      });

      const counterSlots = [later(s, 30)];
      await counterReschedule(
        s.people.owner,
        s.id,
        {
          expectedVersion: 2,
          slots: [{ startsAt: counterSlots[0]! }],
          comment: RECRUITER_COMMENT,
        },
        randomUUID(),
      );
      for (const name of ['admin', 'teamLead'] as const)
        expect((await cardOf(s, name)).interview!.reschedule, name).toEqual({
          status: 'PENDING_TL',
          slots,
          counterSlots,
          comment: RECRUITER_COMMENT,
        });
      for (const name of ['head', 'owner'] as const)
        expect((await cardOf(s, name)).interview!.reschedule, name).toEqual({
          status: 'PENDING_TL',
          slots,
          counterSlots,
        });
      const sourcer = await cardOf(s, 'sourcer');
      expect(sourcer.interview!.reschedule).toEqual({ status: 'PENDING_TL' });
      expect(JSON.stringify(sourcer)).not.toContain(RECRUITER_COMMENT);
      expect(JSON.stringify(sourcer)).not.toContain(TL_COMMENT);
    });
  });

  it('shows the feedback to the readers of the screening notes, HR and Head HR from the polygraph', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args, -HOUR);
      await passTlInterview(
        s.people.owner,
        s.id,
        { expectedVersion: 1, feedback: FEEDBACK },
        randomUUID(),
      );
      for (const name of [
        'admin',
        'head',
        'owner',
        'sourcer',
        'teamLead',
        'hr',
        'headHr',
      ] as const) {
        const card = await cardOf(s, name);
        expect(card.interview, name).toMatchObject({
          status: 'COMPLETED',
          result: 'PASS',
          completedAt: args.ctx.clock.now().toISOString(),
          recordedOnBehalf: true,
          feedback: FEEDBACK,
        });
        expect(card.canManageInterview, name).toBe(
          ['admin', 'head', 'owner'].includes(name),
        );
        expect(card.interviewAt, name).toBeUndefined();
        expect(JSON.stringify(card), name).not.toContain(s.teamLead.id);
      }
      await unreadable(s, ['otherTeamLead', 'finance', 'otherVertical']);

      await args.ctx.db
        .update(schema.application)
        .set({ teamLeadId: s.people.otherTeamLead.auth.userId })
        .where(eq(schema.application.id, s.id));
      const next = await cardOf(s, 'otherTeamLead');
      expect(next.interview).toMatchObject({ result: 'PASS' });
      expect(next.interview).not.toHaveProperty('feedback');
      expect(JSON.stringify(next)).not.toContain(FEEDBACK);
    });
  });

  it('does not mark a result of the Team Lead as recorded on behalf', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args, -HOUR);
      await passTlInterview(
        s.people.teamLead,
        s.id,
        { expectedVersion: 1, feedback: FEEDBACK },
        randomUUID(),
      );
      expect((await cardOf(s, 'owner')).interview).toMatchObject({
        recordedOnBehalf: false,
      });
    });
  });

  it('warns about a vacancy on hold or cancelled while the application is active', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args, 48 * HOUR);
      expect(await cardOf(s, 'owner')).not.toHaveProperty('vacancyWarning');
      const closedAt = args.ctx.clock.now();
      const move = (status: 'ON_HOLD' | 'CANCELLED' | 'FILLED') =>
        args.ctx.db
          .update(schema.vacancy)
          .set({
            status,
            closedAt: status === 'ON_HOLD' ? null : closedAt,
            cancelledAt: status === 'CANCELLED' ? closedAt : null,
          })
          .where(eq(schema.vacancy.id, s.application.vacancyId));
      for (const status of ['ON_HOLD', 'FILLED', 'CANCELLED'] as const) {
        await move(status);
        for (const name of ['owner', 'teamLead'] as const)
          expect((await cardOf(s, name)).vacancyWarning, status).toBe(
            status === 'FILLED' ? undefined : status,
          );
      }
      await args.ctx.db
        .update(schema.application)
        .set({ stage: 'WITHDRAWN', closedAt: args.ctx.clock.now() })
        .where(eq(schema.application.id, s.id));
      expect(await cardOf(s, 'owner')).not.toHaveProperty('vacancyWarning');
    });
  });

  it('gives the board card the interview state and the pass from move.polygraph', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args, -HOUR);
      const boardCard = async (person: Person) => {
        const board = await listApplicationBoard(s.people[person], {
          verticalId: s.verticalId,
          mine: false,
        });
        return board.columns
          .flatMap((column) => column.items)
          .find((item) => item.id === s.id)!;
      };
      for (const name of ['head', 'owner', 'teamLead'] as const) {
        const card = await boardCard(name);
        expect(card.interview, name).toEqual({
          status: 'SCHEDULED',
          scheduledAt: s.startsAt.toISOString(),
          reschedule: null,
        });
        expect(
          card.actions.map((item) => item.action),
          name,
        ).toContain('TL_INTERVIEW_PASS');
      }
      const sourcer = await boardCard('sourcer');
      expect(sourcer.actions.map((item) => item.action)).not.toContain(
        'TL_INTERVIEW_PASS',
      );
    });
  });

  it('marks an open reschedule request on the board card', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args, 48 * HOUR);
      await request(s);
      const board = await listApplicationBoard(s.people.owner, {
        verticalId: s.verticalId,
        mine: false,
      });
      const card = board.columns.flatMap((column) => column.items)[0]!;
      expect(card.interview).toMatchObject({
        status: 'RESCHEDULE_PENDING',
        reschedule: 'PENDING_RECRUITER',
      });
    });
  });

  it('omits a cancelled interview', async () => {
    await fixture.run(async (args) => {
      const s = await scenario(args, 48 * HOUR);
      await args.ctx.db
        .update(schema.interview)
        .set({ status: 'CANCELLED', cancelledAt: args.ctx.clock.now() })
        .where(
          and(
            eq(schema.interview.applicationId, s.id),
            eq(schema.interview.kind, 'TL_INTERVIEW'),
          ),
        );
      const card = await cardOf(s, 'owner');
      expect(card).not.toHaveProperty('interview');
      expect(card).not.toHaveProperty('interviewAt');
    });
  });

  it('derives the actions from the interview facts per role', async () => {
    await fixture.run(async (args) => {
      const before = await scenario(args, 48 * HOUR);
      expect(await codes(before, 'teamLead')).toContain('REQUEST_RESCHEDULE');
      expect(await codes(before, 'admin')).toContain('REQUEST_RESCHEDULE');
      for (const name of ['head', 'owner', 'sourcer'] as const)
        expect(await codes(before, name), name).not.toContain(
          'REQUEST_RESCHEDULE',
        );
      expect(await codes(before, 'owner')).not.toContain('TL_INTERVIEW_PASS');
    });
    await fixture.run(async (args) => {
      const started = await scenario(args, -HOUR);
      for (const name of ['admin', 'head', 'owner', 'teamLead'] as const)
        expect(await codes(started, name), name).toContain('TL_INTERVIEW_PASS');
      expect(await codes(started, 'sourcer')).not.toContain(
        'TL_INTERVIEW_PASS',
      );
    });
  });
});

describe('screening Meet link on the card [D211, PIPE-04]', () => {
  const screening = (args: Args) => scenario(args, 48 * HOUR, 'SCREENING');

  it('goes to the callers who manage the interview and to nobody else', async () => {
    await fixture.run(async (args) => {
      const s = await screening(args);
      for (const name of ['admin', 'head', 'owner'] as const) {
        const card = await cardOf(s, name);
        expect(card.screeningMeetUrl, name).toBe(MEET);
        expect(card.meetLinkStored, name).toBe(true);
      }
      const sourcer = await cardOf(s, 'sourcer');
      expect(sourcer.meetLinkStored).toBe(true);
      expect(sourcer).not.toHaveProperty('screeningMeetUrl');
      expect(JSON.stringify(sourcer)).not.toContain(MEET);
      await unreadable(s, [
        'teamLead',
        'otherTeamLead',
        'hr',
        'headHr',
        'finance',
        'otherVertical',
      ]);
    });
  });

  it('is gone after the screening stage', async () => {
    await fixture.run(async (args) => {
      const s = await screening(args);
      await args.ctx.db
        .update(schema.application)
        .set({ stage: 'SUBMITTED_TO_TL', maxStageReached: 3 })
        .where(eq(schema.application.id, s.id));
      for (const name of ['admin', 'head', 'owner'] as const) {
        const card = await cardOf(s, name);
        expect(card, name).not.toHaveProperty('screeningMeetUrl');
      }
    });
  });
});
