import { applicationTasks } from '../support/application-tasks';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  APPLICATION_ACTIONS,
  BOARD_ACTIONS,
} from '../../lib/application-actions';
import type { MyTasks, TaskKind } from '../../lib/schemas/tasks';
import { VACANCY_STATUSES } from '../../lib/vacancy-filters';
import { buildAuthContext } from '../../server/authz/context';
import type { RoleCode, UserId } from '../../server/authz/types';
import { vacancyPolicy } from '../../server/domain/pipeline/vacancy-policy';
import * as schema from '../../server/db/schema';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { updateTlInterview } from '../../server/services/application-interview-change';
import {
  passTlInterview,
  rejectTlInterview,
} from '../../server/services/application-interview-result';
import { scheduleTlInterview } from '../../server/services/application-interview-schedule';
import {
  acceptRescheduleCounter,
  counterReschedule,
  requestReschedule,
} from '../../server/services/application-reschedule';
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

const RELEASED = [
  'SCHEDULE_TL_INTERVIEW',
  'INTERVIEW_UPDATE',
  'REQUEST_RESCHEDULE',
  'COUNTER_PROPOSE',
  'TL_CONFIRM_COUNTER',
  'TL_INTERVIEW_PASS',
  'TL_INTERVIEW_REJECT',
];
const LISTS = [APPLICATION_ACTIONS, BOARD_ACTIONS] as unknown as string[][];
beforeAll(() => {
  for (const list of LISTS) list.push(...RELEASED);
});
afterAll(() => {
  for (const list of LISTS)
    for (const action of RELEASED) list.splice(list.indexOf(action), 1);
});

const MEET = 'https://meet.google.com/abc-defg-hij';
const OTHER_MEET = 'https://meet.google.com/xyz-abcd-efg';
const NOW = '2026-11-17T15:30:00.000Z';
const YESTERDAY = '2026-11-16T09:00:00.000Z';
const STARTED = '2026-11-17T13:00:00.000Z';
const AHEAD = '2026-11-20T09:00:00.000Z';

type World = Awaited<ReturnType<typeof tasksWorld>>;
type Placed = Awaited<ReturnType<World['place']>>;
type PlaceOptions = Parameters<World['place']>[1];

const tlStage = (w: World, options: PlaceOptions = {}) =>
  w.place('TL_INTERVIEW', {
    teamLeadId: w.teamLead.id,
    ...options,
    application: {
      maxStageReached: 4,
      tlDecision: 'ACCEPTED',
      tlDecidedAt: new Date(YESTERDAY),
      tlDecidedBy: w.teamLead.id,
      submittedAt: new Date(YESTERDAY),
      ...options.application,
    },
  });

async function interviewOf(
  args: Args,
  w: World,
  application: Placed,
  values: Partial<typeof schema.interview.$inferInsert> = {},
) {
  const [row] = await args.ctx.db
    .insert(schema.interview)
    .values({
      applicationId: application.id,
      kind: 'TL_INTERVIEW',
      meetUrl: MEET,
      scheduledAt: new Date(AHEAD),
      durationMinutes: 45,
      interviewerId: w.teamLead.id,
      createdBy: args.user.id,
      createdAt: new Date(YESTERDAY),
      ...values,
    })
    .returning();
  return row!;
}

const setInterview = (
  args: Args,
  id: string,
  values: Partial<typeof schema.interview.$inferInsert>,
) =>
  args.ctx.db
    .update(schema.interview)
    .set(values)
    .where(eq(schema.interview.id, id));

async function requestFor(
  args: Args,
  w: World,
  interview: { id: string; applicationId: string },
  status: 'PENDING_RECRUITER' | 'PENDING_TL' | 'CANCELLED',
) {
  const slots = [{ startsAt: '2026-11-25T09:00:00.000Z' }];
  const [row] = await args.ctx.db
    .insert(schema.rescheduleRequest)
    .values({
      interviewId: interview.id,
      applicationId: interview.applicationId,
      requestedBy: w.teamLead.id,
      status,
      slots,
      counterSlots: status === 'PENDING_TL' ? slots : null,
      closedReason: status === 'CANCELLED' ? 'SUPERSEDED' : null,
    })
    .returning();
  return row!;
}

async function pendingInterview(
  args: Args,
  w: World,
  status: 'PENDING_RECRUITER' | 'PENDING_TL',
  options: {
    earlier?: number;
    scheduledAt?: string;
    application?: Placed;
  } = {},
) {
  const application = options.application ?? (await tlStage(w));
  const interview = await interviewOf(args, w, application, {
    status: 'RESCHEDULE_PENDING',
    scheduledAt: new Date(options.scheduledAt ?? AHEAD),
  });
  for (let n = 0; n < (options.earlier ?? 0); n++)
    await requestFor(args, w, interview, 'CANCELLED');
  const request = await requestFor(args, w, interview, status);
  return { application, interview, request };
}

async function letter(
  args: Args,
  application: Placed,
  interview: { id: string },
  status: 'FAILED' | 'MANUAL_REQUIRED' | 'PENDING' | 'SENT' | 'CANCELLED',
  options: { revision?: number; type?: string; createdAt?: string } = {},
) {
  await args.ctx.db.insert(schema.notificationDelivery).values({
    type: options.type ?? 'TL_INVITE',
    recipientKind: 'CANDIDATE',
    recipientCandidateId: application.candidateId,
    entityType: 'interview',
    entityId: interview.id,
    applicationId: application.id,
    revision: options.revision ?? 1,
    status,
    nextAttemptAt: status === 'PENDING' ? new Date(NOW) : null,
    dedupeKey: randomUUID(),
    createdAt: new Date(options.createdAt ?? YESTERDAY),
  });
}

async function timing(
  args: Args,
  application: Placed,
  interview: { id: string },
  actorId: string,
  occurredAt: string,
  change?: { previousAt: string; scheduledAt: string },
) {
  await args.ctx.db.insert(schema.entityEvent).values({
    occurredAt: new Date(occurredAt),
    actorId,
    actorKind: 'USER',
    type: change ? 'interview.updated' : 'interview.scheduled',
    verticalId: application.verticalId,
    vacancyId: application.vacancyId,
    candidateId: application.candidateId,
    applicationId: application.id,
    subjectType: 'application',
    subjectId: application.id,
    payload: {
      v: 1,
      kind: 'TL_INTERVIEW',
      interviewId: interview.id,
      ...(change ?? { scheduledAt: AHEAD }),
    },
  });
}

async function read(
  args: Args,
  person: { identity: Parameters<typeof tasksRoute>[1] },
) {
  const { status, body } = await tasksRoute(args, person.identity)();
  expect(status).toBe(200);
  return body!;
}

const pairs = (body: MyTasks) =>
  applicationTasks(body.items)
    .map((item) => `${item.kind}:${item.applicationId}`)
    .sort();
const expected = (...tasks: [TaskKind, Placed][]) =>
  tasks.map(([kind, application]) => `${kind}:${application.id}`).sort();
const owner = (args: Args) => ({ identity: args.identity });

async function everyState(
  args: Args,
  w: World,
  extra: Partial<typeof schema.application.$inferInsert> = {},
) {
  const tl = (options: PlaceOptions = {}) =>
    tlStage(w, {
      ...options,
      application: { ...extra, ...options.application },
    });
  const accepted = await w.place('SUBMITTED_TO_TL', {
    teamLeadId: w.teamLead.id,
    application: {
      maxStageReached: 3,
      tlDecision: 'ACCEPTED',
      tlDecidedAt: new Date(YESTERDAY),
      tlDecidedBy: w.teamLead.id,
      submittedAt: new Date(YESTERDAY),
      ...extra,
    },
  });
  const asked = await pendingInterview(args, w, 'PENDING_RECRUITER', {
    application: await tl(),
  });
  const repeated = await pendingInterview(args, w, 'PENDING_RECRUITER', {
    earlier: 1,
    application: await tl(),
  });
  const countered = await pendingInterview(args, w, 'PENDING_TL', {
    earlier: 1,
    application: await tl(),
  });
  const held = await tl();
  await interviewOf(args, w, held, { scheduledAt: new Date(STARTED) });
  const missed = await tl();
  await interviewOf(args, w, missed, {
    status: 'NO_SHOW_CANDIDATE',
    scheduledAt: new Date(STARTED),
  });
  const unsent = await tl();
  await letter(
    args,
    unsent,
    await interviewOf(args, w, unsent),
    'MANUAL_REQUIRED',
  );
  const moved = await tl();
  await timing(
    args,
    moved,
    await interviewOf(args, w, moved),
    args.user.id,
    YESTERDAY,
  );
  return {
    accepted,
    asked: asked.application,
    repeated: repeated.application,
    countered: countered.application,
    held,
    missed,
    unsent,
    moved,
  };
}

describe('GET /api/v1/me/tasks: interview tasks by role [UI-01-2, D200-18, D202-8]', () => {
  it('gives each person only the tasks of the §10 table', async () => {
    await fixture.run(async (args) => {
      const w = await tasksWorld(args);
      const s = await everyState(args, w);
      const foreign = await w.place('TL_INTERVIEW', {
        vacancyId: w.foreignVacancy,
        verticalId: w.otherVertical,
        positionId: w.foreignPosition,
        teamLeadId: w.foreignLead.id,
        ownerId: w.foreignHead.id,
        application: {
          maxStageReached: 4,
          tlDecision: 'ACCEPTED',
          tlDecidedAt: new Date(YESTERDAY),
          tlDecidedBy: w.foreignLead.id,
          submittedAt: new Date(YESTERDAY),
        },
      });
      await interviewOf(args, w, foreign, {
        scheduledAt: new Date(STARTED),
        interviewerId: w.foreignLead.id,
      });
      await at(args, NOW);

      expect(pairs(await read(args, owner(args)))).toEqual(
        expected(
          ['SCHEDULE_INTERVIEW', s.accepted],
          ['ANSWER_RESCHEDULE', s.asked],
          ['ANSWER_RESCHEDULE', s.repeated],
          ['MARK_ATTENDANCE', s.held],
          ['REAPPOINT', s.missed],
        ),
      );
      expect(pairs(await read(args, w.teamLead))).toEqual(
        expected(
          ['CONFIRM_TIME', s.countered],
          ['ENTER_RESULT', s.held],
          ['REVIEW_TIME', s.moved],
        ),
      );
      expect(pairs(await read(args, w.head))).toEqual(
        expected(['REPEAT_RESCHEDULE', s.repeated]),
      );
      expect(pairs(await read(args, w.foreignLead))).toEqual(
        expected(['ENTER_RESULT', foreign]),
      );
      expect(pairs(await read(args, w.foreignHead))).toEqual(
        expected(['MARK_ATTENDANCE', foreign]),
      );
      for (const person of [
        w.colleague,
        w.otherTeamLead,
        w.admin,
        w.hr,
        w.headHr,
      ])
        expect((await read(args, person)).items).toEqual([]);
      expect((await tasksRoute(args, w.finance.identity)()).status).toBe(404);
    });
  });

  it('carries the no-show side, the overdue flags and no contacts, links or recipients', async () => {
    await fixture.run(async (args) => {
      const w = await tasksWorld(args);
      const s = await everyState(args, w);
      await at(args, NOW);
      const { body, text } = await tasksRoute(args, args.identity)();
      const item = (application: Placed) =>
        applicationTasks(body!.items).find(
          (i) => i.applicationId === application.id,
        );
      expect(item(s.missed)).toMatchObject({ noShowBy: 'CANDIDATE' });
      expect(item(s.held)).toMatchObject({ overdue: true, at: STARTED });
      expect(item(s.asked)).toMatchObject({ overdue: false, at: AHEAD });
      for (const secret of [MEET, 'recipientUserIds', '@example.test'])
        expect(text).not.toContain(secret);
    });
  });

  it('never lists an interview task of a deleted application', async () => {
    await fixture.run(async (args) => {
      const w = await tasksWorld(args);
      await everyState(args, w, {
        deletedAt: new Date(YESTERDAY),
        deletedBy: w.head.id,
        deleteReason: 'Дублікат',
      });
      await at(args, NOW);
      for (const person of [owner(args), w.teamLead, w.head])
        expect((await read(args, person)).items).toEqual([]);
    });
  });
});

describe('interview tasks disappear [UI-01-2, D202-7]', () => {
  it('drops schedule, answer and repeat once done, and keeps repeat only while the recruiter must answer', async () => {
    await fixture.run(async (args) => {
      const w = await tasksWorld(args);
      const repeated = await pendingInterview(args, w, 'PENDING_RECRUITER', {
        earlier: 1,
      });
      await at(args, NOW);
      expect(pairs(await read(args, w.head))).toHaveLength(1);
      await args.ctx.db
        .update(schema.rescheduleRequest)
        .set({
          status: 'PENDING_TL',
          counterSlots: [{ startsAt: '2026-11-26T09:00:00.000Z' }],
        })
        .where(eq(schema.rescheduleRequest.id, repeated.request.id));
      expect((await read(args, w.head)).items).toEqual([]);
      expect((await read(args, owner(args))).items).toEqual([]);
      expect(pairs(await read(args, w.teamLead))).toEqual(
        expected(['CONFIRM_TIME', repeated.application]),
      );
    });
  });

  it('drops attendance and result on a result, and turns a no-show into reappoint until a new time', async () => {
    await fixture.run(async (args) => {
      const w = await tasksWorld(args);
      const passed = await tlStage(w);
      const first = await interviewOf(args, w, passed, {
        scheduledAt: new Date(STARTED),
      });
      const absent = await tlStage(w);
      const second = await interviewOf(args, w, absent, {
        scheduledAt: new Date(STARTED),
      });
      await at(args, NOW);
      expect(pairs(await read(args, w.teamLead))).toHaveLength(2);
      await setInterview(args, first.id, {
        status: 'COMPLETED',
        result: 'PASS',
        completedAt: new Date(NOW),
      });
      await setInterview(args, second.id, { status: 'NO_SHOW_TL' });
      expect((await read(args, w.teamLead)).items).toEqual([]);
      const after = await read(args, owner(args));
      expect(after.items).toEqual([
        expect.objectContaining({
          kind: 'REAPPOINT',
          applicationId: absent.id,
          noShowBy: 'TL',
        }),
      ]);
      await interviewOf(args, w, absent, {
        status: 'CANCELLED',
        cancelledAt: new Date(NOW),
        createdAt: new Date(NOW),
      });
      expect(pairs(await read(args, owner(args)))).toEqual(
        expected(['REAPPOINT', absent]),
      );
      await interviewOf(args, w, absent, { createdAt: new Date(NOW) });
      expect((await read(args, owner(args))).items).toEqual([]);
    });
  });

  it.each(['FAILED', 'MANUAL_REQUIRED'] as const)(
    'asks nobody to send a %s letter by hand',
    async (status) => {
      await fixture.run(async (args) => {
        const w = await tasksWorld(args);
        const application = await tlStage(w);
        const interview = await interviewOf(args, w, application);
        await letter(args, application, interview, status);
        await at(args, NOW);
        for (const person of [owner(args), w.teamLead, w.head])
          expect((await read(args, person)).items).toEqual([]);
      });
    },
  );
});

describe('«Призначте співбесіду» follows the vacancy status [D208, ADR-025 §3.3]', () => {
  it('shows only while the policy lets the vacancy advance and comes back on reopening', async () => {
    await fixture.run(async (args) => {
      const w = await tasksWorld(args);
      const application = await w.place('SUBMITTED_TO_TL', {
        teamLeadId: w.teamLead.id,
        application: {
          maxStageReached: 3,
          tlDecision: 'ACCEPTED',
          tlDecidedAt: new Date(YESTERDAY),
          tlDecidedBy: w.teamLead.id,
          submittedAt: new Date(YESTERDAY),
        },
      });
      await at(args, NOW);
      const path = [
        'OPEN',
        'ON_HOLD',
        'OPEN',
        'FILLED',
        'OPEN',
        'CANCELLED',
      ] as const;
      expect(new Set<string>([...path, 'DRAFT'])).toEqual(
        new Set(VACANCY_STATUSES),
      );
      for (const status of path) {
        await args.ctx.db
          .update(schema.vacancy)
          .set({
            status,
            closedAt:
              status === 'FILLED' || status === 'CANCELLED'
                ? new Date(NOW)
                : null,
            cancelledAt: status === 'CANCELLED' ? new Date(NOW) : null,
          })
          .where(eq(schema.vacancy.id, w.ownVacancy));
        expect([status, pairs(await read(args, owner(args)))]).toEqual([
          status,
          vacancyPolicy(status).advance
            ? expected(['SCHEDULE_INTERVIEW', application])
            : status === 'FILLED'
              ? expected(['VACANCY_FILLED_CHECK', application])
              : [],
        ]);
      }
    });
  });
});

describe('«Перегляньте час співбесіди» [D202-8, ADR-025 §10]', () => {
  const change = {
    previousAt: '2026-11-19T09:00:00.000Z',
    scheduledAt: AHEAD,
  };
  const same = { previousAt: AHEAD, scheduledAt: AHEAD };

  it('reads the latest time-setting event of the open interview only', async () => {
    await fixture.run(async (args) => {
      const w = await tasksWorld(args);
      const place = async () => {
        const application = await tlStage(w);
        return {
          application,
          interview: await interviewOf(args, w, application),
        };
      };
      const byAdmin = await place();
      await timing(
        args,
        byAdmin.application,
        byAdmin.interview,
        w.admin.id,
        YESTERDAY,
      );
      const linkAfter = await place();
      await timing(
        args,
        linkAfter.application,
        linkAfter.interview,
        args.user.id,
        YESTERDAY,
        change,
      );
      await timing(
        args,
        linkAfter.application,
        linkAfter.interview,
        w.teamLead.id,
        NOW,
        same,
      );
      const acceptedByLead = await place();
      await timing(
        args,
        acceptedByLead.application,
        acceptedByLead.interview,
        args.user.id,
        YESTERDAY,
      );
      await timing(
        args,
        acceptedByLead.application,
        acceptedByLead.interview,
        w.teamLead.id,
        NOW,
        change,
      );
      const equalOnly = await place();
      await timing(
        args,
        equalOnly.application,
        equalOnly.interview,
        args.user.id,
        YESTERDAY,
        same,
      );
      const otherRow = await place();
      await timing(
        args,
        otherRow.application,
        { id: randomUUID() },
        args.user.id,
        YESTERDAY,
      );
      await at(args, NOW);
      expect(pairs(await read(args, w.teamLead))).toEqual(
        expected(
          ['REVIEW_TIME', byAdmin.application],
          ['REVIEW_TIME', linkAfter.application],
        ),
      );
      await setInterview(args, byAdmin.interview.id, {
        status: 'NO_SHOW_CANDIDATE',
      });
      await setInterview(args, linkAfter.interview.id, {
        scheduledAt: new Date(NOW),
      });
      expect((await read(args, w.teamLead)).items).toEqual([]);
    });
  });

  it.each([
    [
      'a plain week',
      '2026-11-16T09:00:00.000Z',
      '2026-11-19T21:59:59.000Z',
      '2026-11-19T22:00:00.000Z',
    ],
    [
      'the week of the autumn clock change',
      '2026-10-24T10:00:00.000Z',
      '2026-10-27T21:59:59.000Z',
      '2026-10-27T22:00:00.000Z',
    ],
  ])(
    'stays until the end of Kyiv day 3 in %s',
    async (_, changed, last, gone) => {
      await fixture.run(async (args) => {
        const w = await tasksWorld(args);
        const application = await tlStage(w);
        const interview = await interviewOf(args, w, application, {
          scheduledAt: new Date('2026-11-20T09:00:00.000Z'),
        });
        await timing(args, application, interview, args.user.id, changed);
        await at(args, last);
        expect(pairs(await read(args, w.teamLead))).toEqual(
          expected(['REVIEW_TIME', application]),
        );
        await at(args, gone);
        expect((await read(args, w.teamLead)).items).toEqual([]);
      });
    },
  );
});

describe('interview task time limits [UI-01-2]', () => {
  it('asks for attendance two hours after the start', async () => {
    await fixture.run(async (args) => {
      const w = await tasksWorld(args);
      const application = await tlStage(w);
      await interviewOf(args, w, application, {
        scheduledAt: new Date(STARTED),
      });
      await at(args, '2026-11-17T14:59:59.000Z');
      expect((await read(args, owner(args))).items).toEqual([]);
      await at(args, '2026-11-17T15:00:00.000Z');
      expect(pairs(await read(args, owner(args)))).toEqual(
        expected(['MARK_ATTENDANCE', application]),
      );
    });
  });

  it('asks for the result after the end and marks it overdue from the next Kyiv day, also on the day of a clock change', async () => {
    await fixture.run(async (args) => {
      const w = await tasksWorld(args);
      const application = await tlStage(w);
      await interviewOf(args, w, application, {
        scheduledAt: new Date('2026-10-25T20:00:00.000Z'),
      });
      await at(args, '2026-10-25T20:44:59.000Z');
      expect((await read(args, w.teamLead)).items).toEqual([]);
      await at(args, '2026-10-25T20:45:00.000Z');
      expect((await read(args, w.teamLead)).items[0]).toMatchObject({
        kind: 'ENTER_RESULT',
        overdue: false,
      });
      await at(args, '2026-10-25T21:59:59.000Z');
      expect((await read(args, w.teamLead)).items[0]).toMatchObject({
        overdue: false,
      });
      await at(args, '2026-10-25T22:00:00.000Z');
      expect((await read(args, w.teamLead)).items[0]).toMatchObject({
        kind: 'ENTER_RESULT',
        overdue: true,
      });
    });
  });

  it.each([
    ['PENDING_TL', ['MARK_ATTENDANCE']],
    ['PENDING_RECRUITER', ['ANSWER_RESCHEDULE']],
  ] as const)(
    'gives the owner one task two hours after the start with a %s request',
    async (status, kinds) => {
      await fixture.run(async (args) => {
        const w = await tasksWorld(args);
        await pendingInterview(args, w, status, { scheduledAt: STARTED });
        await at(args, NOW);
        expect(
          (await read(args, owner(args))).items.map((item) => item.kind),
        ).toEqual(kinds);
      });
    },
  );

  it('gives a Head Recruiter who owns the application one task for a repeated request', async () => {
    await fixture.run(async (args) => {
      const w = await tasksWorld(args);
      const { application } = await pendingInterview(
        args,
        w,
        'PENDING_RECRUITER',
        { earlier: 1 },
      );
      await args.ctx.db
        .update(schema.application)
        .set({ ownerId: w.head.id })
        .where(eq(schema.application.id, application.id));
      await at(args, NOW);
      expect(pairs(await read(args, w.head))).toEqual(
        expected(['ANSWER_RESCHEDULE', application]),
      );
    });
  });

  it('marks a request overdue once the current time passed, for the owner and the Head Recruiter', async () => {
    await fixture.run(async (args) => {
      const w = await tasksWorld(args);
      await pendingInterview(args, w, 'PENDING_RECRUITER', {
        earlier: 1,
        scheduledAt: STARTED,
      });
      await at(args, NOW);
      for (const person of [owner(args), w.head])
        expect((await read(args, person)).items[0]).toMatchObject({
          overdue: true,
        });
    });
  });
});

describe('interview tasks from the real writes [UI-01-2, ADR-025 §9]', () => {
  const contextOf = (
    args: Args,
    userId: string,
    role: RoleCode,
    verticalId: string,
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

  it.each([
    ['a new time', '2026-11-25T09:00:00.000Z'],
    ['the present time', AHEAD],
  ])(
    'follows the writes up to an accepted counter slot with %s',
    async (_, countered) => {
      await fixture.run(async (args) => {
        const w = await tasksWorld(args);
        const application = await w.place('SUBMITTED_TO_TL', {
          teamLeadId: w.teamLead.id,
          application: {
            maxStageReached: 3,
            tlDecision: 'ACCEPTED',
            tlDecidedAt: new Date(YESTERDAY),
            tlDecidedBy: w.teamLead.id,
            submittedAt: new Date(YESTERDAY),
          },
        });
        await recountStageCounts(args.ctx.db);
        await at(args, NOW);
        const recruiter = () =>
          contextOf(args, args.user.id, 'RECRUITER', w.verticalId);
        const lead = () =>
          contextOf(args, w.teamLead.id, 'TEAM_LEAD', w.verticalId);
        const leadKinds = async () =>
          (await read(args, w.teamLead)).items.map((item) => item.kind);

        expect(pairs(await read(args, owner(args)))).toEqual(
          expected(['SCHEDULE_INTERVIEW', application]),
        );

        await scheduleTlInterview(
          recruiter(),
          application.id,
          {
            expectedVersion: 1,
            scheduledAt: AHEAD,
            meetUrl: MEET,
            durationMinutes: 45,
          },
          randomUUID(),
        );
        expect(await leadKinds()).toEqual(['REVIEW_TIME']);
        expect((await read(args, owner(args))).items).toEqual([]);
        await updateTlInterview(
          recruiter(),
          application.id,
          { expectedVersion: 2, meetUrl: OTHER_MEET },
          randomUUID(),
        );
        expect(await leadKinds()).toEqual(['REVIEW_TIME']);
        const proposal = {
          slots: [{ startsAt: '2026-11-25T09:00:00.000Z' }],
          comment: 'Не встигаю',
        };
        await requestReschedule(
          lead(),
          application.id,
          { expectedVersion: 3, ...proposal },
          randomUUID(),
        );
        expect(await leadKinds()).toEqual([]);
        expect(pairs(await read(args, owner(args)))).toEqual(
          expected(['ANSWER_RESCHEDULE', application]),
        );
        await counterReschedule(
          recruiter(),
          application.id,
          {
            expectedVersion: 4,
            ...proposal,
            slots: [{ startsAt: countered }],
          },
          randomUUID(),
        );
        expect(await leadKinds()).toEqual(['CONFIRM_TIME']);
        await acceptRescheduleCounter(
          lead(),
          application.id,
          { expectedVersion: 5, slotIndex: 0 },
          randomUUID(),
        );
        expect(await leadKinds()).toEqual([]);
      });
    },
  );
});

describe('a recorded result [UI-01-2, PIPE-08, D202-7]', () => {
  const contextOf = (
    args: Args,
    userId: string,
    role: RoleCode,
    verticalId: string,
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

  async function started(args: Args, w: World) {
    const application = await tlStage(w);
    await pendingInterview(args, w, 'PENDING_RECRUITER', {
      earlier: 1,
      scheduledAt: STARTED,
      application,
    });
    return application;
  }

  it.each(['PASS', 'REJECT'] as const)(
    'on behalf, %s removes the open tasks and tells the Team Lead until the end of Kyiv day 3',
    async (result) => {
      await fixture.run(async (args) => {
        const w = await tasksWorld(args);
        const application = await started(args, w);
        await recountStageCounts(args.ctx.db);
        await at(args, NOW);
        expect(pairs(await read(args, w.teamLead))).toEqual(
          expected(['ENTER_RESULT', application]),
        );
        const recruiter = contextOf(
          args,
          args.user.id,
          'RECRUITER',
          w.verticalId,
        );
        const feedback = 'Відгук за результатом співбесіди';
        if (result === 'PASS')
          await passTlInterview(
            recruiter,
            application.id,
            { expectedVersion: 1, feedback },
            randomUUID(),
          );
        else
          await rejectTlInterview(
            recruiter,
            application.id,
            {
              expectedVersion: 1,
              feedback,
              reasonCode: 'TL_INTERVIEW_FAILED',
            },
            randomUUID(),
          );
        const lead = await tasksRoute(args, w.teamLead.identity)();
        expect(lead.body!.items).toEqual([
          expect.objectContaining({
            kind: 'RESULT_RECORDED',
            applicationId: application.id,
            outcome: result,
            actorName: 'Тестовий користувач',
          }),
        ]);
        expect(lead.text).not.toContain(feedback);
        for (const person of [owner(args), w.head, w.otherTeamLead, w.admin])
          expect((await read(args, person)).items).toEqual([]);
        await at(args, '2026-11-20T21:59:59.000Z');
        expect((await read(args, w.teamLead)).items).toHaveLength(1);
        await at(args, '2026-11-20T22:00:00.000Z');
        expect((await read(args, w.teamLead)).items).toEqual([]);
      });
    },
  );

  it('says nothing when the Team Lead records it, and nothing to a new Team Lead of an old result', async () => {
    await fixture.run(async (args) => {
      const w = await tasksWorld(args);
      const own = await started(args, w);
      const handed = await started(args, w);
      await recountStageCounts(args.ctx.db);
      await at(args, NOW);
      await passTlInterview(
        contextOf(args, w.teamLead.id, 'TEAM_LEAD', w.verticalId),
        own.id,
        { expectedVersion: 1, feedback: 'Відгук тімліда про кандидата' },
        randomUUID(),
      );
      await passTlInterview(
        contextOf(args, args.user.id, 'RECRUITER', w.verticalId),
        handed.id,
        { expectedVersion: 1, feedback: 'Відгук рекрутера про кандидата' },
        randomUUID(),
      );
      expect(pairs(await read(args, w.teamLead))).toEqual(
        expected(['RESULT_RECORDED', handed]),
      );
      await args.ctx.db
        .update(schema.application)
        .set({ teamLeadId: w.otherTeamLead.id, tlDecidedFor: w.teamLead.id })
        .where(eq(schema.application.id, handed.id));
      expect((await read(args, w.teamLead)).items).toEqual([]);
      expect((await read(args, w.otherTeamLead)).items).toEqual([]);
    });
  });
});
