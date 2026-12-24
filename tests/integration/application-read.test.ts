import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import { kyivDate } from '../../lib/kyiv-date';
import type {
  ApplicationDetail,
  CandidateHistoryPage,
} from '../../lib/schemas/candidate-card';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import {
  demoApplicationId,
  demoCandidateId,
  seedDemoCandidates,
} from '../../server/db/seed/candidates';
import {
  DEMO_USERS,
  DEMO_VERTICALS,
  demoId,
  seedDemo,
} from '../../server/db/seed/index';
import {
  demoVacancyId,
  seedDemoVacancies,
} from '../../server/db/seed/vacancies';
import { fixedClock } from '../../server/domain/clock';
import { NotFoundError } from '../../server/http/errors';
import { getApplication } from '../../server/services/application-read';
import {
  getCandidateCard,
  getCandidateHistory,
} from '../../server/services/candidate-card';
import { createTemporaryDatabase } from './temporary-database';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
const adminDb = () => drizzle(db.admin, { schema });
const G = DEMO_VERTICALS.gambling;
const BASE = new Date(FIXED_CLOCK_ISO);
const userId = (email: string) => demoId(`user:${email}`);
const ago = (ms: number) => new Date(BASE.getTime() + ms);

const ADMIN = 'admin@demo';
const HEAD = 'head.recruiter.gambling@demo';
const REC1 = 'recruiter1.gambling@demo';
const REC2 = 'recruiter2.gambling@demo';
const RECC = 'recruiter.crypto@demo';
const HEAD_HR = 'head.hr@demo';
const HR = 'hr@demo';
const VASYL = 'vasyl.tl@demo';
const TARAS = 'taras.tl@demo';
const TL_CRYPTO = 'tl.crypto@demo';
const FINANCE = 'finance@demo';

const NOTES = 'Нотатки скринінгу 7f3a';
const SUMMARY = 'Резюме для тімліда 9c1d';
const OLD_NOTES = 'Старі нотатки 55aa';
const COMMENT = 'Потрібен більший досвід із великими бюджетами.';

function context(email: string): RequestContext {
  const roles = DEMO_USERS.find((u) => u.email === email)!.roles;
  return {
    requestId: randomUUID(),
    ip: null,
    userAgent: null,
    mutationId: null,
    identity: {
      authUserId: randomUUID(),
      sessionId: randomUUID(),
      aal: 'aal2',
    },
    auth: buildAuthContext({
      userId: userId(email) as UserId,
      roles,
      aal: 'aal2',
      timezone: 'Europe/Kyiv',
    }),
    db: drizzle(db.runtime, { schema }),
    clock: fixedClock(BASE),
  };
}

const application = (email: string, id: string) =>
  getApplication(context(email), id);
const card = (email: string, id: string) =>
  getCandidateCard(context(email), id);
const history = (email: string, id: string) =>
  getCandidateHistory(context(email), id, { filter: 'all' });

async function refused(run: () => Promise<unknown>) {
  const error = await run().then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(NotFoundError);
}

async function vacancyRow(key: string) {
  const [row] = await adminDb()
    .select()
    .from(schema.vacancy)
    .where(eq(schema.vacancy.id, demoVacancyId(key)));
  return row!;
}

async function newCandidate(sourcer = REC1, owner = REC1) {
  const name = `Фікстура ${randomUUID()}`;
  const [row] = await adminDb()
    .insert(schema.candidate)
    .values({
      verticalId: G,
      fullName: name,
      searchName: name.toLowerCase(),
      sourcerId: userId(sourcer),
      ownerId: userId(owner),
      sourcerSince: BASE,
      lastActivityAt: BASE,
      sourceChannel: 'OTHER',
    })
    .returning({ id: schema.candidate.id });
  return row!.id;
}

async function newApplication(
  candidateId: string,
  over: Partial<typeof schema.application.$inferInsert> & {
    vacancyKey?: string;
    owner?: string;
    sourcer?: string;
  } = {},
) {
  const {
    vacancyKey = 'vasyl-facebook-senior',
    owner,
    sourcer,
    ...rest
  } = over;
  const vacancy = await vacancyRow(vacancyKey);
  const [row] = await adminDb()
    .insert(schema.application)
    .values({
      candidateId,
      vacancyId: vacancy.id,
      verticalId: vacancy.verticalId,
      positionId: vacancy.positionId,
      teamLeadId: vacancy.teamLeadId,
      stage: 'NEW',
      maxStageReached: 1,
      ownerId: userId(owner ?? REC1),
      sourcerId: userId(sourcer ?? owner ?? REC1),
      sourceType: 'DIRECT',
      stageEnteredAt: BASE,
      lastActivityAt: BASE,
      ...rest,
    })
    .returning({ id: schema.application.id });
  return row!.id;
}

async function newEvent(
  applicationId: string,
  candidateId: string,
  type: string,
  at: Date,
  payload: Record<string, unknown>,
  pii?: Record<string, unknown>,
) {
  const [row] = await adminDb()
    .insert(schema.entityEvent)
    .values({
      occurredAt: at,
      actorKind: 'USER',
      actorId: userId(REC1),
      type,
      verticalId: G,
      candidateId,
      applicationId,
      subjectType: 'application',
      subjectId: applicationId,
      payload: { v: 1, ...payload },
    })
    .returning({ id: schema.entityEvent.id });
  if (pii)
    await adminDb()
      .insert(schema.entityEventPii)
      .values({ eventId: row!.id, data: pii });
}

async function screeningFixture(applicationId: string, candidateId: string) {
  const interviewId = randomUUID();
  const kind = { kind: 'SCREENING', interviewId };
  await newEvent(
    applicationId,
    candidateId,
    'interview.completed',
    ago(-7200_000),
    kind,
    {
      screeningNotes: OLD_NOTES,
      tlSummary: OLD_NOTES,
    },
  );
  await newEvent(
    applicationId,
    candidateId,
    'interview.scheduled',
    ago(-3600_000),
    kind,
  );
  await newEvent(
    applicationId,
    candidateId,
    'interview.completed',
    ago(-1800_000),
    kind,
    {
      screeningNotes: NOTES,
      tlSummary: SUMMARY,
    },
  );
  await newEvent(
    applicationId,
    candidateId,
    'application.stage_changed',
    ago(-1700_000),
    {
      from: 'IN_WORK',
      to: 'SUBMITTED_TO_TL',
      via: 'SUBMIT_TO_TL',
    },
  );
}

const fixtures = {} as Record<
  | 'submitted'
  | 'sourcerOnly'
  | 'polygraph'
  | 'tlInterview'
  | 'accepted'
  | 'acceptedOnBehalf'
  | 'fresh'
  | 'inWork'
  | 'inWorkNoLink'
  | 'onHold'
  | 'sourcerNew'
  | 'movedBack'
  | 'onHoldSubmitted'
  | 'onHoldInWork'
  | 'cancelledInWork'
  | 'noLeadInWork'
  | 'rejectedFresh'
  | 'rejectedOld'
  | 'rejectedSystem'
  | 'rejectedRouted'
  | 'rejectedNoStage'
  | 'rejectedOccupied',
  { candidate: string; application: string }
>;

async function fixture(
  name: keyof typeof fixtures,
  over: Parameters<typeof newApplication>[1] = {},
  parties: { sourcer?: string; owner?: string } = {},
) {
  const candidateId = await newCandidate(parties.sourcer, parties.owner);
  const applicationId = await newApplication(candidateId, over);
  fixtures[name] = { candidate: candidateId, application: applicationId };
  return fixtures[name];
}

const REJECTED = {
  stage: 'REJECTED',
  maxStageReached: 3,
  closedFromStage: 'SUBMITTED_TO_TL',
  closedReasonCode: 'TL_DECLINED_PROFILE',
  closedBy: userId(VASYL),
  tlRejectedAt: ago(-1000),
  closedAt: ago(-1000),
  handoverDueAt: ago(4000),
  tlDecision: 'PENDING',
} as const satisfies Partial<typeof schema.application.$inferInsert>;

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);

  const submitted = await fixture('submitted', {
    stage: 'SUBMITTED_TO_TL',
    maxStageReached: 3,
    tlDecision: 'PENDING',
    submittedAt: ago(-1700_000),
  });
  await screeningFixture(submitted.application, submitted.candidate);
  await newEvent(
    submitted.application,
    submitted.candidate,
    'application.tl_accepted',
    ago(-900_000),
    { onBehalf: true },
  );
  await newEvent(
    submitted.application,
    submitted.candidate,
    'interview.reschedule_answered',
    ago(-800_000),
    { kind: 'SCREENING' },
  );

  const sourcerOnly = await fixture(
    'sourcerOnly',
    {
      stage: 'SUBMITTED_TO_TL',
      maxStageReached: 3,
      tlDecision: 'PENDING',
      owner: REC1,
      sourcer: REC2,
    },
    { sourcer: REC2, owner: REC1 },
  );
  await screeningFixture(sourcerOnly.application, sourcerOnly.candidate);

  const polygraph = await fixture('polygraph', {
    stage: 'POLYGRAPH',
    maxStageReached: 5,
    tlDecision: 'ACCEPTED',
    tlDecidedBy: userId(VASYL),
    tlDecidedAt: ago(-600_000),
  });
  await screeningFixture(polygraph.application, polygraph.candidate);

  await fixture('tlInterview', {
    stage: 'TL_INTERVIEW',
    maxStageReached: 4,
    tlDecision: 'ACCEPTED',
    tlDecidedBy: userId(VASYL),
  });
  await fixture('accepted', {
    stage: 'SUBMITTED_TO_TL',
    maxStageReached: 3,
    tlDecision: 'ACCEPTED',
    tlDecidedBy: userId(VASYL),
    tlDecidedAt: ago(-600_000),
  });
  await fixture('acceptedOnBehalf', {
    stage: 'SUBMITTED_TO_TL',
    maxStageReached: 3,
    tlDecision: 'ACCEPTED',
    tlDecidedBy: userId(HEAD),
    tlDecidedAt: ago(-600_000),
  });
  await fixture('fresh', {});
  const inWork = await fixture('inWork', {
    stage: 'IN_WORK',
    maxStageReached: 2,
  });
  await adminDb()
    .insert(schema.interview)
    .values({
      applicationId: inWork.application,
      kind: 'SCREENING',
      status: 'SCHEDULED',
      meetUrl: 'https://meet.google.com/abc-defg-hij',
      scheduledAt: ago(3600_000),
      interviewerId: userId(REC1),
      createdBy: userId(REC1),
    });
  const inWorkNoLink = await fixture('inWorkNoLink', {
    stage: 'IN_WORK',
    maxStageReached: 2,
  });
  await adminDb()
    .insert(schema.interview)
    .values({
      applicationId: inWorkNoLink.application,
      kind: 'SCREENING',
      status: 'SCHEDULED',
      meetUrl: null,
      scheduledAt: ago(3600_000),
      interviewerId: userId(REC1),
      createdBy: userId(REC1),
    });
  await fixture('onHold', { vacancyKey: 'vasyl-tiktok-on-hold' }, {});
  await fixture(
    'sourcerNew',
    { owner: REC1, sourcer: REC2 },
    { sourcer: REC2, owner: REC1 },
  );
  await fixture(
    'movedBack',
    {
      stage: 'IN_WORK',
      maxStageReached: 5,
      owner: REC1,
      sourcer: REC2,
    },
    { sourcer: REC2, owner: REC1 },
  );
  await fixture('onHoldSubmitted', {
    vacancyKey: 'vasyl-tiktok-on-hold',
    stage: 'SUBMITTED_TO_TL',
    maxStageReached: 3,
    tlDecision: 'PENDING',
  });
  await fixture('onHoldInWork', {
    vacancyKey: 'vasyl-tiktok-on-hold',
    stage: 'IN_WORK',
    maxStageReached: 2,
  });
  await fixture('cancelledInWork', {
    vacancyKey: 'taras-affiliate-cancelled',
    stage: 'IN_WORK',
    maxStageReached: 2,
  });
  await fixture('noLeadInWork', {
    vacancyKey: 'taras-facebook',
    stage: 'IN_WORK',
    maxStageReached: 2,
  });

  await fixture('rejectedFresh', REJECTED);
  await fixture('rejectedOld', {
    ...REJECTED,
    closedAt: ago(-3600_000),
    handoverDueAt: ago(-3595_000),
    handoverAt: ago(-3590_000),
  });
  await fixture('rejectedSystem', {
    ...REJECTED,
    closedReasonCode: 'VACANCY_DELETED',
  });
  await fixture('rejectedRouted', { ...REJECTED, routed: true });
  await fixture('rejectedNoStage', { ...REJECTED, closedFromStage: null });
  const occupied = await fixture('rejectedOccupied', REJECTED);
  await newApplication(occupied.candidate, { vacancyKey: 'taras-facebook' });
}, 180_000);
afterAll(() => db.drop());

const kinds = (detail: ApplicationDetail) =>
  detail.actions.map(({ action }) => action);

describe('GET /applications/{id}: read side of the pipeline [CAND-04, VIS-02, ADR-024 §7]', () => {
  const SCREENING = { notes: NOTES, summary: SUMMARY };

  it.each([
    [
      ADMIN,
      ['REJECT', 'WITHDRAW', 'TL_ACCEPT', 'TL_DECLINE', 'MOVE_BACK'],
      true,
    ],
    [
      HEAD,
      ['REJECT', 'WITHDRAW', 'TL_ACCEPT', 'TL_DECLINE', 'MOVE_BACK'],
      true,
    ],
    [REC1, ['REJECT', 'WITHDRAW', 'TL_ACCEPT', 'TL_DECLINE'], true],
    [VASYL, ['TL_ACCEPT', 'TL_DECLINE'], false],
  ])(
    '%s sees the actions the state machine allows at SUBMITTED_TO_TL, onBehalf=%s',
    async (email, expected, behalf) => {
      const detail = await application(email, fixtures.submitted!.application);
      expect(kinds(detail)).toEqual(expected);
      expect(
        detail.actions
          .filter(({ action }) => action.startsWith('TL_'))
          .every((entry) => entry.onBehalf === behalf),
      ).toBe(true);
      expect(detail).toMatchObject({
        stage: 'SUBMITTED_TO_TL',
        subState: 'TL_PENDING',
        onBehalf: false,
        screening: SCREENING,
        candidateId: fixtures.submitted!.candidate,
      });
    },
  );

  it('a sourcer who does not own the application reads it and its screening but may do nothing', async () => {
    const detail = await application(REC2, fixtures.sourcerOnly!.application);
    expect(detail.actions).toEqual([]);
    expect(detail.screening).toEqual(SCREENING);
  });

  it.each([
    [HEAD_HR, ['REJECT', 'MOVE_BACK']],
    [HR, ['REJECT']],
  ])(
    '%s reads screening only once the application reached POLYGRAPH and may do %j',
    async (email, actions) => {
      const detail = await application(email, fixtures.polygraph!.application);
      expect(detail.screening).toEqual(SCREENING);
      expect(detail.actions.map((entry) => entry.action)).toEqual(actions);
      await refused(() =>
        application(email, fixtures.tlInterview!.application),
      );
      await refused(() => application(email, fixtures.submitted!.application));
      await refused(() => card(email, fixtures.submitted!.candidate));
    },
  );

  it('the other Team Lead, the other vertical and Finance get the same 404', async () => {
    for (const email of [TARAS, RECC, TL_CRYPTO, FINANCE, REC2])
      await refused(() => application(email, fixtures.submitted!.application));
    await refused(() => application(ADMIN, randomUUID()));
    await refused(() => application(ADMIN, 'not-a-uuid'));
  });

  it('the application of a deleted candidate is a 404 like the card', async () => {
    const deleted = demoCandidateId('deleted');
    const [row] = await adminDb()
      .select({ id: schema.application.id })
      .from(schema.application)
      .where(eq(schema.application.candidateId, deleted))
      .limit(1);
    if (row) await refused(() => application(ADMIN, row.id));
    await refused(() => card(ADMIN, deleted));
  });

  it('the newest screening record wins and an application without one has null', async () => {
    expect(
      (await application(ADMIN, fixtures.submitted!.application)).screening,
    ).toEqual(SCREENING);
    expect(
      (await application(ADMIN, fixtures.fresh!.application)).screening,
    ).toBeNull();
    expect(
      (await application(ADMIN, fixtures.accepted!.application)).screening,
    ).toBeNull();
  });

  it('a purged note leaves screening null instead of failing', async () => {
    const candidate = await newCandidate();
    const target = {
      candidate,
      application: await newApplication(candidate, {
        stage: 'SUBMITTED_TO_TL',
        maxStageReached: 3,
        tlDecision: 'PENDING',
      }),
    };
    await newEvent(
      target.application,
      target.candidate,
      'interview.completed',
      ago(-100),
      { kind: 'SCREENING', interviewId: randomUUID() },
      { screeningNotes: 5 },
    );
    expect((await application(ADMIN, target.application)).screening).toBeNull();
    await newEvent(
      target.application,
      target.candidate,
      'interview.completed',
      ago(-50),
      { kind: 'SCREENING', interviewId: randomUUID() },
    );
    expect((await application(ADMIN, target.application)).screening).toBeNull();
  });

  it('sub-state and on-behalf come from the data', async () => {
    const accepted = await application(VASYL, fixtures.accepted!.application);
    expect(accepted).toMatchObject({
      subState: 'TL_ACCEPTED',
      onBehalf: false,
    });
    expect(accepted.decidedAt).toEqual(expect.any(String));
    expect(kinds(accepted)).toEqual([]);
    const behalf = await application(
      HEAD,
      fixtures.acceptedOnBehalf!.application,
    );
    expect(behalf).toMatchObject({ subState: 'TL_ACCEPTED', onBehalf: true });
    expect(await application(HEAD, fixtures.fresh!.application)).toMatchObject({
      subState: null,
      onBehalf: false,
      decidedAt: null,
    });
  });

  it('a pending decision is overdue from its reminder day on the Kyiv clock', async () => {
    const candidateId = await newCandidate();
    const id = await newApplication(candidateId, {
      stage: 'SUBMITTED_TO_TL',
      maxStageReached: 3,
      tlDecision: 'PENDING',
    });
    const today = kyivDate(BASE);
    const day = (offset: number) =>
      new Date(Date.parse(`${today}T00:00:00Z`) + offset * 86_400_000)
        .toISOString()
        .slice(0, 10);
    const remind = async (
      tlRemindOn: string,
      tlDecision: 'PENDING' | 'ACCEPTED' = 'PENDING',
    ) => {
      await adminDb()
        .update(schema.application)
        .set({
          tlRemindOn,
          tlEscalateOn: day(30),
          tlDecision,
          ...(tlDecision === 'ACCEPTED'
            ? { tlDecidedBy: userId(VASYL), tlDecidedAt: ago(-1000) }
            : {}),
        })
        .where(eq(schema.application.id, id));
      return (await application(VASYL, id)).overdue;
    };
    expect(await remind(day(1))).toBe(false);
    expect(await remind(today)).toBe(true);
    expect(await remind(day(-1))).toBe(true);
    expect(await remind(day(-1), 'ACCEPTED')).toBe(false);
  });

  it('forward actions follow the vacancy and the stored Meet link', async () => {
    expect(
      kinds(await application(REC1, fixtures.fresh!.application)),
    ).toContain('START_SCREENING');
    expect(
      kinds(await application(REC1, fixtures.inWork!.application)),
    ).toEqual(['REJECT', 'WITHDRAW', 'SUBMIT_TO_TL']);
    const noLink = await application(REC1, fixtures.inWorkNoLink!.application);
    expect(kinds(noLink)).toEqual(['REJECT', 'WITHDRAW', 'SUBMIT_TO_TL']);
    expect(noLink.meetLinkStored).toBe(false);
    const linked = await application(REC1, fixtures.inWork!.application);
    expect(linked.meetLinkStored).toBe(true);
    expect(JSON.stringify(linked)).not.toContain('meet.google.com');
    expect(
      (await application(ADMIN, fixtures.fresh!.application)).meetLinkStored,
    ).toBe(false);
    const hold = await application(REC1, fixtures.onHold!.application);
    expect(kinds(hold)).toEqual(['REJECT', 'WITHDRAW']);
  });

  it('the card names the screening time, the Team Lead and why a forward action is blocked [PIPE-02]', async () => {
    const linked = await application(REC1, fixtures.inWork!.application);
    expect(linked.screeningAt).toBe(ago(3600_000).toISOString());
    expect(linked.teamLeadName).toBe('Василь Мороз');
    expect(linked.blocked).toEqual([]);
    const pending = await application(REC1, fixtures.submitted!.application);
    expect(pending.teamLeadName).toBe('Василь Мороз');
    expect(pending.screeningAt).toBeUndefined();
    const accepted = await application(REC1, fixtures.accepted!.application);
    expect(accepted.teamLeadName).toEqual(expect.any(String));
    expect(
      (await application(REC1, fixtures.fresh!.application)).teamLeadName,
    ).toBeNull();
  });

  it.each([
    [
      REC1,
      'onHold',
      [{ action: 'START_SCREENING', reason: 'VACANCY_ON_HOLD' }],
    ],
    [
      ADMIN,
      'onHold',
      [{ action: 'START_SCREENING', reason: 'VACANCY_ON_HOLD' }],
    ],
    [
      HEAD,
      'onHoldInWork',
      [{ action: 'SUBMIT_TO_TL', reason: 'VACANCY_ON_HOLD' }],
    ],
    [
      VASYL,
      'onHoldSubmitted',
      [{ action: 'TL_ACCEPT', reason: 'VACANCY_ON_HOLD' }],
    ],
    [
      REC2,
      'sourcerNew',
      [{ action: 'START_SCREENING', reason: 'OTHER_OWNER' }],
    ],
    [REC2, 'sourcerOnly', []],
    [REC1, 'accepted', []],
  ] as const)(
    '%s sees the block reasons of %s',
    async (email, key, expected) => {
      const detail = await application(email, fixtures[key]!.application);
      expect(detail.blocked).toEqual(expected);
      expect(
        detail.actions.some(({ action }) =>
          expected.some((entry) => entry.action === action),
        ),
      ).toBe(false);
    },
  );

  it.each([VASYL, HR, HEAD_HR])(
    '%s reads an application back in work and sees no owner action at all',
    async (email) => {
      const detail = await application(email, fixtures.movedBack!.application);
      expect(detail.blocked).toEqual([]);
      expect(detail.actions).toEqual([]);
    },
  );

  it('another recruiter in scope sees whose application it is', async () => {
    const detail = await application(REC2, fixtures.movedBack!.application);
    expect(detail.blocked).toEqual([
      { action: 'SUBMIT_TO_TL', reason: 'OTHER_OWNER' },
    ]);
  });

  it('a closed vacancy and a vacancy without a Team Lead give their own reason', async () => {
    expect(
      (await application(REC1, fixtures.cancelledInWork!.application)).blocked,
    ).toEqual([{ action: 'SUBMIT_TO_TL', reason: 'VACANCY_CLOSED' }]);
    const admin = adminDb();
    const other = await vacancyRow('taras-facebook');
    await admin
      .update(schema.vacancy)
      .set({ teamLeadId: null })
      .where(eq(schema.vacancy.id, other.id));
    try {
      const detail = await application(
        REC1,
        fixtures.noLeadInWork!.application,
      );
      expect(detail.blocked).toEqual([
        { action: 'SUBMIT_TO_TL', reason: 'NO_TEAM_LEAD' },
      ]);
      expect(detail.teamLeadName).toBeNull();
    } finally {
      await admin
        .update(schema.vacancy)
        .set({ teamLeadId: other.teamLeadId })
        .where(eq(schema.vacancy.id, other.id));
    }
  });

  it('an application past IN_WORK has no screening time or Team Lead name, and nobody outside the scope reads it', async () => {
    const hr = await application(HR, fixtures.polygraph!.application);
    expect(hr.screeningAt).toBeUndefined();
    expect(hr.teamLeadName).toBeNull();
    expect(hr.blocked).toEqual([]);
    for (const email of [TARAS, FINANCE, REC2])
      await refused(() => application(email, fixtures.inWork!.application));
  });

  it('a Team Lead cannot open an application below SUBMITTED_TO_TL', async () => {
    for (const key of ['fresh', 'inWork', 'onHold'] as const)
      await refused(() => application(VASYL, fixtures[key]!.application));
  });

  it('undo is offered by the window: 5 s to the decider, 7 days to the Head Recruiter and Admin', async () => {
    const fresh = fixtures.rejectedFresh!.application;
    const old = fixtures.rejectedOld!.application;
    const undo = async (email: string, id: string) =>
      (await application(email, id)).actions.filter(
        ({ action }) => action === 'UNDO_REJECT',
      );
    expect(await undo(VASYL, fresh)).toEqual([
      {
        action: 'UNDO_REJECT',
        to: 'SUBMITTED_TO_TL',
        onBehalf: false,
        undoWindow: '5S',
      },
    ]);
    expect((await undo(HEAD, fresh))[0]!.undoWindow).toBe('7D');
    expect((await undo(ADMIN, fresh))[0]!.undoWindow).toBe('7D');
    expect(await undo(REC1, fresh)).toEqual([]);
    expect(await undo(VASYL, old)).toEqual([]);
    expect((await undo(HEAD, old))[0]!.undoWindow).toBe('7D');
  });

  it('undo is not offered for a system reason, a passed-on rejection, a legacy row or an occupied group', async () => {
    for (const key of [
      'rejectedSystem',
      'rejectedRouted',
      'rejectedNoStage',
      'rejectedOccupied',
    ] as const)
      expect(
        kinds(await application(HEAD, fixtures[key]!.application)),
        key,
      ).toEqual([]);
  });
});

describe('the card carries the same per-application data [CAND-04]', () => {
  it('equals GET /applications/{id} without candidateId for every role that reads it', async () => {
    for (const email of [ADMIN, HEAD, REC1, REC2, VASYL])
      for (const key of [
        'submitted',
        'sourcerOnly',
        'rejectedFresh',
      ] as const) {
        const { candidate, application: id } = fixtures[key]!;
        const listed = (
          await card(email, candidate).catch(() => null)
        )?.applications.find((entry) => entry.id === id);
        const single = await application(email, id).catch(() => null);
        if (!single) {
          expect(listed, `${email} ${key}`).toBeUndefined();
          continue;
        }
        const { candidateId, ...rest } = single;
        expect(candidateId).toBe(candidate);
        expect(listed, `${email} ${key}`).toEqual(rest);
      }
  });

  it('canReject, canWithdraw and actions agree at NEW, IN_WORK and SUBMITTED_TO_TL', async () => {
    let compared = 0;
    for (const email of [ADMIN, HEAD, REC1, REC2, VASYL])
      for (const key of [
        'fresh',
        'onHold',
        'inWork',
        'inWorkNoLink',
        'submitted',
        'sourcerOnly',
      ] as const) {
        const { candidate, application: id } = fixtures[key]!;
        const listed = (
          await card(email, candidate).catch(() => null)
        )?.applications.find((entry) => entry.id === id);
        if (!listed) continue;
        compared += 1;
        const names = listed.actions.map(({ action }) => action);
        expect(listed.canReject, `${email} ${key}`).toBe(
          names.includes('REJECT'),
        );
        expect(listed.canWithdraw, `${email} ${key}`).toBe(
          names.includes('WITHDRAW'),
        );
      }
    expect(compared).toBeGreaterThan(10);
  });

  it('one more application adds no statement to the card read', async () => {
    const counted = async (candidate: string) => {
      const statements: string[] = [];
      const base = context(ADMIN);
      const ctx = {
        ...base,
        db: drizzle(db.runtime, {
          schema,
          logger: { logQuery: (text: string) => statements.push(text) },
        }),
      };
      await getCandidateCard(ctx, candidate);
      return statements.length;
    };
    const single = await counted(fixtures.submitted!.candidate);
    const many = await counted(fixtures.rejectedOccupied!.candidate);
    expect(many).toBe(single);
    expect(single).toBeLessThanOrEqual(3);
  });
});

describe('history of the new pipeline events [HIST-01, HIST-02]', () => {
  it('hides a candidate_email event that has no application from every reader [VIS-01]', async () => {
    const candidateId = fixtures.submitted!.candidate;
    await adminDb()
      .insert(schema.entityEvent)
      .values({
        occurredAt: new Date(),
        actorKind: 'SYSTEM',
        type: 'candidate_email.failed',
        verticalId: DEMO_VERTICALS.gambling,
        candidateId,
        applicationId: null,
        subjectType: 'candidate',
        subjectId: candidateId,
        payload: { v: 1 },
      });
    for (const email of [ADMIN, HEAD, REC1])
      expect(
        (await history(email, candidateId)).items.map((item) => item.type),
        email,
      ).not.toContain('candidate_email.failed');
  });

  it('shows the allowlisted pipeline rows and never a note, a summary, a comment or an unlisted type', async () => {
    const page: CandidateHistoryPage = await history(
      ADMIN,
      fixtures.submitted!.candidate,
    );
    const types = page.items.map((item) => item.type);
    expect(types).toEqual(
      expect.arrayContaining([
        'interview.scheduled',
        'interview.completed',
        'application.tl_accepted',
        'application.stage_changed',
      ]),
    );
    expect(types).not.toContain('interview.reschedule_answered');
    const text = JSON.stringify(page);
    for (const secret of [
      NOTES,
      SUMMARY,
      OLD_NOTES,
      'screeningNotes',
      'tlSummary',
    ])
      expect(text).not.toContain(secret);
    const accepted = page.items.find(
      (item) => item.type === 'application.tl_accepted',
    );
    expect(accepted).toMatchObject({ data: { onBehalf: true } });
    const changed = page.items.find(
      (item) => item.type === 'application.stage_changed',
    );
    expect(changed).toMatchObject({ data: { via: 'SUBMIT_TO_TL' } });
  });

  it('every reader of the application sees the rows and none sees the notes', async () => {
    for (const email of [ADMIN, HEAD, REC1, VASYL]) {
      const text = JSON.stringify(
        await history(email, fixtures.submitted!.candidate),
      );
      expect(text, email).toContain('interview.completed');
      expect(text, email).not.toContain(NOTES);
    }
    const hr = JSON.stringify(await history(HR, fixtures.polygraph!.candidate));
    expect(hr).toContain('interview.completed');
    expect(hr).not.toContain(NOTES);
  });

  it('a Team Lead change reads with both names, and a broken payload keeps only the type', async () => {
    const candidateId = await newCandidate();
    const applicationId = await newApplication(candidateId);
    await newEvent(
      applicationId,
      candidateId,
      'application.team_lead_changed',
      ago(-500),
      { from: userId(VASYL), to: userId(TARAS), by: userId(HEAD) },
    );
    await newEvent(
      applicationId,
      candidateId,
      'application.team_lead_changed',
      ago(-400),
      { from: 'not-an-id', to: userId(TARAS), by: userId(HEAD) },
    );
    for (const email of [ADMIN, HEAD, REC1]) {
      const page = await history(email, candidateId);
      const [broken, changed] = page.items.filter(
        (item) => item.type === 'application.team_lead_changed',
      );
      expect(changed).toMatchObject({
        data: { from: 'Василь Мороз', to: 'Тарас Лисенко' },
      });
      expect(broken).not.toHaveProperty('data');
    }
    await refused(() => history(FINANCE, candidateId));
    await refused(() => history(RECC, candidateId));
  });

  it.each([VASYL, HR, HEAD_HR])(
    '%s reads a Team Lead change once the application is in their scope',
    async (email) => {
      const candidateId = await newCandidate();
      const applicationId = await newApplication(candidateId, {
        stage: 'POLYGRAPH',
        maxStageReached: 5,
        tlDecision: 'ACCEPTED',
        tlDecidedBy: userId(VASYL),
      });
      await newEvent(
        applicationId,
        candidateId,
        'application.team_lead_changed',
        ago(-500),
        { from: userId(TARAS), to: userId(VASYL), by: userId(HEAD) },
      );
      const page = await history(email, candidateId);
      expect(
        page.items.find(
          (item) => item.type === 'application.team_lead_changed',
        ),
      ).toMatchObject({
        data: { from: 'Тарас Лисенко', to: 'Василь Мороз' },
      });
    },
  );

  it('the stage filter carries the pipeline rows', async () => {
    const page = await getCandidateHistory(
      context(ADMIN),
      fixtures.submitted!.candidate,
      { filter: 'stages' },
    );
    expect(page.items.map((item) => item.type)).toEqual(
      expect.arrayContaining([
        'interview.completed',
        'application.tl_accepted',
      ]),
    );
  });

  it('an interview event without an application never reaches a card', async () => {
    const candidate = await newCandidate();
    await adminDb()
      .insert(schema.entityEvent)
      .values({
        occurredAt: BASE,
        actorKind: 'USER',
        actorId: userId(REC1),
        type: 'interview.completed',
        verticalId: G,
        candidateId: candidate,
        subjectType: 'candidate',
        subjectId: candidate,
        payload: { v: 1, kind: 'SCREENING' },
      });
    expect(
      (await history(ADMIN, candidate)).items.map((item) => item.type),
    ).not.toContain('interview.completed');
  });
});

describe('the previous Team Lead reason stays hidden from the next one [D188]', () => {
  const chain = demoCandidateId('routed-chain');
  const first = demoApplicationId('routed-chain', 0);
  const second = demoApplicationId('routed-chain', 1);

  it('Taras sees only his application and nothing of the decline', async () => {
    const taras = await card(TARAS, chain);
    expect(taras.applications.map((entry) => entry.id)).toEqual([second]);
    expect(taras.applications[0]).not.toHaveProperty('routedFromApplicationId');
    await refused(() => application(TARAS, first));
    const text = JSON.stringify([
      taras,
      await history(TARAS, chain),
      await application(TARAS, second),
    ]);
    for (const leak of [COMMENT, 'TL_DECLINED_PROFILE', first])
      expect(text).not.toContain(leak);
  });

  it('Vasyl sees the reason code of his own decline but never the comment', async () => {
    const text = JSON.stringify([
      await card(VASYL, chain),
      await history(VASYL, chain),
      await application(VASYL, first),
    ]);
    expect(text).toContain('TL_DECLINED_PROFILE');
    expect(text).not.toContain(COMMENT);
    const head = JSON.stringify([
      await card(HEAD, chain),
      await history(HEAD, chain),
      await application(HEAD, second),
    ]);
    expect(head).not.toContain(COMMENT);
    expect(head).toContain(first);
  });
});
