import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import * as schema from '../../server/db/schema';
import {
  demoApplicationId,
  seedDemoCandidates,
} from '../../server/db/seed/candidates';
import { demoId, seedDemo } from '../../server/db/seed/index';
import {
  blankPdf,
  DEMO_PLACES,
  DEMO_POLYGRAPH_CANDIDATES,
  seedDemoPolygraph,
} from '../../server/db/seed/polygraph-demo';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { fixedClock } from '../../server/domain/clock';
import { assignPolygraph } from '../../server/services/polygraph-assign';
import { issuePolygraphFileUrl } from '../../server/services/polygraph-file';
import { recordPolygraphNoShow } from '../../server/services/polygraph-no-show';
import { FakeFileStorage } from '../support/file-storage-fake';
import { candidateContextFactory } from './candidate-context';
import { createTemporaryDatabase } from './temporary-database';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
const storage = new FakeFileStorage();
let withoutStorage: { pending: string[] };
let interrupted: unknown[];
let unreachable: { pending: string[] };

const applicationId = (key: string) => demoApplicationId(`polygraph-${key}`, 0);

const attempts = () =>
  db.admin<
    {
      key: string;
      stage: string;
      attemptNo: number;
      status: string;
      hr: string | null;
      revisions: number;
      scheduledAt: Date | null;
    }[]
  >`select a.id as key, a.stage, p.attempt_no as "attemptNo", p.status,
      u.email as hr, p.scheduled_at as "scheduledAt",
      (select count(*)::int from app.polygraph_result r where r.polygraph_id = p.id) as revisions
    from app.polygraph p join app.application a on a.id = p.application_id
    left join app.app_user u on u.id = p.hr_user_id
    where a.id = any(${DEMO_POLYGRAPH_CANDIDATES.map((c) =>
      demoApplicationId(c.key, 0),
    )}::uuid[])
    order by a.id, p.attempt_no`;

const attemptsOf = async (key: string) =>
  (await attempts())
    .filter((row) => row.key === applicationId(key))
    .map(({ stage, attemptNo, status, hr, revisions }) => [
      stage,
      attemptNo,
      status,
      hr,
      revisions,
    ]);

const snapshot = async () => ({
  attempts: await attempts(),
  results:
    await db.admin`select to_jsonb(r) as row from app.polygraph_result r order by id`,
  files:
    await db.admin`select to_jsonb(f) as row from app.file_object f order by id`,
  events:
    await db.admin`select to_jsonb(e) as row from app.entity_event e order by id`,
  audit:
    await db.admin`select to_jsonb(a) as row from app.audit_log a order by id`,
  applications:
    await db.admin`select to_jsonb(a) as row from app.application a order by id`,
  places:
    await db.admin`select to_jsonb(l) as row from app.polygraph_location l order by id`,
});

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  await expect(seedDemoPolygraph(db.source, storage)).rejects.toThrow(
    /run db:seed:auth/,
  );
  await db.admin`update app.app_user set activated_at = created_at
    where email in ('hr@demo', 'head.hr@demo')`;
  withoutStorage = await seedDemoPolygraph(db.source, null);
  interrupted = await attempts();
  storage.failUploads = true;
  unreachable = await seedDemoPolygraph(db.source, storage);
  storage.failUploads = false;
  await seedDemoPolygraph(db.source, storage);
});
afterAll(() => db.drop());

describe('polygraph demo seed [STORY-POLY-02, ADR-028 Q1]', () => {
  it('adds the two demo places and nothing else', async () => {
    const rows = await db.admin`
      select name, city, address, directions from app.polygraph_location order by name`;
    expect([...rows]).toEqual(
      DEMO_PLACES.map((place) => ({ ...place, directions: null })),
    );
  });

  it('finishes the result states once storage is reachable', () => {
    expect(withoutStorage.pending).toHaveLength(6);
    expect(unreachable).toEqual(withoutStorage);
    expect(interrupted).toHaveLength(12);
  });

  it.each([
    ['unassigned', [['POLYGRAPH', 1, 'UNASSIGNED', null, 0]]],
    ['assigned', [['POLYGRAPH', 1, 'ASSIGNED', 'head.hr@demo', 0]]],
    ['scheduled', [['POLYGRAPH', 1, 'SCHEDULED', 'hr@demo', 0]]],
    ['awaiting-result', [['POLYGRAPH', 1, 'SCHEDULED', 'hr@demo', 0]]],
    ['no-show', [['POLYGRAPH', 1, 'NO_SHOW', 'head.hr@demo', 0]]],
    ['review', [['POLYGRAPH', 1, 'PENDING_REVIEW', 'hr@demo', 1]]],
    ['returned', [['POLYGRAPH', 1, 'RESULT_RETURNED', 'hr@demo', 2]]],
    ['failed', [['POLYGRAPH', 1, 'FAILED', 'hr@demo', 1]]],
    ['not-confirmed', [['POLYGRAPH', 1, 'NOT_CONFIRMED', 'hr@demo', 1]]],
    [
      'retake',
      [
        ['POLYGRAPH', 1, 'FAILED', 'hr@demo', 1],
        ['POLYGRAPH', 2, 'ASSIGNED', 'head.hr@demo', 0],
      ],
    ],
    ['passed', [['OFFER', 1, 'PASSED', 'hr@demo', 1]]],
    ['cancelled', [['WITHDRAWN', 1, 'CANCELLED', 'hr@demo', 0]]],
  ])('leaves %s in its state', async (key, expected) => {
    expect(await attemptsOf(key)).toEqual(expected);
  });

  it('separates the future session from the one that waits for a result', async () => {
    const at = async (key: string) =>
      (await attempts()).find((row) => row.key === applicationId(key))!
        .scheduledAt!;
    const now = new Date(FIXED_CLOCK_ISO);
    expect((await at('scheduled')) > now).toBe(true);
    expect((await at('awaiting-result')) < now).toBe(true);
  });

  it('writes the history events and audit rows the services write', async () => {
    const events = await db.admin<{ type: string }[]>`
      select type from app.entity_event
      where application_id = ${applicationId('retake')}
        and (type like 'polygraph.%') order by id`;
    expect(events.map((row) => row.type)).toEqual([
      'polygraph.assigned',
      'polygraph.scheduled',
      'polygraph.result_recorded',
      'polygraph.reviewed',
      'polygraph.retake_requested',
    ]);
    const [audit] = await db.admin<{ n: number }[]>`
      select count(*)::int as n from app.audit_log
      where action = 'polygraph_location.changed'`;
    expect(audit!.n).toBe(2);
  });

  it('counts the passed candidate at the offer stage', async () => {
    const rows = await db.admin<{ stage: string; count: number }[]>`
      select s.stage, s.count from app.vacancy_stage_count s
      join app.vacancy v on v.id = s.vacancy_id
      where v.id = ${demoId('vacancy:polygraph-demo')} and s.count > 0
      order by s.stage`;
    expect([...rows]).toEqual([
      { stage: 'OFFER', count: 1 },
      { stage: 'POLYGRAPH', count: 10 },
      { stage: 'WITHDRAWN', count: 1 },
    ]);
  });

  it('opens a saved PDF through the application file service', async () => {
    const [file] = await db.admin<{ resultId: string; key: string }[]>`
      select r.id as "resultId", f.storage_key as key
      from app.polygraph_result r
      join app.polygraph p on p.id = r.polygraph_id
      join app.file_object f on f.id = r.file_id
      where p.application_id = ${applicationId('review')}`;
    const context = candidateContextFactory(() => db.runtime)('head.hr@demo');
    const issued = await issuePolygraphFileUrl(
      {
        ...context,
        db: drizzle(db.runtime, { schema }),
        clock: fixedClock(new Date(FIXED_CLOCK_ISO)),
      },
      { applicationId: applicationId('review'), resultId: file!.resultId },
      { disposition: 'inline' },
      storage,
    );
    expect(issued.disposition).toBe('inline');
    expect(storage.objects.get(`polygraph/${file!.key}`)).toEqual(blankPdf());
  });

  it('changes nothing on a second run', async () => {
    const first = await snapshot();
    expect(await seedDemoPolygraph(db.source, storage)).toEqual({
      pending: [],
    });
    expect(await snapshot()).toEqual(first);
  });
});

describe('polygraph demo seed over user work', () => {
  let other: Awaited<ReturnType<typeof createTemporaryDatabase>>;

  beforeAll(async () => {
    other = await createTemporaryDatabase();
    await seedDemo(other.source);
    await seedDemoVacancies(other.source);
    await seedDemoCandidates(other.source);
    await other.admin`update app.app_user set activated_at = created_at
      where email in ('hr@demo', 'head.hr@demo')`;
  });
  afterAll(() => other.drop());

  const rowsOf = async (key: string) => ({
    application:
      await other.admin`select to_jsonb(a) as row from app.application a
        where id = ${applicationId(key)}`,
    attempts: await other.admin`select to_jsonb(p) as row from app.polygraph p
        where application_id = ${applicationId(key)} order by attempt_no`,
    results: await other.admin`select r.id from app.polygraph_result r
        join app.polygraph p on p.id = r.polygraph_id
        where p.application_id = ${applicationId(key)}`,
  });

  it('leaves candidates that a user changed untouched and completes the others', async () => {
    await seedDemoPolygraph(other.source, null);
    const contextOf = candidateContextFactory(() => other.runtime);
    const versionOf = async (key: string) =>
      (
        await other.admin<{ version: number }[]>`
          select version from app.application where id = ${applicationId(key)}`
      )[0]!.version;
    await assignPolygraph(
      contextOf('head.hr@demo'),
      applicationId('review'),
      {
        expectedVersion: await versionOf('review'),
        hrUserId: demoId('user:head.hr@demo'),
      },
      randomUUID(),
    );
    await recordPolygraphNoShow(
      contextOf('hr@demo'),
      applicationId('failed'),
      {
        expectedVersion: await versionOf('failed'),
        comment: 'Не прийшов.',
      },
      randomUUID(),
    );
    const touched = [await rowsOf('review'), await rowsOf('failed')];

    await expect(seedDemoPolygraph(other.source, storage)).resolves.toEqual({
      pending: [],
    });

    expect([await rowsOf('review'), await rowsOf('failed')]).toEqual(touched);
    const completed = await other.admin<{ status: string }[]>`
      select p.status from app.polygraph p
      where p.application_id in (${applicationId('returned')},
        ${applicationId('not-confirmed')}, ${applicationId('passed')})
      order by p.status`;
    expect(completed.map((row) => row.status)).toEqual([
      'NOT_CONFIRMED',
      'PASSED',
      'RESULT_RETURNED',
    ]);
  });
});

describe('polygraph demo places on a second run', () => {
  it.each([
    ['differs only in letter case', 'ДЕМО-МІСЦЕ 1'],
    ['was renamed', 'Інше місце'],
  ])('finishes when a demo place %s', async (_, name) => {
    await db.admin`update app.polygraph_location set name = ${name}
      where address = ${DEMO_PLACES[0]!.address}`;
    await expect(seedDemoPolygraph(db.source, storage)).resolves.toEqual({
      pending: [],
    });
    const [places] = await db.admin<{ n: number }[]>`
      select count(*)::int as n from app.polygraph_location`;
    expect(places!.n).toBe(2);
  });
});

describe('blank demo PDF', () => {
  it('has a cross-reference table that points at each object', () => {
    const text = new TextDecoder().decode(blankPdf());
    const start = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(start, start + 4)).toBe('xref');
    const offsets = [...text.matchAll(/(\d{10}) 00000 n /g)].map((match) =>
      Number(match[1]),
    );
    offsets.forEach((offset, i) =>
      expect(text.slice(offset)).toMatch(new RegExp(`^${i + 1} 0 obj`)),
    );
    expect(offsets).toHaveLength(3);
    expect(blankPdf().length).toBeLessThan(400);
  });
});
