import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  APPLICATION_ACTIONS,
  BOARD_ACTIONS,
} from '../../lib/application-actions';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import { createDatabase } from '../../server/db';
import * as schema from '../../server/db/schema';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import {
  DEMO_USERS,
  DEMO_VERTICALS,
  demoId,
  seedDemo,
} from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import {
  rejectApplication,
  withdrawApplication,
} from '../../server/services/application-close';
import {
  changeScreening,
  markInterviewNoShow,
  updateTlInterview,
} from '../../server/services/application-interview-change';
import { scheduleTlInterview } from '../../server/services/application-interview-schedule';
import { moveApplicationBack } from '../../server/services/application-move-back';
import {
  startScreening,
  submitToTeamLead,
} from '../../server/services/application-transition-screening';
import { undoApplicationClose } from '../../server/services/application-undo';
import { deleteCandidate } from '../../server/services/candidate-delete';
import { mergeCandidates } from '../../server/services/candidate-merge';
import { dispatchDueDeliveries } from '../../server/services/notification/dispatch';
import {
  deleteVacancy,
  previewVacancyDelete,
} from '../../server/services/vacancy-delete';
import { createTemporaryDatabase } from './temporary-database';

const OWNER = 'recruiter1.gambling@demo';
const HEAD = 'head.recruiter.gambling@demo';
const LEAD = 'vasyl.tl@demo';
const MEET = 'https://meet.google.com/abc-defg-hij';
const OTHER_MEET = 'https://meet.google.com/xyz-abcd-efg';
const HOUR = 3_600_000;
const ACTIONS = [
  'CHANGE_SCREENING',
  'INTERVIEW_UPDATE',
  'MARK_NO_SHOW',
  'SCHEDULE_TL_INTERVIEW',
];
const lists = [APPLICATION_ACTIONS, BOARD_ACTIONS] as unknown as string[][];

const idOf = (email: string) => demoId(`user:${email}`);
let temporary: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let database: ReturnType<typeof createDatabase>;
let positionId: string;
let vacancyId: string;
let now = new Date('2027-01-11T09:00:00Z');
let due: string[] = [];
const headIdentity = {
  authUserId: randomUUID(),
  sessionId: randomUUID(),
  aal: 'aal2' as const,
};
const clock = { now: () => now };

beforeAll(async () => {
  for (const list of lists) list.push(...ACTIONS);
  temporary = await createTemporaryDatabase();
  await seedDemo(temporary.source);
  await seedDemoVacancies(temporary.source);
  await seedDemoCandidates(temporary.source);
  database = createDatabase(temporary.source.DATABASE_URL);
  await temporary.admin`update app.app_user set activated_at = created_at
    where activated_at is null and is_active`;
  const [row] = await temporary.admin`
    select position_id from app.vacancy where vertical_id = ${DEMO_VERTICALS.gambling}
      and status = 'OPEN' and position_id is not null order by id limit 1`;
  positionId = row!.position_id as string;
  await temporary.admin`create schema auth`;
  await temporary.admin`create table auth.sessions
    (id uuid primary key, user_id uuid, not_after timestamptz, created_at timestamptz)`;
  await temporary.admin`create view app.auth_session_status as
    select id, user_id, not_after, created_at from auth.sessions`;
  await temporary.admin`grant select on app.auth_session_status to app_rw`;
  await temporary.admin`insert into auth.sessions (id, user_id, not_after, created_at)
    values (${headIdentity.sessionId}, ${headIdentity.authUserId}, null, ${now})`;
  await temporary.admin`update app.app_user
    set auth_user_id = ${headIdentity.authUserId} where id = ${idOf(HEAD)}`;
  await temporary.admin`insert into app.user_session
    (user_id, session_id, method, started_at, last_seen_at, mfa_verified_at)
    values (${idOf(HEAD)}, ${headIdentity.sessionId}, 'MAGIC_LINK', ${now}, ${now}, ${now})`;
}, 180_000);
afterAll(async () => {
  for (const list of lists)
    for (const action of ACTIONS) list.splice(list.indexOf(action), 1);
  await database.close();
  await temporary.drop();
});

beforeEach(async () => {
  now = new Date(now.getTime() + 60_000);
  due = [];
  vi.stubEnv('COMPANY_NAME', 'Фікстура');
  vi.stubEnv('CANDIDATE_EMAIL_FROM', 'jobs@fixture.test');
  await temporary.admin`update app.user_session
    set started_at = ${now}, last_seen_at = ${now}, mfa_verified_at = ${now}`;
  await temporary.admin`update auth.sessions set created_at = ${now}`;
  await temporary.admin`delete from app.rate_limit_bucket`;
  await temporary.admin`update app.notification_delivery
    set status = 'CANCELLED', next_attempt_at = null
    where status in ('PENDING', 'RETRY')`;
  vacancyId = randomUUID();
  await database.db.insert(schema.vacancy).values({
    id: vacancyId,
    title: 'Медіабаєр — Facebook',
    verticalId: DEMO_VERTICALS.gambling,
    positionId,
    createdBy: idOf(HEAD),
    teamLeadId: idOf(LEAD),
    recruiterInitiated: true,
    status: 'OPEN',
    openedAt: now,
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
});

function as(email: string): RequestContext {
  return {
    auth: buildAuthContext({
      userId: idOf(email) as UserId,
      roles: DEMO_USERS.find((user) => user.email === email)!.roles,
      aal: 'aal2',
      timezone: 'Europe/Kyiv',
    }),
    identity: email === HEAD ? headIdentity : {},
    db: database.db,
    clock,
    requestId: randomUUID(),
    ip: null,
    userAgent: null,
    mutationId: null,
    lettersDue: (ids: readonly string[]) => due.push(...ids),
  } as unknown as RequestContext;
}

async function candidate(values: { consent?: boolean; created?: Date } = {}) {
  const id = randomUUID();
  await database.db.insert(schema.candidate).values({
    id,
    fullName: 'Катерина Бойко',
    searchName: 'катерина бойко',
    email: `${id}@fixture.test`,
    ...(values.consent === false ? {} : { consentGivenOn: '2027-01-01' }),
    verticalId: DEMO_VERTICALS.gambling,
    sourcerId: idOf(OWNER),
    ownerId: idOf(OWNER),
    sourcerSince: now,
    lastActivityAt: now,
    createdBy: idOf(OWNER),
    ...(values.created ? { createdAt: values.created } : {}),
  });
  return id;
}

async function application(
  candidateId: string,
  stage: 'NEW' | 'SUBMITTED_TO_TL' = 'NEW',
) {
  const submitted = stage === 'SUBMITTED_TO_TL';
  const [row] = await database.db
    .insert(schema.application)
    .values({
      candidateId,
      vacancyId,
      verticalId: DEMO_VERTICALS.gambling,
      positionId,
      ownerId: idOf(OWNER),
      sourcerId: idOf(OWNER),
      sourceType: 'DIRECT',
      stage,
      maxStageReached: submitted ? 3 : 1,
      ...(submitted
        ? {
            teamLeadId: idOf(LEAD),
            tlDecision: 'ACCEPTED' as const,
            tlDecidedAt: now,
            tlDecidedBy: idOf(LEAD),
            tlDecidedFor: idOf(LEAD),
            submittedAt: now,
          }
        : {}),
      stageEnteredAt: now,
      lastActivityAt: now,
      createdBy: idOf(OWNER),
    })
    .returning({ id: schema.application.id });
  await temporary.admin`insert into app.vacancy_stage_count (vacancy_id, stage, count)
    values (${vacancyId}, ${stage}, 1)
    on conflict (vacancy_id, stage) do update set count = vacancy_stage_count.count + 1`;
  return row!.id;
}

const version = async (id: string) =>
  (
    await temporary.admin`select version from app.application where id = ${id}`
  )[0]!.version as number;
const later = (offset: number) => new Date(now.getTime() + offset);

const start = async (id: string, scheduledAt: Date, meetUrl?: string) =>
  startScreening(
    as(OWNER),
    id,
    {
      expectedVersion: await version(id),
      scheduledAt: scheduledAt.toISOString(),
      ...(meetUrl ? { meetUrl } : {}),
    },
    randomUUID(),
  );
const screening = async (
  id: string,
  change: { scheduledAt?: string; meetUrl?: string },
) =>
  changeScreening(
    as(OWNER),
    id,
    { expectedVersion: await version(id), ...change },
    randomUUID(),
  );
const schedule = async (id: string, startsIn = 48 * HOUR) =>
  scheduleTlInterview(
    as(OWNER),
    id,
    {
      expectedVersion: await version(id),
      scheduledAt: later(startsIn).toISOString(),
      meetUrl: MEET,
      durationMinutes: 45,
    },
    randomUUID(),
  );
const update = async (
  id: string,
  change: {
    scheduledAt?: string;
    meetUrl?: string;
    durationMinutes?: number;
  },
) =>
  updateTlInterview(
    as(OWNER),
    id,
    { expectedVersion: await version(id), ...change },
    randomUUID(),
  );
const noShow = async (id: string) =>
  markInterviewNoShow(
    as(OWNER),
    id,
    { expectedVersion: await version(id), who: 'CANDIDATE' },
    randomUUID(),
  );
const reject = async (id: string) =>
  rejectApplication(
    as(HEAD),
    id,
    { expectedVersion: await version(id), reasonCode: 'SALARY_MISMATCH' },
    randomUUID(),
  );
const undo = async (id: string) =>
  undoApplicationClose(
    as(HEAD),
    id,
    { expectedVersion: await version(id), comment: 'Повертаємо кандидата' },
    randomUUID(),
  );
const back = async (id: string) =>
  moveApplicationBack(
    as(HEAD),
    id,
    { expectedVersion: await version(id), comment: 'Крок назад' },
    randomUUID(),
  );

const lettersOf = (applicationId: string) =>
  database.db
    .select()
    .from(schema.notificationDelivery)
    .where(eq(schema.notificationDelivery.applicationId, applicationId))
    .orderBy(
      asc(schema.notificationDelivery.revision),
      asc(schema.notificationDelivery.type),
    );
const summary = async (applicationId: string) =>
  (await lettersOf(applicationId)).map(
    (row) => `${row.type}:${row.revision}:${row.status}`,
  );
const markSent = (applicationId: string) =>
  temporary.admin`update app.notification_delivery
    set status = 'SENT', sent_at = ${now}, next_attempt_at = null
    where application_id = ${applicationId} and status = 'PENDING'
      and type not like '%REMINDER%'`;
const unfinished = async (applicationId: string) =>
  (await lettersOf(applicationId)).filter(
    (row) => row.status === 'PENDING' || row.status === 'RETRY',
  );

async function invited() {
  const candidateId = await candidate();
  const id = await application(candidateId, 'SUBMITTED_TO_TL');
  await schedule(id);
  return { id, candidateId };
}

describe('letters queued by interview writes [PIPE-05, ADR-025 §7]', () => {
  it('queues the invitation and both reminders for a new interview and asks for a first send', async () => {
    const { id } = await invited();
    expect(await summary(id)).toEqual([
      'TL_INVITE:1:PENDING',
      'TL_REMINDER_1H:1:PENDING',
      'TL_REMINDER_24H:1:PENDING',
    ]);
    const [invite] = await lettersOf(id);
    expect(due).toEqual([invite!.id]);
    const stored = JSON.stringify(await lettersOf(id));
    expect(stored).not.toContain('Фікстура');
    expect(stored).not.toContain('@fixture.test');
  });

  it('invites to the screening once there is a link and a future time', async () => {
    const id = await application(await candidate());
    await start(id, later(24 * HOUR));
    expect(await summary(id)).toEqual([]);
    await screening(id, { meetUrl: MEET });
    expect(await summary(id)).toEqual(['SCREENING_INVITE:2:PENDING']);
  });

  it('queues nothing for a screening time in the past and drops the older letter', async () => {
    const id = await application(await candidate());
    await start(id, later(24 * HOUR), MEET);
    await screening(id, { scheduledAt: later(-HOUR).toISOString() });
    expect(await summary(id)).toEqual(['SCREENING_INVITE:1:CANCELLED']);
  });

  it('asks for manual sending without consent and plans no reminder', async () => {
    const id = await application(
      await candidate({ consent: false }),
      'SUBMITTED_TO_TL',
    );
    await schedule(id);
    expect(await summary(id)).toEqual(['TL_INVITE:1:MANUAL_REQUIRED']);
    expect(due).toEqual([]);
  });

  it.each([
    ['a new time', { scheduledAt: 'later' }, 'TL_CHANGED'],
    ['only a new link', { meetUrl: OTHER_MEET }, 'TL_LINK_CHANGED'],
  ])('sends the change letter for %s', async (_name, change, type) => {
    const { id } = await invited();
    await markSent(id);
    await update(
      id,
      'scheduledAt' in change
        ? { scheduledAt: later(96 * HOUR).toISOString() }
        : change,
    );
    expect(await summary(id)).toEqual(
      [
        'TL_INVITE:1:SENT',
        'TL_REMINDER_1H:1:CANCELLED',
        'TL_REMINDER_24H:1:CANCELLED',
        `${type}:2:PENDING`,
        'TL_REMINDER_1H:2:PENDING',
        'TL_REMINDER_24H:2:PENDING',
      ].sort((a, b) => Number(a.split(':')[1]) - Number(b.split(':')[1])),
    );
  });

  it('sends nothing for a duration-only change', async () => {
    const { id } = await invited();
    const before = await summary(id);
    due = [];
    await update(id, { durationMinutes: 60 });
    expect(await summary(id)).toEqual(before);
    expect(due).toEqual([]);
  });

  it('stops the letters after a no-show and invites to the new appointment', async () => {
    const { id } = await invited();
    await markSent(id);
    now = later(49 * HOUR);
    await noShow(id);
    expect(await unfinished(id)).toEqual([]);
    due = [];
    await update(id, { scheduledAt: later(48 * HOUR).toISOString() });
    expect((await unfinished(id)).map((row) => row.type).sort()).toEqual([
      'TL_INVITE',
      'TL_REMINDER_1H',
      'TL_REMINDER_24H',
    ]);
    expect(due).toHaveLength(1);
  });

  it.each([
    ['a rejection', reject],
    [
      'a withdrawal',
      async (id: string) =>
        withdrawApplication(
          as(OWNER),
          id,
          { expectedVersion: await version(id) },
          randomUUID(),
        ),
    ],
    ['a move back', back],
  ])('cancels every unsent letter on %s', async (_name, close) => {
    const { id } = await invited();
    await close(id);
    expect(await unfinished(id)).toEqual([]);
    expect(await lettersOf(id)).toHaveLength(3);
  });

  it('cancels the unsent screening letter at the hand-over to the Team Lead', async () => {
    const id = await application(await candidate());
    await start(id, later(24 * HOUR), MEET);
    await submitToTeamLead(
      as(OWNER),
      id,
      {
        expectedVersion: await version(id),
        screeningNotes: 'Нотатки',
        tlSummary: 'Резюме',
      },
      randomUUID(),
    );
    expect(await summary(id)).toEqual(['SCREENING_INVITE:1:CANCELLED']);
  });

  it('plans the reminders again after an undo and sends no new invitation', async () => {
    const { id } = await invited();
    await reject(id);
    due = [];
    await undo(id);
    expect((await unfinished(id)).map((row) => row.type).sort()).toEqual([
      'TL_REMINDER_1H',
      'TL_REMINDER_24H',
    ]);
    expect(due).toEqual([]);
  });

  it('plans the reminders again after a move back from the polygraph', async () => {
    const { id } = await invited();
    await reject(id);
    await temporary.admin`update app.interview set status = 'COMPLETED',
      result = 'PASS', result_recorded_by = ${idOf(HEAD)}, completed_at = ${now},
      cancelled_at = null where application_id = ${id}`;
    await temporary.admin`update app.application set stage = 'POLYGRAPH',
      max_stage_reached = 5, closed_at = null, closed_by = null,
      closed_from_stage = null, closed_reason_code = null where id = ${id}`;
    await temporary.admin`update app.vacancy_stage_count set count = 0
      where vacancy_id = ${vacancyId}`;
    await temporary.admin`insert into app.vacancy_stage_count (vacancy_id, stage, count)
      values (${vacancyId}, 'POLYGRAPH', 1)
      on conflict (vacancy_id, stage) do update set count = 1`;
    await back(id);
    expect((await unfinished(id)).map((row) => row.type).sort()).toEqual([
      'TL_REMINDER_1H',
      'TL_REMINDER_24H',
    ]);
  });
});

const requeue = (applicationId: string) =>
  temporary.admin`update app.notification_delivery
    set status = 'PENDING', next_attempt_at = ${now}
    where application_id = ${applicationId} and type = 'TL_INVITE'`;

const merge = async (loser: string, winner: string) =>
  mergeCandidates(
    as(HEAD),
    loser,
    {
      intoCandidateId: winner,
      expectedVersion: 1,
      intoExpectedVersion: 1,
      reason: 'Дубль',
    },
    randomUUID(),
  );

const removeVacancy = async () => {
  const preview = await previewVacancyDelete(as(HEAD), vacancyId);
  return deleteVacancy(
    as(HEAD),
    vacancyId,
    {
      expectedVersion: preview.vacancyVersion,
      baseline: preview.baseline,
      applications: preview.applications.map((item) => ({
        applicationId: item.id,
        expectedVersion: item.version,
        decision: { action: 'REJECT', reasonCode: 'SALARY_MISMATCH' },
      })),
      readOnlyApplications: [],
    },
    randomUUID(),
  );
};

describe('letters when records go away or are joined [ADR-025 §7.5]', () => {
  it('cancels what is left when the candidate is deleted', async () => {
    const { id, candidateId } = await invited();
    await reject(id);
    await requeue(id);
    await deleteCandidate(
      as(HEAD),
      candidateId,
      { expectedVersion: 1, reason: 'Помилка' },
      randomUUID(),
    );
    expect(await unfinished(id)).toEqual([]);
  });

  it('gives the letters of a merged record to the record that stays', async () => {
    const winner = await candidate({ created: new Date('2026-01-01') });
    const { id, candidateId } = await invited();
    await merge(candidateId, winner);
    const rows = await lettersOf(id);
    expect(rows).toHaveLength(3);
    expect(new Set(rows.map((row) => row.recipientCandidateId))).toEqual(
      new Set([winner]),
    );
  });

  it('cancels the letters of applications closed by a vacancy delete', async () => {
    const id = await application(await candidate());
    await start(id, later(24 * HOUR), MEET);
    await removeVacancy();
    expect(await summary(id)).toEqual(['SCREENING_INVITE:1:CANCELLED']);
  });
});

describe('writers against the sender [ADR-025 §8]', () => {
  let dispatchErrors = 0;
  const dispatch = () =>
    dispatchDueDeliveries(
      {
        db: database.db,
        clock,
        requestId: randomUUID(),
        send: async () => {
          await new Promise((resolve) => setTimeout(resolve, 15));
          return { ok: true, providerMessageId: randomUUID() };
        },
      },
      { onError: () => (dispatchErrors += 1) },
    );
  afterEach(() => expect(dispatchErrors).toBe(0));

  it.each<
    [string, (written: Awaited<ReturnType<typeof invited>>) => Promise<unknown>]
  >([
    ['a rejection', ({ id }: { id: string }) => reject(id)],
    [
      'a time change',
      ({ id }: { id: string }) =>
        update(id, { scheduledAt: later(72 * HOUR).toISOString() }),
    ],
    [
      'a merge',
      async ({ candidateId }: { candidateId: string }) =>
        merge(
          candidateId,
          await candidate({ created: new Date('2026-01-01') }),
        ),
    ],
  ])('never deadlocks with %s', async (_name, write) => {
    for (let round = 0; round < 6; round += 1) {
      await temporary.admin`delete from app.rate_limit_bucket`;
      const written = await invited();
      const results = await Promise.allSettled([
        dispatch(),
        new Promise((resolve) => setTimeout(resolve, round * 5)).then(() =>
          write(written),
        ),
      ]);
      expect(results.map((result) => result.status)).toEqual([
        'fulfilled',
        'fulfilled',
      ]);
    }
  });

  it('never deadlocks with a vacancy delete', async () => {
    for (let round = 0; round < 4; round += 1) {
      const id = await application(await candidate());
      await start(id, later(24 * HOUR), MEET);
      const results = await Promise.allSettled([
        dispatch(),
        new Promise((resolve) => setTimeout(resolve, round * 5)).then(
          removeVacancy,
        ),
      ]);
      expect(results.map((result) => result.status)).toEqual([
        'fulfilled',
        'fulfilled',
      ]);
      vacancyId = randomUUID();
      await database.db.insert(schema.vacancy).values({
        id: vacancyId,
        title: 'Медіабаєр — Facebook',
        verticalId: DEMO_VERTICALS.gambling,
        positionId,
        createdBy: idOf(HEAD),
        teamLeadId: idOf(LEAD),
        recruiterInitiated: true,
        status: 'OPEN',
        openedAt: now,
      });
    }
  });
});
