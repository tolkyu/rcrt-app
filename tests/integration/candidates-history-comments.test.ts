import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { HistoryFilter } from '../../lib/candidate-history';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import type { CandidateHistoryPage } from '../../lib/schemas/candidate-card';
import type { BuiltinRole } from '../../server/authz/types';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { seedDemo } from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { fixedClock } from '../../server/domain/clock';
import { NotFoundError } from '../../server/http/errors';
import { getCandidateHistory } from '../../server/services/candidate-card';
import {
  createComment,
  deleteComment,
  updateComment,
} from '../../server/services/comment';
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
let open: App;
let closed: App;
let paged: App;

const ROLE_OF = {
  admin: 'ADMIN',
  head: 'HEAD_RECRUITER',
  owner: 'RECRUITER',
  sourcer: 'RECRUITER',
  recruiter: 'RECRUITER',
  headHr: 'HEAD_HR',
  hr: 'HR',
  lead: 'TEAM_LEAD',
  otherLead: 'TEAM_LEAD',
  finance: 'FINANCE',
} as const satisfies Record<string, BuiltinRole>;
type Actor = keyof typeof ROLE_OF;
const users = {} as Record<Actor, User>;

const CLOSED_AT = Date.parse('2027-03-01T10:00:00Z');
const minutes = (value: number) => new Date(CLOSED_AT + value * 60_000);

const as = (user: User, at: Date = new Date(FIXED_CLOCK_ISO)) => ({
  ...context('unused@demo', { as: user.id, roles: user.roles }),
  clock: fixedClock(at),
});

const history = (
  user: User,
  app: App,
  filter: HistoryFilter = 'comments',
  cursor?: string,
) =>
  getCandidateHistory(as(user), app.candidateId, {
    filter,
    ...(cursor ? { cursor } : {}),
  });

const write = (user: User, app: App, body: string, when: Date) =>
  createComment(as(user, when), app.id, { body }, randomUUID());

const commentRows = (page: CandidateHistoryPage) =>
  page.items.filter((item) => item.type.startsWith('comment.'));

const times = (page: CandidateHistoryPage) =>
  commentRows(page).map((item) => item.occurredAt);

async function pages(user: User, app: App, filter: HistoryFilter) {
  const sizes: number[] = [];
  const items: CandidateHistoryPage['items'] = [];
  let cursor: string | undefined;
  do {
    const page = await history(user, app, filter, cursor);
    sizes.push(page.items.length);
    items.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return { sizes, items };
}

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  context = candidateContextFactory(() => db.runtime);
  const commented = await db.admin<{ id: string }[]>`
    select a.id from app.application a
    where a.candidate_id in (select candidate_id from app.entity_event
      where type like 'comment.%')`;
  const taken = commented.map((row) => row.id);
  open = await pickApplication(db, 'PROBATION', taken);
  closed = await pickApplication(db, 'PROBATION_FAILED', taken);
  paged = await pickApplication(db, 'REJECTED', taken, open.verticalId);
  for (const [actor, role] of Object.entries(ROLE_OF))
    users[actor as Actor] = await addUser(
      db,
      role,
      role === 'ADMIN' || role === 'FINANCE' ? null : open.verticalId,
    );
  for (const app of [open, closed, paged])
    await db.admin`update app.application set owner_id = ${users.owner.id},
      sourcer_id = ${users.sourcer.id}, team_lead_id = ${users.lead.id}
      where id = ${app.id}`;
  await db.admin`update app.application set max_stage_reached = 4
    where id = ${paged.id}`;
  await db.admin`update app.application
    set closed_at = ${new Date(CLOSED_AT).toISOString()}
    where id in (${closed.id}, ${paged.id})`;
}, 300_000);
afterAll(() => db.drop());

describe('comment rows in the candidate history by role [CAND-04, D232]', () => {
  const at = minutes(-600);
  beforeAll(async () => {
    const created = await createComment(
      as(users.owner, at),
      open.id,
      { body: 'таємний текст', mentionIds: [users.sourcer.id] },
      randomUUID(),
    );
    await updateComment(as(users.owner, minutes(-590)), created.id, {
      expectedVersion: 1,
      body: 'таємний текст 2',
    });
    await deleteComment(as(users.owner, minutes(-580)), created.id, 2);
  });

  it.each([
    'admin',
    'head',
    'owner',
    'sourcer',
    'headHr',
    'hr',
    'lead',
  ] as const)(
    'shows %s one bare «added» row, also after edit and delete',
    async (actor) => {
      for (const filter of ['comments', 'all'] as const) {
        const page = await history(users[actor], open, filter);
        expect(commentRows(page)).toEqual([
          {
            id: expect.any(String),
            type: 'comment.added',
            occurredAt: at.toISOString(),
            applicationId: open.id,
            actor: expect.objectContaining({ id: users.owner.id }),
          },
        ]);
        const text = JSON.stringify(page);
        expect(text).not.toContain('таємний');
        expect(text).not.toContain('recipientUserIds');
        expect(text).not.toContain('commentId');
      }
      const only = await history(users[actor], open);
      expect(only.items.map((item) => item.type)).toEqual(['comment.added']);
      for (const filter of ['stages', 'fields', 'files'] as const)
        expect(commentRows(await history(users[actor], open, filter))).toEqual(
          [],
        );
    },
  );

  it.each(['recruiter', 'otherLead', 'finance'] as const)(
    'gives %s no comment row',
    async (actor) => {
      for (const filter of ['comments', 'all'] as const) {
        const rows = await history(users[actor], open, filter).then(
          commentRows,
          (error: unknown) => {
            expect(error).toBeInstanceOf(NotFoundError);
            return [];
          },
        );
        expect(rows).toEqual([]);
      }
    },
  );

  it('keeps comment events out of the vacancy history', async () => {
    const [events] = await db.admin<{ n: number }[]>`
      select count(*)::int as n from app.entity_event
      where vacancy_id = ${open.vacancyId} and application_id = ${open.id} and type like 'comment.%'`;
    expect(events!.n).toBe(3);
    for (const actor of ['admin', 'head'] as const)
      expect(
        JSON.stringify(
          await listVacancyHistoryPage(as(users[actor]), open.vacancyId, {}),
        ),
      ).not.toContain('comment.');
  });
});

describe('comment rows for a Team Lead of a closed application [D225, D235]', () => {
  it('hides rows added after the close, except his own, and keeps a deleted one', async () => {
    const early = await write(users.owner, closed, 'до', minutes(-60));
    await write(users.owner, closed, 'рівно', minutes(0));
    await write(users.owner, closed, 'після', minutes(20));
    await write(users.lead, closed, 'моє', minutes(30));

    const cut = [30, 0, -60].map((value) => minutes(value).toISOString());
    const full = [30, 20, 0, -60].map((value) => minutes(value).toISOString());
    for (const filter of ['comments', 'all'] as const) {
      expect(times(await history(users.lead, closed, filter))).toEqual(cut);
      expect(times(await history(users.owner, closed, filter))).toEqual(full);
    }
    const lead = await history(users.lead, closed);
    expect(lead.items).toHaveLength(3);
    expect(lead.nextCursor).toBeNull();

    await deleteComment(as(users.owner, minutes(60)), early.id, 1);
    expect(await history(users.lead, closed)).toEqual(lead);
    expect(times(await history(users.owner, closed))).toEqual(full);

    const both: User = {
      id: users.lead.id,
      roles: [
        ...users.lead.roles,
        { role: 'HEAD_RECRUITER', verticalId: closed.verticalId },
      ],
    };
    expect(times(await history(both, closed))).toEqual(full);
  });
});

describe('paging across hidden comment rows [D235]', () => {
  const add = async (author: User, value: number) => {
    await db.admin`insert into app.entity_event
      (occurred_at, actor_id, actor_kind, type, vertical_id, vacancy_id,
        candidate_id, application_id, subject_type, subject_id, payload)
      values (${minutes(value).toISOString()}, ${author.id}, 'USER',
        'comment.added', ${paged.verticalId}, ${paged.vacancyId},
        ${paged.candidateId}, ${paged.id}, 'comment', ${randomUUID()},
        ${db.admin.json({ v: 1, commentId: randomUUID() })})`;
  };

  it('counts, pages and cursors only the rows the reader may see', async () => {
    for (let index = 1; index <= 30; index += 1) await add(users.owner, -index);
    for (let index = 1; index <= 40; index += 1) await add(users.owner, index);

    const exact = await history(users.lead, paged);
    expect(exact.items).toHaveLength(30);
    expect(exact.nextCursor).toBeNull();

    for (let index = 31; index <= 35; index += 1)
      await add(users.owner, -index);
    await add(users.lead, 100);

    const lead = await pages(users.lead, paged, 'comments');
    expect(lead.sizes).toEqual([30, 6]);
    expect(lead.items[0]!.occurredAt).toBe(minutes(100).toISOString());
    expect(
      lead.items
        .slice(1)
        .every((item) => Date.parse(item.occurredAt) <= CLOSED_AT),
    ).toBe(true);
    expect(
      (await pages(users.lead, paged, 'all')).items.filter(
        (item) => item.type === 'comment.added',
      ),
    ).toEqual(lead.items);

    const full = await pages(users.owner, paged, 'comments');
    expect(full.sizes).toEqual([30, 30, 16]);

    const foreign = await history(users.owner, paged);
    const resumed = await history(
      users.lead,
      paged,
      'comments',
      foreign.nextCursor!,
    );
    expect(
      resumed.items.every((item) => Date.parse(item.occurredAt) < CLOSED_AT),
    ).toBe(true);
  });
});
