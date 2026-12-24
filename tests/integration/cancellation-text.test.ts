import { randomUUID } from 'node:crypto';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { GET as getCancellation } from '../../app/api/v1/applications/[applicationId]/cancellation-text/route';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import { createDatabase } from '../../server/db';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import {
  DEMO_USERS,
  DEMO_VERTICALS,
  demoId,
  seedDemo,
} from '../../server/db/seed';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { logger } from '../../server/observability/logger';
import { createTemporaryDatabase } from './temporary-database';

const holder = vi.hoisted(() => ({ ctx: null as unknown }));

vi.mock('@/server/context/app', () => ({
  appContextDependencies: { db: () => null, clock: null },
}));
vi.mock('../../server/context/request-context', async (original) => ({
  ...(await original<object>()),
  resolveRequestContext: async () => holder.ctx,
}));

const APP_URL = 'http://app.fixture.test';
const NOW = new Date('2027-01-11T09:00:00Z');
const START = new Date('2027-01-14T09:00:00Z');
const NAME = 'Проба Листова';
const OWNER = 'recruiter1.gambling@demo';
const SOURCER = 'recruiter2.gambling@demo';
const LEAD = 'vasyl.tl@demo';

const idOf = (email: string) => demoId(`user:${email}`);
let temporary: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let database: ReturnType<typeof createDatabase>;
let applicationId: string;
let candidateId: string;
let now = NOW;
const clock = { now: () => now };

beforeAll(async () => {
  vi.stubEnv('APP_URL', APP_URL);
  temporary = await createTemporaryDatabase();
  await seedDemo(temporary.source);
  await seedDemoVacancies(temporary.source);
  await seedDemoCandidates(temporary.source);
  database = createDatabase(temporary.source.DATABASE_URL);
  const [row] = await temporary.admin`
    select a.id, a.candidate_id from app.application a
    join app.candidate c on c.id = a.candidate_id and c.vertical_id = a.vertical_id
    where a.vertical_id = ${DEMO_VERTICALS.gambling} and a.stage = 'SUBMITTED_TO_TL'
      and a.deleted_at is null order by a.id limit 1`;
  applicationId = row!.id as string;
  candidateId = row!.candidate_id as string;
}, 180_000);
afterAll(async () => {
  vi.unstubAllEnvs();
  await database.close();
  await temporary.drop();
});

beforeEach(async () => {
  now = NOW;
  const { admin } = temporary;
  await admin`delete from app.interview where application_id = ${applicationId}`;
  await admin`update app.candidate set deleted_at = null, deleted_by = null,
    delete_reason = null, full_name = ${NAME} where id = ${candidateId}`;
  await admin`update app.application set stage = 'TL_INTERVIEW', max_stage_reached = 4,
    tl_decision = 'ACCEPTED', owner_id = ${idOf(OWNER)}, sourcer_id = ${idOf(SOURCER)},
    team_lead_id = ${idOf(LEAD)} where id = ${applicationId}`;
  as(OWNER);
});

function as(email: string) {
  holder.ctx = {
    auth: buildAuthContext({
      userId: idOf(email) as UserId,
      roles: DEMO_USERS.find((user) => user.email === email)!.roles,
      aal: 'aal2',
      timezone: 'Europe/Kyiv',
    }),
    identity: {},
    db: database.db,
    clock,
    requestId: randomUUID(),
    ip: null,
    userAgent: null,
    mutationId: null,
  } as unknown as RequestContext;
}

const interview = (status: 'SCHEDULED' | 'CANCELLED') =>
  temporary.admin`insert into app.interview
    (id, application_id, kind, status, meet_url, scheduled_at, interviewer_id, created_by,
     cancelled_at)
    values (${randomUUID()}, ${applicationId}, 'TL_INTERVIEW', ${status},
      'https://meet.google.com/abc-defg-hij', ${START}, ${idOf(LEAD)}, ${idOf(OWNER)},
      ${status === 'CANCELLED' ? NOW : null})`;

const read = () =>
  getCancellation(
    new Request(
      `${APP_URL}/api/v1/applications/${applicationId}/cancellation-text`,
    ),
    { params: Promise.resolve({ applicationId }) },
  );
const textOf = async () =>
  ((await (await read()).json()) as { text: string | null }).text;

describe('ready cancellation text [D202, D209]', () => {
  it.each([
    ['admin@demo', 200],
    ['head.recruiter.gambling@demo', 200],
    [OWNER, 200],
    [SOURCER, 403],
    [LEAD, 403],
    ['taras.tl@demo', 403],
    ['head.hr@demo', 403],
    ['hr@demo', 403],
    ['recruiter.crypto@demo', 404],
    ['finance@demo', 404],
  ])('answers %s with %i', async (email, status) => {
    await interview('CANCELLED');
    as(email);
    expect((await read()).status).toBe(status);
  });

  it('gives the text uncached and only while the cancelled time is ahead', async () => {
    const spies = (['info', 'warn', 'error'] as const).map((level) =>
      vi.spyOn(logger, level),
    );
    await interview('CANCELLED');
    expect((await read()).headers.get('cache-control')).toBe(
      'private, no-store',
    );
    expect(await textOf()).toBe(
      `Добрий день, ${NAME}! Співбесіду 14.01.2027 о 11:00 (за Києвом) скасовано.`,
    );
    expect(
      JSON.stringify(spies.flatMap((spy) => spy.mock.calls)),
    ).not.toContain(NAME);
    spies.forEach((spy) => spy.mockRestore());
    now = START;
    expect(await textOf()).toBeNull();
  });

  it('gives no text while the interview stands', async () => {
    await interview('SCHEDULED');
    expect(await textOf()).toBeNull();
  });

  it('answers 404 once the candidate is deleted', async () => {
    await interview('CANCELLED');
    await temporary.admin`update app.candidate set deleted_at = ${NOW},
      deleted_by = ${idOf('admin@demo')}, delete_reason = 'test' where id = ${candidateId}`;
    for (const email of [OWNER, 'admin@demo']) {
      as(email);
      expect((await read()).status).toBe(404);
    }
  });
});
