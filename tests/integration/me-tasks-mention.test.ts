import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { myTasksSchema } from '../../lib/schemas/tasks';
import type { BuiltinRole } from '../../server/authz/types';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { seedDemo } from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { fixedClock } from '../../server/domain/clock';
import { NotFoundError } from '../../server/http/errors';
import {
  createComment,
  deleteComment,
  updateComment,
} from '../../server/services/comment';
import { listMyTasks } from '../../server/services/tasks';
import { rewound } from '../support/rewound';
import { candidateContextFactory } from './candidate-context';
import {
  addUser,
  pickApplication,
  type App,
  type User,
} from './comment-fixtures';
import { createTemporaryDatabase } from './temporary-database';

const MENTIONED = {
  admin: 'ADMIN',
  head: 'HEAD_RECRUITER',
  owner: 'RECRUITER',
  sourcer: 'RECRUITER',
  lead: 'TEAM_LEAD',
  headHr: 'HEAD_HR',
  hr: 'HR',
} as const satisfies Record<string, BuiltinRole>;
const DENIED = {
  recruiter: 'RECRUITER',
  otherLead: 'TEAM_LEAD',
} as const satisfies Record<string, BuiltinRole>;
const PEOPLE = {
  ...MENTIONED,
  ...DENIED,
  author: 'HEAD_RECRUITER',
  finance: 'FINANCE',
} as const;
type Actor = keyof typeof PEOPLE;

const ROLE_ACTORS = Object.keys(MENTIONED) as (keyof typeof MENTIONED)[];
const DENIED_ACTORS = Object.keys(DENIED) as (keyof typeof DENIED)[];

const MONDAY = '2027-01-04T09:00:00.000Z';
const MONDAY_LATER = '2027-01-04T11:00:00.000Z';
const CLOSED_AT = '2027-01-04T12:00:00.000Z';
const AFTER_CLOSE = '2027-01-04T13:00:00.000Z';
const TUESDAY = '2027-01-05T09:00:00.000Z';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let context: ReturnType<typeof candidateContextFactory>;
let open: App;
let second: App;
let otherVertical: string;
let users: Record<Actor, User>;
let initial: {
  id: string;
  stage: string;
  maxStage: number;
  closedAt: Date | null;
}[];

const as = (actor: Actor, at: string) => ({
  ...context('unused@demo', { as: users[actor].id, roles: users[actor].roles }),
  clock: fixedClock(new Date(at)),
});

const post = (
  mentions: readonly Actor[],
  at: string,
  application: App = open,
) =>
  createComment(
    as('author', at),
    application.id,
    {
      body: 'Секретний текст коментаря',
      mentionIds: mentions.map((actor) => users[actor].id),
    },
    randomUUID(),
  );

const tasks = async (actor: Actor, at: string = TUESDAY) => {
  const result = myTasksSchema.parse(await listMyTasks(as(actor, at)));
  const items = result.items.filter((item) => item.kind === 'MENTION');
  return { items, total: result.total - (result.items.length - items.length) };
};
const applications = async (actor: Actor, at?: string) =>
  (await tasks(actor, at)).items.map((item) => item.applicationId);

const setStage = (
  id: string,
  stage: string,
  maxStage: number,
  closedAt: string | null,
) =>
  rewound(
    db.admin,
    (tx) => tx`update app.application set stage = ${stage},
    max_stage_reached = ${maxStage}, closed_at = ${closedAt},
    tl_decision = case when ${maxStage}::int >= 3 then tl_decision end
    where id = ${id}`,
  );

const insertMention = (commentId: string, actor: Actor, at: string) =>
  db.admin`insert into app.comment_mention (comment_id, user_id, added_at)
    values (${commentId}, ${users[actor].id}, ${at})`;

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  context = candidateContextFactory(() => db.runtime);
  open = await pickApplication(db, 'OFFER');
  second = await pickApplication(db, 'OFFER', [open.id], open.verticalId).catch(
    () => pickApplication(db, 'PROBATION', [open.id], open.verticalId),
  );
  const [vertical] = await db.admin<{ id: string }[]>`
    select id from app.vertical where id <> ${open.verticalId} order by id limit 1`;
  otherVertical = vertical!.id;
  const made = {} as Record<Actor, User>;
  for (const actor of Object.keys(PEOPLE) as Actor[]) {
    const role = PEOPLE[actor];
    const global = role === 'ADMIN' || role === 'FINANCE';
    made[actor] = await addUser(db, role, global ? null : open.verticalId);
  }
  users = made;
  for (const application of [open, second])
    await db.admin`update app.application set owner_id = ${users.owner.id},
      sourcer_id = ${users.sourcer.id}, team_lead_id = ${users.lead.id}
      where id = ${application.id}`;
  initial = await db.admin<typeof initial>`
    select id, stage, max_stage_reached as "maxStage", closed_at as "closedAt"
    from app.application where id in (${open.id}, ${second.id})`;
}, 300_000);
afterAll(() => db.drop());

beforeEach(async () => {
  await db.admin`delete from app.comment_mention`;
  await db.admin`delete from app.comment_revision`;
  await db.admin`delete from app.comment`;
  await db.admin`delete from app.rate_limit_bucket`;
  for (const row of initial)
    await setStage(
      row.id,
      row.stage,
      row.maxStage,
      row.closedAt?.toISOString() ?? null,
    );
  await db.admin`update app.candidate set deleted_at = null, deleted_by = null,
    delete_reason = null, merged_into_id = null,
    vertical_id = ${open.verticalId} where id = ${open.candidateId}`;
});

describe('task MENTION: who gets it [CAND-04, UI-01, D233]', () => {
  it.each(ROLE_ACTORS)(
    'gives %s one row without comment text',
    async (actor) => {
      await post([actor], MONDAY);
      const { items } = await tasks(actor);
      expect(items).toEqual([
        expect.objectContaining({
          kind: 'MENTION',
          applicationId: open.id,
          candidateId: open.candidateId,
          vacancyId: open.vacancyId,
          source: 'SYSTEM',
          at: MONDAY,
        }),
      ]);
      expect(JSON.stringify(items)).not.toContain('Секретний');
    },
  );

  it('gives nothing to the author and to a reader who is not mentioned', async () => {
    await post(['owner'], MONDAY);
    expect(await applications('author')).toEqual([]);
    expect(await applications('lead')).toEqual([]);
  });

  it.each(DENIED_ACTORS)(
    'gives %s nothing, also with a mention row, and does not count it',
    async (actor) => {
      const comment = await post(['owner'], MONDAY);
      await insertMention(comment.id, actor, MONDAY);
      expect(await tasks(actor)).toEqual({ items: [], total: 0 });
    },
  );

  it('answers 404 to Finance, also with a mention row', async () => {
    const comment = await post(['owner'], MONDAY);
    await insertMention(comment.id, 'finance', MONDAY);
    await expect(tasks('finance')).rejects.toThrow(NotFoundError);
  });
});

describe('task MENTION: life [D233]', () => {
  it('shows one row for two mentions, dated by the latest', async () => {
    await post(['lead'], MONDAY);
    await post(['lead'], MONDAY_LATER);
    const result = await tasks('lead');
    expect(result.items.map((item) => item.at)).toEqual([MONDAY_LATER]);
    expect(result.total).toBe(1);
  });

  it('shows a row per application', async () => {
    await post(['lead'], MONDAY);
    await post(['lead'], MONDAY_LATER, second);
    expect(await applications('lead')).toEqual([open.id, second.id]);
  });

  it('goes when the mention is removed and returns when it is added again', async () => {
    const comment = await post(['lead'], MONDAY);
    const edit = (expectedVersion: number, mentions: Actor[], at: string) =>
      updateComment(as('author', at), comment.id, {
        expectedVersion,
        body: 'Секретний текст коментаря',
        mentionIds: mentions.map((actor) => users[actor].id),
      });
    await edit(comment.version!, [], MONDAY_LATER);
    expect(await applications('lead')).toEqual([]);
    const [row] = await db.admin<{ version: number }[]>`
      select version from app.comment where id = ${comment.id}`;
    await edit(row!.version, ['lead'], TUESDAY);
    expect((await tasks('lead')).items.map((item) => item.at)).toEqual([
      TUESDAY,
    ]);
  });

  it('goes when the comment is deleted', async () => {
    const comment = await post(['lead'], MONDAY);
    await deleteComment(
      as('author', MONDAY_LATER),
      comment.id,
      comment.version!,
    );
    expect(await tasks('lead')).toEqual({ items: [], total: 0 });
  });

  it.each([
    ['winter', MONDAY, '2027-01-07T21:59:59.999Z', '2027-01-07T22:00:00.000Z'],
    [
      'just after Kyiv midnight',
      '2027-01-03T22:30:00.000Z',
      '2027-01-07T21:59:59.999Z',
      '2027-01-07T22:00:00.000Z',
    ],
    [
      'across the spring clock change',
      '2027-03-26T09:00:00.000Z',
      '2027-03-29T20:59:59.999Z',
      '2027-03-29T21:00:00.000Z',
    ],
    [
      'across the autumn clock change',
      '2027-10-29T09:00:00.000Z',
      '2027-11-01T21:59:59.999Z',
      '2027-11-01T22:00:00.000Z',
    ],
  ])('stays to the end of Kyiv day 3: %s', async (_name, at, last, gone) => {
    await post(['lead'], at);
    expect(await applications('lead', last)).toEqual([open.id]);
    expect(await applications('lead', gone)).toEqual([]);
  });
});

describe('task MENTION: access [D225, D235]', () => {
  it('goes when the Team Lead loses the application', async () => {
    await post(['lead'], MONDAY);
    await db.admin`update app.application set team_lead_id = ${users.otherLead.id}
      where id = ${open.id}`;
    try {
      expect(await tasks('lead')).toEqual({ items: [], total: 0 });
      expect(await applications('otherLead')).toEqual([]);
    } finally {
      await db.admin`update app.application set team_lead_id = ${users.lead.id}
        where id = ${open.id}`;
    }
  });

  it('goes for HR when the application moves back below the polygraph', async () => {
    await post(['hr', 'headHr'], MONDAY);
    await setStage(open.id, 'TL_INTERVIEW', 4, null);
    expect(await applications('hr')).toEqual([]);
    expect(await applications('headHr')).toEqual([]);
  });

  it('keeps the mention made before the close for a cut Team Lead', async () => {
    await post(['lead'], MONDAY);
    await setStage(open.id, 'WITHDRAWN', 4, CLOSED_AT);
    expect(await applications('lead')).toEqual([open.id]);
  });

  it('hides from a cut Team Lead a mention added after the close and does not count it', async () => {
    const before = await post(['owner'], MONDAY);
    await setStage(open.id, 'WITHDRAWN', 4, CLOSED_AT);
    const after = await post(['owner'], AFTER_CLOSE);
    await insertMention(before.id, 'lead', AFTER_CLOSE);
    await insertMention(after.id, 'lead', AFTER_CLOSE);
    expect(await tasks('lead')).toEqual({ items: [], total: 0 });
    expect(await applications('owner')).toEqual([open.id]);
    await setStage(open.id, 'PROBATION_PASSED', 8, CLOSED_AT);
    expect(await applications('lead')).toEqual([open.id]);
  });

  it('does not show a cut Team Lead that a mention was removed after the close', async () => {
    const comment = await post(['lead', 'owner'], MONDAY);
    await setStage(open.id, 'WITHDRAWN', 4, CLOSED_AT);
    await updateComment(as('author', AFTER_CLOSE), comment.id, {
      expectedVersion: comment.version!,
      body: 'Секретний текст коментаря',
      mentionIds: [],
    });
    expect(await applications('lead')).toEqual([open.id]);
    expect(await applications('owner')).toEqual([]);
  });

  it('keeps the date of the visible mention for a cut Team Lead', async () => {
    await post(['lead'], MONDAY);
    await setStage(open.id, 'WITHDRAWN', 4, CLOSED_AT);
    const after = await post(['owner'], AFTER_CLOSE);
    await insertMention(after.id, 'lead', AFTER_CLOSE);
    expect((await tasks('lead')).items.map((item) => item.at)).toEqual([
      MONDAY,
    ]);
  });

  it.each([
    [
      'deleted',
      () => db.admin`update app.candidate set deleted_at = now(),
        deleted_by = ${users.author.id}, delete_reason = 'test'
        where id = ${open.candidateId}`,
    ],
    [
      'merged',
      () => db.admin`update app.candidate
        set merged_into_id = ${second.candidateId} where id = ${open.candidateId}`,
    ],
  ])('goes for a %s candidate', async (_name, hide) => {
    await post(['lead', 'owner', 'admin'], MONDAY);
    await hide();
    for (const actor of ['lead', 'owner'] as const)
      expect(await tasks(actor)).toEqual({ items: [], total: 0 });
    expect(await applications('admin')).toEqual([]);
  });

  it('stays only for Admin when the candidate belongs to another vertical', async () => {
    await post(['lead', 'owner', 'admin'], MONDAY);
    await db.admin`update app.application set stage = 'WITHDRAWN',
      closed_at = ${CLOSED_AT} where candidate_id = ${open.candidateId}`;
    await db.admin`update app.candidate set vertical_id = ${otherVertical}
      where id = ${open.candidateId}`;
    expect(await applications('lead')).toEqual([]);
    expect(await applications('owner')).toEqual([]);
    expect(await applications('admin')).toEqual([open.id]);
  });
});
