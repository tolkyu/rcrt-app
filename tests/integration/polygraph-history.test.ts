import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { POLYGRAPH_HISTORY_TYPES } from '../../lib/candidate-history';
import type { CandidateHistoryPage } from '../../lib/schemas/candidate-card';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { seedDemo } from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { appendEvent } from '../../server/events';
import { listUserEvents } from '../../server/repositories/user';
import { getCandidateHistory } from '../../server/services/candidate-card';
import { listVacancyHistoryPage } from '../../server/services/vacancy-history';
import { candidateContextFactory } from './candidate-context';
import {
  addUser,
  pickApplication,
  type App,
  type User,
} from './comment-fixtures';
import { createTemporaryDatabase } from './temporary-database';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let context: ReturnType<typeof candidateContextFactory>;
let app: App;
let other: App;
let admin: User;
let hr: User;
let headHr: User;
let head: User;
let owner: User;
let lead: User;
let mixed: User;
let finance: User;
const at = '2027-03-01T10:00:00.000Z';
const firstResultIds: string[] = [];
const protectedIds: string[] = [];
const neutralIds: string[] = [];

async function event(
  target: App,
  type: string,
  polygraphId: string,
  attemptNo: number,
  applicationId: string | null = target.id,
) {
  const payload = {
    v: 1,
    polygraphId,
    attemptNo,
    fileId: 'sensitive-file',
    outcome: 'PASS',
    comment: 'sensitive-comment',
    address: 'sensitive-address',
    recipientUserIds: [hr.id],
    scheduledAt: at,
  };
  const [row] = await db.admin<{ id: string }[]>`
    insert into app.entity_event
      (occurred_at, actor_id, actor_kind, type, vertical_id, vacancy_id,
       candidate_id, application_id, subject_type, subject_id, payload)
    values (${at}, ${hr.id}, 'USER', ${type}, ${target.verticalId},
      ${target.vacancyId}, ${target.candidateId}, ${applicationId},
      'polygraph', ${polygraphId}, ${db.admin.json(payload)}) returning id::text`;
  return row!.id;
}

async function pages(user: User, target = app) {
  const items: CandidateHistoryPage['items'] = [];
  const sizes: number[] = [];
  let cursor: string | undefined;
  do {
    const page = await getCandidateHistory(
      context('unused@demo', { as: user.id, roles: user.roles }),
      target.candidateId,
      { filter: 'stages', ...(cursor ? { cursor } : {}) },
    );
    items.push(...page.items);
    sizes.push(page.items.length);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return { items, sizes };
}

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  context = candidateContextFactory(() => db.runtime);
  app = await pickApplication(db, 'POLYGRAPH');
  other = await pickApplication(db, 'POLYGRAPH', [app.id]);
  if (other.verticalId === app.verticalId)
    other = await pickApplication(db, 'PROBATION', [app.id, other.id]);
  expect(other.verticalId).not.toBe(app.verticalId);
  admin = await addUser(db, 'ADMIN', null);
  finance = await addUser(db, 'FINANCE', null);
  hr = await addUser(db, 'HR', app.verticalId);
  headHr = await addUser(db, 'HEAD_HR', app.verticalId);
  head = await addUser(db, 'HEAD_RECRUITER', app.verticalId);
  owner = await addUser(db, 'RECRUITER', app.verticalId);
  lead = await addUser(db, 'TEAM_LEAD', app.verticalId);
  mixed = await addUser(db, 'HEAD_RECRUITER', other.verticalId);
  mixed.roles.push({ role: 'HR', verticalId: app.verticalId });
  await db.admin`insert into app.user_role (user_id, role, vertical_id)
    values (${mixed.id}, 'HR', ${app.verticalId})`;
  for (const target of [app, other])
    await db.admin`update app.application set owner_id = ${owner.id},
      team_lead_id = ${lead.id} where id = ${target.id}`;
  const sharedAttempt = randomUUID();
  await event(other, 'polygraph.result_recorded', sharedAttempt, 1);
  firstResultIds.push(
    await event(app, 'polygraph.result_recorded', sharedAttempt, 36),
  );
  for (const type of POLYGRAPH_HISTORY_TYPES.filter(
    (type) =>
      type !== 'polygraph.result_recorded' &&
      type !== 'polygraph.result_returned',
  ))
    neutralIds.push(await event(app, type, randomUUID(), 37));
  for (let attemptNo = 1; attemptNo <= 35; attemptNo++) {
    const polygraphId = randomUUID();
    firstResultIds.push(
      await event(app, 'polygraph.result_recorded', polygraphId, attemptNo),
    );
    protectedIds.push(
      await event(app, 'polygraph.result_returned', polygraphId, attemptNo),
    );
    protectedIds.push(
      await event(app, 'polygraph.result_recorded', polygraphId, attemptNo),
    );
    protectedIds.push(
      await event(app, 'polygraph.result_returned', polygraphId, attemptNo),
    );
    protectedIds.push(
      await event(app, 'polygraph.result_recorded', polygraphId, attemptNo),
    );
  }
  for (const type of POLYGRAPH_HISTORY_TYPES)
    await event(app, type, randomUUID(), 99, null);
  const id = randomUUID();
  await event(other, 'polygraph.result_recorded', id, 1);
  await event(other, 'polygraph.result_returned', id, 1);
  await event(other, 'polygraph.result_recorded', id, 1);
}, 300_000);
afterAll(() => db.drop());

describe('polygraph history [D258, HIST-02, POLY-05]', () => {
  it('filters corrected results before paging even with identical clocks and file references', async () => {
    for (const user of [head, owner, lead]) {
      const { items, sizes } = await pages(user);
      const results = items.filter((row) => row.type.startsWith('polygraph.'));
      expect(results.map((row) => row.id).sort()).toEqual(
        [...firstResultIds, ...neutralIds].sort(),
      );
      expect(sizes[0]).toBe(30);
      expect(sizes.slice(0, -1).every((size) => size === 30)).toBe(true);
      expect(new Set(items.map((row) => row.id)).size).toBe(items.length);
    }
  });

  it('shows authorized HR, Head HR, Admin and mixed-role readers every safe revision row', async () => {
    for (const user of [admin, hr, headHr, mixed]) {
      const { items } = await pages(user);
      const rows = items.filter((row) => row.type.startsWith('polygraph.'));
      expect(rows.map((row) => row.id).sort()).toEqual(
        [...firstResultIds, ...protectedIds, ...neutralIds].sort(),
      );
      for (const row of rows) {
        expect(row).toHaveProperty('data.attemptNo');
        expect(Object.keys(row)).toEqual([
          'id',
          'occurredAt',
          'actor',
          'applicationId',
          'type',
          'data',
        ]);
        expect(Object.keys('data' in row ? (row.data ?? {}) : {})).toEqual(
          row.type === 'polygraph.scheduled'
            ? ['attemptNo', 'scheduledAt']
            : ['attemptNo'],
        );
      }
      const text = JSON.stringify(rows);
      for (const forbidden of [
        'sensitive-',
        'PASS',
        'polygraphId',
        'recipientUserIds',
        'reviewComment',
      ])
        expect(text).not.toContain(forbidden);
    }
  });

  it('keeps polygraph events out of vacancy and user history', async () => {
    const ctx = context('unused@demo', { as: admin.id, roles: admin.roles });
    const histories = () =>
      Promise.all([
        listVacancyHistoryPage(ctx, app.vacancyId, {}),
        listUserEvents(ctx.db, hr.id, null, 50),
      ]);
    const before = await histories();
    const polygraphId = randomUUID();
    await ctx.db.transaction(async (tx) => {
      for (const subject of [
        { subjectType: 'polygraph', subjectId: polygraphId },
        { subjectType: 'app_user', subjectId: hr.id },
      ]) {
        await appendEvent(tx, ctx, {
          type: 'polygraph.cancelled',
          ...subject,
          verticalId: app.verticalId,
          vacancyId: app.vacancyId,
          candidateId: app.candidateId,
          applicationId: app.id,
          payload: { polygraphId, attemptNo: 100 },
        });
      }
    });
    expect(await histories()).toEqual(before);
  });

  it('denies Finance candidate history', async () => {
    await expect(pages(finance)).rejects.toMatchObject({ status: 404 });
  });

  it('keeps a second-vertical recruiter grant separate from the restricted HR grant', async () => {
    const rows = (await pages(mixed, other)).items.filter((row) =>
      row.type.startsWith('polygraph.'),
    );
    expect(rows.map((row) => row.type)).toEqual([
      'polygraph.result_recorded',
      'polygraph.result_recorded',
    ]);
    for (const user of [hr, headHr, head, owner, lead])
      await expect(pages(user, other)).rejects.toMatchObject({ status: 404 });
  });
});
