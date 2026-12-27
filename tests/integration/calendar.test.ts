import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  calendarQuerySchema,
  calendarSchema,
  interviewParamsSchema,
  polygraphParamsSchema,
  type Calendar,
} from '../../lib/schemas/calendar';
import { eventIdOf } from '../../components/calendar/calendar-model';
import * as schema from '../../server/db/schema';
import { appendEvent } from '../../server/events';
import { createRouteFactory } from '../../server/http/define-route';
import { createApiRegistry } from '../../server/http/openapi';
import {
  interviewCalendarFile,
  listCalendar,
  polygraphCalendarFile,
} from '../../server/services/calendar';
import {
  addApplication,
  addCandidate,
  addPosition,
  addUser,
  addVacancy,
  addVertical,
  type Args,
  type Identity,
  type StageValue,
} from '../support/application-world';
import { TEST_APP_URL } from '../support/auth-fakes';
import { createAuthFixture } from '../support/auth-fixture';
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

const MEET = 'https://meet.google.com/abc-defg-hij';
const EMAIL = 'private.contact@example.test';
const PHONE = '+380501234567';
const FEEDBACK = 'Секретний відгук після співбесіди';
const NOTES = 'Секретні нотатки скринінгу';
const SUMMARY = 'Чотири роки Facebook';
const START = '2026-11-18T09:00:00Z';
const WEEK = { from: '2026-11-16', to: '2026-11-22' };

type InterviewValues = typeof schema.interview.$inferInsert;

function routes(args: Args, identity: Identity | null) {
  const defineRoute = createRouteFactory({
    db: () => args.ctx.db,
    clock: args.ctx.clock,
    appUrl: () => TEST_APP_URL,
    registry: createApiRegistry(),
    verifyIdentity: async () => identity,
    onComplete: () => undefined,
  });
  const list = defineRoute(
    {
      method: 'GET',
      path: '/calendar',
      operationId: 'listCalendar',
      permission: 'application.read',
      summary: 'Calendar',
      tags: ['Calendar'],
      query: calendarQuerySchema,
      response: calendarSchema,
      errors: [404],
    },
    (ctx, { query }) => listCalendar(ctx, query),
  );
  const file = defineRoute(
    {
      method: 'GET',
      path: '/interviews/{interviewId}/ics',
      operationId: 'downloadInterviewCalendar',
      permission: 'application.read',
      summary: 'File',
      tags: ['Calendar'],
      params: interviewParamsSchema,
      response: z.string(),
      download: { mediaType: 'text/calendar', fileName: 'interview.ics' },
      errors: [404],
    },
    (ctx, { params }) => interviewCalendarFile(ctx, params.interviewId),
  );
  const sessionFileRoute = defineRoute(
    {
      method: 'GET',
      path: '/polygraphs/{polygraphId}/ics',
      operationId: 'downloadPolygraphCalendar',
      permission: 'application.read',
      summary: 'File',
      tags: ['Calendar'],
      params: polygraphParamsSchema,
      response: z.string(),
      download: { mediaType: 'text/calendar', fileName: 'polygraph.ics' },
      errors: [404],
    },
    (ctx, { params }) => polygraphCalendarFile(ctx, params.polygraphId),
  );
  return {
    async session(polygraphId: string) {
      const response = await sessionFileRoute(
        new Request(`${TEST_APP_URL}/api/v1/polygraphs/${polygraphId}/ics`),
        { params: Promise.resolve({ polygraphId }) },
      );
      return {
        status: response.status,
        headers: response.headers,
        text: await response.text(),
      };
    },
    async list(query: Record<string, string> = WEEK) {
      const response = await list(
        new Request(
          `${TEST_APP_URL}/api/v1/calendar?${new URLSearchParams(query)}`,
        ),
        { params: Promise.resolve({}) },
      );
      const text = await response.text();
      return {
        status: response.status,
        text,
        body: response.status === 200 ? (JSON.parse(text) as Calendar) : null,
      };
    },
    async file(interviewId: string) {
      const response = await file(
        new Request(`${TEST_APP_URL}/api/v1/interviews/${interviewId}/ics`),
        { params: Promise.resolve({ interviewId }) },
      );
      return {
        status: response.status,
        headers: response.headers,
        text: await response.text(),
      };
    },
  };
}

async function world(args: Args) {
  const verticalId = args.user.verticalId;
  const otherVertical = await addVertical(args);
  const head = await addUser(args, 'HEAD_RECRUITER', verticalId);
  const teamLead = await addUser(args, 'TEAM_LEAD', verticalId);
  const otherTeamLead = await addUser(args, 'TEAM_LEAD', verticalId);
  const colleague = await addUser(args, 'RECRUITER', verticalId);
  const admin = await addUser(args, 'ADMIN', null, { aal: 'aal2' });
  const hr = await addUser(args, 'HR', verticalId);
  const headHr = await addUser(args, 'HEAD_HR', verticalId);
  const finance = await addUser(args, 'FINANCE', null);
  const foreignHead = await addUser(args, 'HEAD_RECRUITER', otherVertical);
  const foreignLead = await addUser(args, 'TEAM_LEAD', otherVertical);
  const positionId = await addPosition(args, verticalId, head.id);
  const foreignPosition = await addPosition(
    args,
    otherVertical,
    foreignHead.id,
  );
  const vacancy = (
    teamLeadId: string,
    extra: Partial<typeof schema.vacancy.$inferInsert> = {},
    vertical = verticalId,
    position = positionId,
  ) =>
    addVacancy(args, {
      verticalId: vertical,
      positionId: position,
      createdBy: head.id,
      teamLeadId,
      workFormat: 'REMOTE',
      ...extra,
    });
  const ownVacancy = await vacancy(teamLead.id);
  const otherVacancy = await vacancy(otherTeamLead.id);
  const deletedVacancy = await vacancy(teamLead.id, {
    deletedAt: args.ctx.clock.now(),
    deletedBy: head.id,
    deleteReason: 'Дублікат',
  });
  const foreignVacancy = await vacancy(
    foreignLead.id,
    {},
    otherVertical,
    foreignPosition,
  );

  const place = async (
    stage: StageValue,
    rank: number,
    options: {
      ownerId?: string;
      sourcerId?: string;
      vacancyId?: string;
      teamLeadId?: string;
      foreign?: boolean;
      candidate?: Partial<typeof schema.candidate.$inferInsert>;
      application?: Partial<typeof schema.application.$inferInsert>;
    } = {},
  ) => {
    const ownerId = options.ownerId ?? args.user.id;
    const vertical = options.foreign ? otherVertical : verticalId;
    const candidateId = await addCandidate(args, {
      verticalId: vertical,
      sourcerId: ownerId,
      email: EMAIL,
      phone: PHONE,
      ...options.candidate,
    });
    return addApplication(args, {
      candidateId,
      vacancyId: options.vacancyId ?? ownVacancy,
      verticalId: vertical,
      positionId: options.foreign ? foreignPosition : positionId,
      ownerId,
      sourcerId: options.sourcerId ?? ownerId,
      teamLeadId: options.teamLeadId ?? teamLead.id,
      stage,
      maxStageReached: rank,
      ...options.application,
    });
  };

  const meet = async (
    applicationId: string,
    values: Partial<InterviewValues> = {},
  ) => {
    const [row] = await args.ctx.db
      .insert(schema.interview)
      .values({
        applicationId,
        kind: 'TL_INTERVIEW',
        scheduledAt: new Date(START),
        meetUrl: MEET,
        interviewerId: teamLead.id,
        createdBy: args.user.id,
        ...values,
      })
      .returning({ id: schema.interview.id });
    return row!.id;
  };

  const summary = (applicationId: string, candidateId: string) =>
    appendEvent(args.ctx.db, args.ctx, {
      type: 'interview.completed',
      subjectType: 'application',
      subjectId: applicationId,
      verticalId,
      candidateId,
      applicationId,
      payload: { kind: 'SCREENING', interviewId: randomUUID() },
      pii: { screeningNotes: NOTES, tlSummary: SUMMARY, feedback: FEEDBACK },
    });

  return {
    verticalId,
    otherVertical,
    head,
    teamLead,
    otherTeamLead,
    colleague,
    admin,
    hr,
    headHr,
    finance,
    foreignHead,
    foreignLead,
    ownVacancy,
    otherVacancy,
    deletedVacancy,
    foreignVacancy,
    place,
    meet,
    summary,
  };
}

async function populated(args: Args) {
  const w = await world(args);
  const screening = await w.meet((await w.place('IN_WORK', 2)).id, {
    kind: 'SCREENING',
    meetUrl: null,
    interviewerId: args.user.id,
  });
  const own = await w.meet((await w.place('TL_INTERVIEW', 4)).id);
  const polygraph = await w.meet((await w.place('POLYGRAPH', 5)).id, {
    status: 'COMPLETED',
    result: 'PASS',
    completedAt: new Date(START),
  });
  const sourced = await w.meet(
    (
      await w.place('TL_INTERVIEW', 4, {
        ownerId: w.colleague.id,
        sourcerId: args.user.id,
      })
    ).id,
    { createdBy: w.colleague.id },
  );
  const others = await w.meet(
    (
      await w.place('TL_INTERVIEW', 4, {
        ownerId: w.colleague.id,
        vacancyId: w.otherVacancy,
        teamLeadId: w.otherTeamLead.id,
      })
    ).id,
    { interviewerId: w.otherTeamLead.id, createdBy: w.colleague.id },
  );
  const foreign = await w.meet(
    (
      await w.place('TL_INTERVIEW', 4, {
        foreign: true,
        ownerId: w.colleague.id,
        vacancyId: w.foreignVacancy,
        teamLeadId: w.foreignLead.id,
      })
    ).id,
    { interviewerId: w.foreignLead.id, createdBy: w.colleague.id },
  );
  const cancelled = await w.meet((await w.place('TL_INTERVIEW', 4)).id, {
    status: 'CANCELLED',
    cancelledAt: new Date(START),
  });
  const removed = await w.place('TL_INTERVIEW', 4);
  const deletedCandidate = await w.meet(removed.id);
  await args.ctx.db
    .update(schema.candidate)
    .set({
      deletedAt: args.ctx.clock.now(),
      deletedBy: w.head.id,
      deleteReason: 'Запит',
    })
    .where(eq(schema.candidate.id, removed.candidateId));
  const deletedApplication = await w.meet(
    (
      await w.place('TL_INTERVIEW', 4, {
        application: {
          deletedAt: args.ctx.clock.now(),
          deletedBy: w.head.id,
          deleteReason: 'Дублікат',
        },
      })
    ).id,
  );
  const deletedVacancy = await w.meet(
    (await w.place('TL_INTERVIEW', 4, { vacancyId: w.deletedVacancy })).id,
  );
  return {
    ...w,
    ids: { screening, own, polygraph, sourced, others, foreign },
    hidden: {
      cancelled,
      deletedCandidate,
      deletedApplication,
      deletedVacancy,
    },
  };
}

const idsOf = (body: Calendar | null) => body?.items.map(eventIdOf).sort();

describe('GET /api/v1/calendar and .ics scope [UI-04, VIS-01, VIS-02, D200-17]', () => {
  it('returns to every role exactly its own interviews and serves the file for the same set', async () => {
    await fixture.run(async (args) => {
      const w = await populated(args);
      const { screening, own, polygraph, sourced, others, foreign } = w.ids;
      const everyVertical = [screening, own, polygraph, sourced, others];
      const cases: [string, Identity, string[]][] = [
        ['admin', w.admin.identity, [...everyVertical, foreign]],
        ['head recruiter', w.head.identity, everyVertical],
        [
          'recruiter: owner or sourcer',
          args.identity,
          [screening, own, polygraph, sourced],
        ],
        ['colleague', w.colleague.identity, [sourced, others]],
        ['team lead', w.teamLead.identity, [own, polygraph, sourced]],
        ['another team lead', w.otherTeamLead.identity, [others]],
        ['hr from polygraph', w.hr.identity, [polygraph]],
        ['head hr from polygraph', w.headHr.identity, [polygraph]],
        ['foreign head recruiter', w.foreignHead.identity, [foreign]],
        ['foreign team lead', w.foreignLead.identity, [foreign]],
      ];
      const every = [...everyVertical, foreign, ...Object.values(w.hidden)];
      for (const [name, identity, expected] of cases) {
        const route = routes(args, identity);
        const { status, body } = await route.list();
        expect(status, name).toBe(200);
        const seen = idsOf(body);
        expect(
          name === 'admin' ? seen?.filter((id) => every.includes(id)) : seen,
          name,
        ).toEqual([...expected].sort());
        for (const id of every)
          expect((await route.file(id)).status, `${name} ${id}`).toBe(
            expected.includes(id) ? 200 : 404,
          );
      }
    });
  });

  it('answers Finance 404 and an anonymous caller 401 on both routes', async () => {
    await fixture.run(async (args) => {
      const w = await populated(args);
      for (const [identity, status, code] of [
        [w.finance.identity, 404, 'NOT_FOUND'],
        [null, 401, 'UNAUTHENTICATED'],
      ] as const) {
        const route = routes(args, identity);
        for (const response of [
          await route.list(),
          await route.file(w.ids.own),
        ]) {
          expect(response.status).toBe(status);
          expect(JSON.parse(response.text)).toMatchObject({ code });
        }
      }
      const unknown = routes(args, args.identity);
      for (const id of [randomUUID(), 'not-a-uuid'])
        expect((await unknown.file(id)).status, id).toBe(404);
    });
  });

  it('never returns contacts, former-employee facts, decline reasons, feedback or screening notes', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const application = await w.place('REJECTED', 4, {
        candidate: {
          formerEmployee: true,
          formerEmployeeLeftOn: '2025-03-31',
          expectedSalaryMinor: 987_654_321n,
          expectedSalaryCurrency: 'USD',
          currentCompany: 'Колишній роботодавець',
        },
        application: {
          closedReasonCode: 'SALARY_MISMATCH',
          closedAt: new Date(START),
        },
      });
      await w.summary(application.id, application.candidateId);
      const id = await w.meet(application.id, {
        status: 'COMPLETED',
        result: 'REJECT',
        completedAt: new Date(START),
      });
      for (const identity of [w.teamLead.identity, w.head.identity]) {
        const route = routes(args, identity);
        const list = await route.list();
        const file = await route.file(id);
        expect(list.body?.items).toHaveLength(1);
        for (const text of [list.text, file.text])
          for (const secret of [
            EMAIL,
            PHONE,
            '2025-03-31',
            'formerEmployee',
            'SALARY_MISMATCH',
            '987654321',
            'Колишній роботодавець',
            FEEDBACK,
            NOTES,
          ])
            expect(text, secret).not.toContain(secret);
      }
    });
  });

  it('gives each row the field set of the ADR with vertical, participants and the recruiter summary', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const application = await w.place('POLYGRAPH', 5);
      await w.summary(application.id, application.candidateId);
      const id = await w.meet(application.id, {
        status: 'RESCHEDULE_PENDING',
        createdBy: w.head.id,
      });
      const expected = {
        interviewId: id,
        applicationId: application.id,
        candidateId: application.candidateId,
        candidateName: 'Катерина Бойко',
        kind: 'TL_INTERVIEW',
        status: 'RESCHEDULE_PENDING',
        reschedulePending: true,
        startsAt: '2026-11-18T09:00:00.000Z',
        durationMinutes: 45,
        meetUrl: MEET,
        vacancy: {
          id: w.ownVacancy,
          title: 'Медіабаєр — Facebook',
          workFormat: 'REMOTE',
        },
        vertical: {
          id: w.verticalId,
          name: `Вертикаль ${w.verticalId}`,
        },
        participants: [
          {
            userId: args.user.id,
            name: 'Тестовий користувач',
            role: 'RECRUITER',
            organiser: false,
          },
          {
            userId: w.teamLead.id,
            name: 'Користувач TEAM_LEAD',
            role: 'TEAM_LEAD',
            organiser: false,
          },
          {
            userId: w.head.id,
            name: 'Користувач HEAD_RECRUITER',
            role: null,
            organiser: true,
          },
        ],
        recruiterSummary: SUMMARY,
      };
      const all = await routes(args, w.admin.identity).list();
      expect(all.body?.items.filter((item) => eventIdOf(item) === id)).toEqual([
        expected,
      ]);
      for (const person of [w.head, w.teamLead, w.hr, w.headHr]) {
        const { body } = await routes(args, person.identity).list();
        expect(body).toEqual({ items: [expected], truncated: false });
      }
      expect((await routes(args, args.identity).list()).body?.items).toEqual([
        expected,
      ]);
    });
  });

  it('marks one person who is owner, interviewer source and creator once', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const application = await w.place('IN_WORK', 2);
      await w.summary(application.id, application.candidateId);
      await w.meet(application.id, {
        kind: 'SCREENING',
        interviewerId: args.user.id,
      });
      const { body } = await routes(args, args.identity).list();
      expect(body?.items[0]).toMatchObject({
        participants: [
          {
            userId: args.user.id,
            role: 'RECRUITER',
            organiser: true,
          },
        ],
        recruiterSummary: null,
      });
      expect(body?.items[0]?.participants).toHaveLength(1);
    });
  });
});

describe('GET /api/v1/calendar range [UI-04, D200-17]', () => {
  it.each([
    [
      'spring forward',
      '2027-03-28',
      [
        '2027-03-27T21:59:59Z',
        '2027-03-27T22:00:00Z',
        '2027-03-28T20:59:59Z',
        '2027-03-28T21:00:00Z',
      ],
    ],
    [
      'autumn back',
      '2026-10-25',
      [
        '2026-10-24T20:59:59Z',
        '2026-10-24T21:00:00Z',
        '2026-10-25T21:59:59Z',
        '2026-10-25T22:00:00Z',
      ],
    ],
  ])('cuts a Kyiv day at its own midnights on %s', async (_, day, instants) => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const ids: string[] = [];
      for (const instant of instants)
        ids.push(
          await w.meet((await w.place('TL_INTERVIEW', 4)).id, {
            scheduledAt: new Date(instant),
          }),
        );
      const { body } = await routes(args, w.head.identity).list({
        from: day,
        to: day,
      });
      expect(body?.items.map(eventIdOf)).toEqual([ids[1], ids[2]]);
    });
  });

  it('accepts 42 days and refuses a longer, reversed, malformed or widened query', async () => {
    await fixture.run(async (args) => {
      const route = routes(args, args.identity);
      expect(
        (await route.list({ from: '2026-11-01', to: '2026-12-12' })).status,
      ).toBe(200);
      for (const query of [
        { from: '2026-11-01', to: '2026-12-13' },
        { from: '2026-11-02', to: '2026-11-01' },
        { from: '0000-01-01', to: '0000-01-02' },
        { from: '2026-13-01', to: '2026-13-02' },
        { from: '2026-11-01' },
        { ...WEEK, verticalId: randomUUID() },
      ]) {
        const response = await route.list(query as Record<string, string>);
        expect(response.status, JSON.stringify(query)).toBe(400);
        expect(JSON.parse(response.text)).toMatchObject({
          code: 'VALIDATION_FAILED',
        });
      }
    });
  });

  it('returns the first 500 by start and says that more exist', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const application = await w.place('TL_INTERVIEW', 4);
      const rows = Array.from({ length: 501 }, (_, i) => ({
        applicationId: application.id,
        kind: 'SCREENING' as const,
        status: 'COMPLETED' as const,
        meetUrl: MEET,
        completedAt: new Date(START),
        scheduledAt: new Date(Date.parse(START) + (500 - i) * 60_000),
      }));
      await args.ctx.db.insert(schema.interview).values(rows);
      const route = routes(args, w.head.identity);
      const { body } = await route.list();
      expect(body?.truncated).toBe(true);
      expect(body?.items).toHaveLength(500);
      expect(body?.items[0]?.startsAt).toBe('2026-11-18T09:00:00.000Z');
      expect(body?.items.at(-1)?.startsAt).toBe('2026-11-18T17:19:00.000Z');
    });
  });
});

describe('GET /api/v1/interviews/{interviewId}/ics [UI-04, D200-16]', () => {
  it('serves an attachment with candidate, vacancy and link and nothing else about the candidate', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const id = await w.meet((await w.place('TL_INTERVIEW', 4)).id, {
        scheduleRevision: 3,
        durationMinutes: 60,
      });
      const file = await routes(args, w.teamLead.identity).file(
        id.toUpperCase(),
      );
      expect(file.status).toBe(200);
      expect(Object.fromEntries(file.headers)).toMatchObject({
        'content-type': 'text/calendar; charset=utf-8',
        'content-disposition': 'attachment; filename="interview.ics"',
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
      });
      const unfolded = file.text.replaceAll('\r\n ', '');
      expect(unfolded.split('\r\n')).toEqual(
        expect.arrayContaining([
          `UID:${id}`,
          'SEQUENCE:3',
          'DTSTAMP:20261116T080000Z',
          'DTSTART:20261118T090000Z',
          'DTEND:20261118T100000Z',
          'SUMMARY:Співбесіда: Катерина Бойко\\, Медіабаєр — Facebook',
          `URL:${MEET}`,
        ]),
      );
      expect(unfolded).not.toContain('ATTENDEE');
      expect(unfolded).not.toContain(EMAIL);
      expect(unfolded).not.toContain(PHONE);
    });
  });

  it('serves a screening without a Meet link without a location', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const id = await w.meet((await w.place('IN_WORK', 2)).id, {
        kind: 'SCREENING',
        meetUrl: null,
        interviewerId: args.user.id,
      });
      const file = await routes(args, args.identity).file(id);
      expect(file.status).toBe(200);
      expect(file.text).not.toMatch(/^(LOCATION|URL):/m);
      expect(file.text).toContain('BEGIN:VEVENT');
    });
  });
});

type PolygraphValues = typeof schema.polygraph.$inferInsert;

const SESSION = '2026-11-19T09:00:00Z';
const PLACE = { city: 'Київ', address: 'вул. Хрещатик, 1' };
const RESULT_COMMENT = 'Секретний коментар поліграфолога';
const DIRECTIONS = 'Вхід з двору';

async function sessions(args: Args) {
  const w = await world(args);
  const foreignHr = await addUser(args, 'HR', w.otherVertical);
  const foreignHeadHr = await addUser(args, 'HEAD_HR', w.otherVertical);
  const session = async (
    applicationId: string,
    values: Partial<PolygraphValues> = {},
  ) => {
    const [row] = await args.ctx.db
      .insert(schema.polygraph)
      .values({
        applicationId,
        attemptNo: 1,
        status: 'SCHEDULED',
        hrUserId: w.hr.id,
        scheduledAt: new Date(SESSION),
        directions: DIRECTIONS,
        ...PLACE,
        ...values,
      })
      .returning({ id: schema.polygraph.id });
    return row!.id;
  };
  const atPolygraph = () => w.place('POLYGRAPH', 5);
  return { ...w, foreignHr, foreignHeadHr, session, atPolygraph };
}

const sessionsOf = (body: Calendar | null) =>
  body?.items.filter((item) => item.kind === 'POLYGRAPH') ?? [];

describe('polygraph sessions in the calendar [UI-04, D249, D253, VIS-01]', () => {
  it('gives each role only the sessions of the applications it reads, on the list and the file', async () => {
    await fixture.run(async (args) => {
      const w = await sessions(args);
      const own = await w.session((await w.atPolygraph()).id);
      const foreign = await w.session(
        (
          await w.place('POLYGRAPH', 5, {
            foreign: true,
            ownerId: w.colleague.id,
            vacancyId: w.foreignVacancy,
            teamLeadId: w.foreignLead.id,
          })
        ).id,
        { hrUserId: w.foreignHr.id },
      );
      const cases: [string, Identity, string[]][] = [
        ['admin', w.admin.identity, [own, foreign]],
        ['head recruiter', w.head.identity, [own]],
        ['owner recruiter', args.identity, [own]],
        ['recruiter without the candidate', w.colleague.identity, []],
        ['team lead', w.teamLead.identity, [own]],
        ['another team lead', w.otherTeamLead.identity, []],
        ['head hr', w.headHr.identity, [own]],
        ['hr', w.hr.identity, [own]],
        ['head hr of another vertical', w.foreignHeadHr.identity, [foreign]],
        ['hr of another vertical', w.foreignHr.identity, [foreign]],
        ['foreign head recruiter', w.foreignHead.identity, [foreign]],
        ['foreign team lead', w.foreignLead.identity, [foreign]],
      ];
      for (const [name, identity, expected] of cases) {
        const route = routes(args, identity);
        const { status, body } = await route.list();
        expect(status, name).toBe(200);
        expect(sessionsOf(body).map(eventIdOf).sort(), name).toEqual(
          [...expected].sort(),
        );
        for (const id of [own, foreign]) {
          const file = await route.session(id);
          expect(file.status, `${name} ${id}`).toBe(
            expected.includes(id) ? 200 : 404,
          );
        }
      }
      for (const [identity, status] of [
        [w.finance.identity, 404],
        [null, 401],
      ] as const) {
        const route = routes(args, identity);
        expect((await route.list()).status).toBe(status);
        expect((await route.session(own)).status).toBe(status);
      }
    });
  });

  it('unites the scopes of two roles in different verticals', async () => {
    await fixture.run(async (args) => {
      const w = await sessions(args);
      const person = await addUser(args, 'HR', w.verticalId);
      await args.ctx.db.insert(schema.userRole).values({
        userId: person.id,
        role: 'RECRUITER',
        verticalId: w.otherVertical,
      });
      const asHr = await w.session((await w.atPolygraph()).id);
      const foreignPlace = (ownerId: string) =>
        w.place('POLYGRAPH', 5, {
          foreign: true,
          ownerId,
          vacancyId: w.foreignVacancy,
          teamLeadId: w.foreignLead.id,
        });
      const asRecruiter = await w.session((await foreignPlace(person.id)).id, {
        hrUserId: w.foreignHr.id,
      });
      const hidden = await w.session((await foreignPlace(w.colleague.id)).id, {
        hrUserId: w.foreignHr.id,
      });
      const early = await w.session(
        (await w.place('TL_INTERVIEW', 4, { ownerId: w.colleague.id })).id,
      );
      const route = routes(args, person.identity);
      const { body } = await route.list();
      expect(sessionsOf(body).map(eventIdOf).sort()).toEqual(
        [asHr, asRecruiter].sort(),
      );
      for (const id of [hidden, early])
        expect((await route.session(id)).status).toBe(404);
    });
  });

  it('shows a neutral state for every finished attempt and hides the rest', async () => {
    await fixture.run(async (args) => {
      const w = await sessions(args);
      const expected = new Map<string, string>();
      for (const [status, state] of [
        ['SCHEDULED', 'SCHEDULED'],
        ['NO_SHOW', 'NO_SHOW_CANDIDATE'],
        ['PENDING_REVIEW', 'COMPLETED'],
        ['RESULT_RETURNED', 'COMPLETED'],
        ['PASSED', 'COMPLETED'],
        ['FAILED', 'COMPLETED'],
        ['NOT_CONFIRMED', 'COMPLETED'],
      ] as const)
        expected.set(
          await w.session((await w.atPolygraph()).id, {
            status,
            reviewComment: RESULT_COMMENT,
            noShowComment: RESULT_COMMENT,
          }),
          state,
        );
      const hidden = [
        await w.session((await w.atPolygraph()).id, {
          status: 'CANCELLED',
          cancelledAt: new Date(SESSION),
        }),
        await w.session((await w.atPolygraph()).id, {
          status: 'ASSIGNED',
          scheduledAt: null,
        }),
        await w.session((await w.atPolygraph()).id, {
          status: 'UNASSIGNED',
          hrUserId: null,
          scheduledAt: null,
        }),
      ];
      const removed = await w.atPolygraph();
      hidden.push(await w.session(removed.id));
      await args.ctx.db
        .update(schema.candidate)
        .set({
          deletedAt: args.ctx.clock.now(),
          deletedBy: w.head.id,
          deleteReason: 'Запит',
        })
        .where(eq(schema.candidate.id, removed.candidateId));
      for (const identity of [
        args.identity,
        w.head.identity,
        w.teamLead.identity,
        w.hr.identity,
        w.headHr.identity,
        w.admin.identity,
      ]) {
        const route = routes(args, identity);
        const { body, text } = await route.list();
        const seen = new Map(
          sessionsOf(body).map((item) => [eventIdOf(item), item.status]),
        );
        for (const [id, state] of expected) expect(seen.get(id)).toBe(state);
        for (const id of hidden) {
          expect(seen.has(id)).toBe(false);
          expect((await route.session(id)).status).toBe(404);
        }
        const files = await Promise.all(
          [...expected.keys()].map((id) => route.session(id)),
        );
        for (const content of [text, ...files.map((file) => file.text)])
          for (const secret of [
            RESULT_COMMENT,
            DIRECTIONS,
            EMAIL,
            PHONE,
            'PASS',
            'FAIL',
            'CONFIRMED',
            'RETURNED',
            'REVIEW',
          ])
            expect(content, secret).not.toContain(secret);
      }
    });
  });

  it('lists the active Head HR of the vertical as participants, each person once [D260]', async () => {
    await fixture.run(async (args) => {
      const w = await sessions(args);
      const second = await addUser(args, 'HEAD_HR', w.verticalId);
      await addUser(args, 'HEAD_HR', w.verticalId, { active: false });
      await addUser(args, 'HEAD_HR', w.verticalId, { activated: false });
      await args.ctx.db.insert(schema.userRole).values({
        userId: w.hr.id,
        role: 'HEAD_HR',
        verticalId: w.verticalId,
      });
      const id = await w.session((await w.atPolygraph()).id);
      const meeting = await w.meet((await w.atPolygraph()).id);
      const { body } = await routes(args, w.admin.identity).list();
      const people = (eventId: string) =>
        body?.items
          .find((item) => eventIdOf(item) === eventId)
          ?.participants.map(({ userId, role }) => [userId, role]);
      const [first, ...heads] = people(id)!;
      expect(first).toEqual([w.hr.id, 'HR']);
      expect(heads.sort()).toEqual(
        [
          [w.headHr.id, 'HEAD_HR'],
          [second.id, 'HEAD_HR'],
        ].sort(),
      );
      expect(people(meeting)?.map(([, role]) => role)).toEqual([
        'RECRUITER',
        'TEAM_LEAD',
      ]);
    });
  });

  it('gives the session its field set and moves it with a new date', async () => {
    await fixture.run(async (args) => {
      const w = await sessions(args);
      const application = await w.atPolygraph();
      const id = await w.session(application.id);
      const route = routes(args, args.identity);
      const expected = {
        polygraphId: id,
        applicationId: application.id,
        candidateId: application.candidateId,
        candidateName: 'Катерина Бойко',
        kind: 'POLYGRAPH',
        status: 'SCHEDULED',
        reschedulePending: false,
        startsAt: '2026-11-19T09:00:00.000Z',
        durationMinutes: 60,
        meetUrl: null,
        recruiterSummary: null,
        place: 'Київ, вул. Хрещатик, 1',
        vacancy: {
          id: w.ownVacancy,
          title: 'Медіабаєр — Facebook',
          workFormat: 'REMOTE',
        },
        vertical: { id: w.verticalId, name: `Вертикаль ${w.verticalId}` },
        participants: [
          {
            userId: w.hr.id,
            name: 'Користувач HR',
            role: 'HR',
            organiser: false,
          },
          {
            userId: w.headHr.id,
            name: 'Користувач HEAD_HR',
            role: 'HEAD_HR',
            organiser: false,
          },
        ],
      };
      expect((await route.list()).body?.items).toEqual([expected]);
      await args.ctx.db
        .update(schema.polygraph)
        .set({
          scheduledAt: new Date('2026-11-25T09:00:00Z'),
          rescheduledAt: new Date('2026-11-18T08:00:00Z'),
        })
        .where(eq(schema.polygraph.id, id));
      expect((await route.list()).body?.items).toEqual([]);
      const next = await route.list({ from: '2026-11-23', to: '2026-11-29' });
      expect(next.body?.items.map(eventIdOf)).toEqual([id]);
      const file = await route.session(id.toUpperCase());
      expect(file.status).toBe(200);
      expect(file.headers.get('content-type')).toBe(
        'text/calendar; charset=utf-8',
      );
      expect(file.headers.get('cache-control')).toBe('private, no-store');
      expect(file.headers.get('content-disposition')).toBe(
        'attachment; filename="polygraph.ics"',
      );
      const lines = file.text.replaceAll('\r\n ', '').split('\r\n');
      expect(lines).toEqual(
        expect.arrayContaining([
          `UID:${id}`,
          `SEQUENCE:${Date.parse('2026-11-18T08:00:00Z') / 1000}`,
          'DTSTART:20261125T090000Z',
          'DTEND:20261125T100000Z',
          'SUMMARY:Поліграф: Катерина Бойко\\, Медіабаєр — Facebook',
          'LOCATION:Київ\\, вул. Хрещатик\\, 1',
        ]),
      );
      expect(file.text).not.toContain('URL:');
      expect(file.text).not.toContain('ATTENDEE');
    });
  });

  it('orders interviews and sessions together and cuts Kyiv days at a clock change', async () => {
    await fixture.run(async (args) => {
      const w = await sessions(args);
      const application = await w.atPolygraph();
      const inside: string[] = [];
      for (const instant of [
        '2027-03-27T21:59:59Z',
        '2027-03-27T22:00:00Z',
        '2027-03-28T20:59:59Z',
        '2027-03-28T21:00:00Z',
      ])
        inside.push(
          await w.session((await w.atPolygraph()).id, {
            scheduledAt: new Date(instant),
          }),
        );
      const meeting = await w.meet(application.id, {
        scheduledAt: new Date('2027-03-28T09:00:00Z'),
      });
      const { body } = await routes(args, w.head.identity).list({
        from: '2027-03-28',
        to: '2027-03-28',
      });
      expect(body?.items.map(eventIdOf)).toEqual([
        inside[1],
        meeting,
        inside[2],
      ]);
    });
  });
});
