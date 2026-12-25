import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import type { BuiltinRole } from '../../server/authz/types';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { seedDemo } from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { fixedClock } from '../../server/domain/clock';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../server/http/errors';
import { getCandidateHistory } from '../../server/services/candidate-card';
import {
  createComment,
  deleteComment,
  listComments,
  updateComment,
} from '../../server/services/comment';
import { listVacancyHistoryPage } from '../../server/services/vacancy-history';
import { candidateContextFactory } from './candidate-context';
import { createTemporaryDatabase } from './temporary-database';

interface App {
  id: string;
  candidateId: string;
  vacancyId: string;
  verticalId: string;
}
interface User {
  id: string;
  roles: { role: BuiltinRole; verticalId: string | null }[];
}

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let context: ReturnType<typeof candidateContextFactory>;
let open: App;
let closed: App;
let crowded: App;
let otherVertical: string;
let users: Record<Actor, User>;

const ACTORS = [
  'admin',
  'head',
  'owner',
  'sourcer',
  'recruiter',
  'headHr',
  'hr',
  'lead',
  'otherLead',
  'finance',
] as const;
type Actor = (typeof ACTORS)[number];

const ROLE_OF: Record<Actor, BuiltinRole> = {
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
};
const GLOBAL: readonly BuiltinRole[] = ['ADMIN', 'FINANCE'];

async function addUser(
  role: BuiltinRole,
  verticalId: string | null,
): Promise<User> {
  const id = randomUUID();
  await db.admin`insert into app.app_user
    (id, auth_user_id, email, full_name, activated_at)
    values (${id}, ${randomUUID()}, ${`${id}@fixture.test`}, ${`Користувач ${role}`}, now())`;
  await db.admin`insert into app.user_role (user_id, role, vertical_id)
    values (${id}, ${role}, ${verticalId})`;
  return { id, roles: [{ role, verticalId }] };
}

const scopedTo = (role: BuiltinRole, verticalId: string) =>
  GLOBAL.includes(role) ? null : verticalId;

let tick = 0;
const nextTime = () => {
  tick += 1;
  return new Date(Date.parse(FIXED_CLOCK_ISO) + tick * 120_000);
};

const as = (user: User, at: Date = nextTime()) => ({
  ...context('unused@demo', { as: user.id, roles: user.roles }),
  clock: fixedClock(at),
});

const post = (user: User, app: App, body: string, key = randomUUID()) =>
  createComment(as(user), app.id, { body }, key);

const list = async (user: User, app: App) =>
  (await listComments(as(user), app.id, undefined)).items;

const bodies = async (user: User, app: App) =>
  (await list(user, app)).map((item) => item.body);

async function pick(
  stage: string,
  except: string[] = [],
  verticalId: string | null = null,
): Promise<App> {
  const rows = await db.admin<App[]>`
    select a.id, a.candidate_id as "candidateId", a.vacancy_id as "vacancyId",
      a.vertical_id as "verticalId"
    from app.application a join app.candidate c on c.id = a.candidate_id
    where a.stage = ${stage} and a.deleted_at is null and c.deleted_at is null
      and c.vertical_id = a.vertical_id and a.id <> all(${except}::uuid[])
      and (${verticalId}::uuid is null or a.vertical_id = ${verticalId}::uuid)
    order by a.id limit 1`;
  if (!rows[0]) throw new Error(`No demo application at ${stage}`);
  return rows[0];
}

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  context = candidateContextFactory(() => db.runtime);
  open = await pick('OFFER');
  closed = await pick('PROBATION_FAILED');
  crowded = await pick('IN_WORK', [], open.verticalId);
  const [vertical] = await db.admin<{ id: string }[]>`
    select id from app.vertical where id <> ${open.verticalId} order by id limit 1`;
  otherVertical = vertical!.id;
  await db.admin`delete from app.comment_mention`;
  await db.admin`delete from app.comment_revision`;
  await db.admin`delete from app.comment`;
  const made = {} as Record<Actor, User>;
  for (const actor of ACTORS)
    made[actor] = await addUser(
      ROLE_OF[actor],
      scopedTo(ROLE_OF[actor], open.verticalId),
    );
  users = made;
  for (const app of [open, closed, crowded])
    await db.admin`update app.application set owner_id = ${users.owner.id},
      sourcer_id = ${users.sourcer.id}, team_lead_id = ${users.lead.id}
      where id = ${app.id}`;
}, 300_000);
afterAll(() => db.drop());

const readers: readonly Actor[] = [
  'admin',
  'head',
  'owner',
  'sourcer',
  'headHr',
  'hr',
  'lead',
];
const strangers: readonly Actor[] = ['recruiter', 'otherLead', 'finance'];

describe('comment commands by role [CAND-04, D178]', () => {
  it.each(readers)('lets %s read, write, edit and delete', async (actor) => {
    const user = users[actor];
    const created = await post(user, open, `від ${actor}`);
    expect(created).toMatchObject({
      body: `від ${actor}`,
      author: { userId: user.id, role: ROLE_OF[actor], active: true },
      deleted: false,
      edited: false,
      canEdit: true,
      canDelete: true,
      version: 1,
    });
    expect(await bodies(user, open)).toContain(`від ${actor}`);
    const edited = await updateComment(as(user), created.id, {
      expectedVersion: 1,
      body: 'змінено',
    });
    expect(edited).toMatchObject({ body: 'змінено', edited: true, version: 2 });
    const gone = await deleteComment(as(user), created.id, 2);
    expect(gone).toEqual({
      ...gone,
      body: null,
      deleted: true,
      edited: false,
      mentions: [],
      canEdit: false,
      canDelete: false,
    });
    expect(gone.version).toBeUndefined();
  });

  it.each(strangers)('answers 404 to %s', async (actor) => {
    const target = await post(users.owner, open, 'чужий');
    const user = users[actor];
    await expect(list(user, open)).rejects.toThrow(NotFoundError);
    await expect(post(user, open, 'ні')).rejects.toThrow(NotFoundError);
    await expect(
      updateComment(as(user), target.id, { expectedVersion: 1, body: 'ні' }),
    ).rejects.toThrow(NotFoundError);
    await expect(deleteComment(as(user), target.id, 1)).rejects.toThrow(
      NotFoundError,
    );
  });

  it.each(ACTORS.filter((actor) => !GLOBAL.includes(ROLE_OF[actor])))(
    'answers 404 to %s of another vertical, the author included',
    async (actor) => {
      const target = await post(users.owner, open, 'вертикаль');
      const moved = {
        id: users[actor].id,
        roles: [{ role: ROLE_OF[actor], verticalId: otherVertical }],
      };
      await db.admin`update app.user_role set vertical_id = ${otherVertical}
        where user_id = ${moved.id}`;
      try {
        await expect(list(moved, open)).rejects.toThrow(NotFoundError);
        await expect(post(moved, open, 'ні')).rejects.toThrow(NotFoundError);
        await expect(deleteComment(as(moved), target.id, 1)).rejects.toThrow(
          NotFoundError,
        );
      } finally {
        await db.admin`update app.user_role set vertical_id = ${open.verticalId}
          where user_id = ${moved.id}`;
      }
    },
  );

  it.each(['headHr', 'hr', 'lead'] as const)(
    'answers 404 to %s before the stage opens the application',
    async (actor) => {
      await db.admin`update app.application set max_stage_reached = 2
        where id = ${crowded.id}`;
      await expect(list(users[actor], crowded)).rejects.toThrow(NotFoundError);
      await expect(post(users[actor], crowded, 'ні')).rejects.toThrow(
        NotFoundError,
      );
    },
  );

  it.each(readers)('never lets %s edit another’s comment', async (actor) => {
    const author = actor === 'owner' ? users.sourcer : users.owner;
    const target = await post(author, open, 'не твій');
    await expect(
      updateComment(as(users[actor]), target.id, {
        expectedVersion: 1,
        body: 'інший',
      }),
    ).rejects.toThrow(ForbiddenError);
  });

  it.each(readers)('limits deleting another’s comment: %s', async (actor) => {
    const author = actor === 'owner' ? users.sourcer : users.owner;
    const target = await post(author, open, 'видалення');
    const seen = (await list(users[actor], open)).find(
      (item) => item.id === target.id,
    )!;
    const may = actor === 'admin' || actor === 'head';
    expect(seen.canDelete).toBe(may);
    expect(seen.canEdit).toBe(false);
    expect(seen.version).toBe(may ? 1 : undefined);
    const attempt = deleteComment(as(users[actor]), target.id, 1);
    if (may) expect((await attempt).deleted).toBe(true);
    else await expect(attempt).rejects.toThrow(ForbiddenError);
  });

  it('refuses a stale version and an already deleted comment', async () => {
    const target = await post(users.owner, open, 'v1');
    await updateComment(as(users.owner), target.id, {
      expectedVersion: 1,
      body: 'v2',
    });
    const stale = { code: 'STALE_STATE' };
    await expect(
      updateComment(as(users.owner), target.id, {
        expectedVersion: 1,
        body: 'v3',
      }),
    ).rejects.toMatchObject(stale);
    await expect(
      deleteComment(as(users.owner), target.id, 1),
    ).rejects.toMatchObject(stale);
    await deleteComment(as(users.owner), target.id, 2);
    await expect(
      deleteComment(as(users.owner), target.id, 3),
    ).rejects.toMatchObject(stale);
    await expect(
      updateComment(as(users.owner), target.id, {
        expectedVersion: 3,
        body: 'v4',
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it('writes nothing for an unchanged text', async () => {
    const target = await post(users.owner, open, 'той самий');
    const same = await updateComment(as(users.owner), target.id, {
      expectedVersion: 1,
      body: 'той самий',
    });
    expect(same).toMatchObject({ version: 1, edited: false });
  });

  it('replays one idempotency key and refuses it for another body', async () => {
    const key = randomUUID();
    const [first, second] = await Promise.all([
      post(users.owner, open, 'один раз', key),
      post(users.owner, open, 'один раз', key),
    ]);
    expect(second.id).toBe(first.id);
    expect(
      (await bodies(users.owner, open)).filter((body) => body === 'один раз'),
    ).toHaveLength(1);
    await expect(post(users.owner, open, 'інше', key)).rejects.toMatchObject({
      code: 'IDEMPOTENCY_KEY_REUSED',
    });
  });

  it.each([
    [1, 'not_reader'],
    [11, 'too_many'],
  ])('rejects %i mentions with %s and saves nothing', async (count, code) => {
    const mentionIds = Array.from({ length: count }, () => randomUUID());
    const before = await bodies(users.owner, open);
    const expected = { errors: [{ path: 'body.mentionIds', code }] };
    await expect(
      createComment(
        as(users.owner),
        open.id,
        { body: 'згадка', mentionIds },
        randomUUID(),
      ),
    ).rejects.toMatchObject(expected);
    const target = await post(users.owner, open, 'без згадки');
    await expect(
      updateComment(as(users.owner), target.id, {
        expectedVersion: 1,
        body: 'згадка',
        mentionIds,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    await deleteComment(as(users.owner), target.id, 1);
    expect(
      (await bodies(users.owner, open)).filter((body) => body !== null),
    ).toEqual(before.filter((body) => body !== null));
  });

  it('marks a deactivated author', async () => {
    const author = await addUser('RECRUITER', open.verticalId);
    await db.admin`update app.application set sourcer_id = ${author.id}
      where id = ${open.id}`;
    const target = await post(author, open, 'пішов');
    await db.admin`update app.app_user set is_active = false,
      deactivated_at = now() where id = ${author.id}`;
    await db.admin`update app.application set sourcer_id = ${users.sourcer.id}
      where id = ${open.id}`;
    const seen = (await list(users.owner, open)).find(
      (item) => item.id === target.id,
    )!;
    expect(seen.author.active).toBe(false);
    await expect(post(author, open, 'ще')).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it('stays out of the candidate and vacancy history', async () => {
    const target = await post(users.owner, open, 'без історії');
    await updateComment(as(users.owner), target.id, {
      expectedVersion: 1,
      body: 'без історії 2',
    });
    await deleteComment(as(users.owner), target.id, 2);
    const [events] = await db.admin<{ n: number }[]>`
      select count(*)::int as n from app.entity_event where subject_id = ${target.id}`;
    expect(events!.n).toBe(3);
    const [history, vacancyHistory] = [
      await getCandidateHistory(as(users.owner), open.candidateId, {
        filter: 'all',
      }),
      await listVacancyHistoryPage(as(users.head), open.vacancyId, {}),
    ];
    expect(JSON.stringify([history, vacancyHistory])).not.toContain('comment.');
  });
});

describe('hidden candidates [CAND-04, ADR-027 §13]', () => {
  it.each([
    [
      'deleted',
      () => db.admin`update app.candidate set deleted_at = now(),
        deleted_by = ${users.owner.id}, delete_reason = 'test'
        where id = ${open.candidateId}`,
      () => db.admin`update app.candidate set deleted_at = null,
        deleted_by = null, delete_reason = null where id = ${open.candidateId}`,
    ],
    [
      'merged',
      () => db.admin`update app.candidate
        set merged_into_id = ${closed.candidateId} where id = ${open.candidateId}`,
      () => db.admin`update app.candidate set merged_into_id = null
        where id = ${open.candidateId}`,
    ],
  ])('answers 404 for a %s candidate', async (_name, hide, show) => {
    const target = await post(users.owner, open, 'схований');
    await hide();
    try {
      for (const actor of readers) {
        const user = users[actor];
        await expect(list(user, open)).rejects.toThrow(NotFoundError);
        await expect(post(user, open, 'ні')).rejects.toThrow(NotFoundError);
        await expect(deleteComment(as(user), target.id, 1)).rejects.toThrow(
          NotFoundError,
        );
      }
    } finally {
      await show();
    }
  });
});

describe('Team Lead of a closed application [D225, D235]', () => {
  it('sees list, revision and «edited» as at the close, plus his own', async () => {
    const closedAt = new Date('2027-03-01T10:00:00Z');
    const at = (minutes: number) =>
      new Date(closedAt.getTime() + minutes * 60_000);
    const write = (user: User, body: string, when: Date) =>
      createComment(as(user, when), closed.id, { body }, randomUUID());
    const early = await write(users.owner, 'до закриття', at(-60));
    await db.admin`update app.application set closed_at = ${closedAt.toISOString()}
      where id = ${closed.id}`;
    await updateComment(as(users.owner, at(10)), early.id, {
      expectedVersion: 1,
      body: 'після закриття',
    });
    await db.admin`insert into app.comment_mention (comment_id, user_id, added_at)
      values (${early.id}, ${users.sourcer.id}, ${at(10).toISOString()})`;
    await write(users.owner, 'нове', at(20));
    const own = await write(users.lead, 'моє', at(30));

    const lead = await list(users.lead, closed);
    expect(lead.map((item) => item.body)).toEqual(['моє', 'до закриття']);
    expect(lead[1]).toMatchObject({
      edited: false,
      mentions: [],
      canEdit: false,
      canDelete: false,
    });
    expect(lead[1]!.version).toBeUndefined();
    expect(lead[0]).toMatchObject({ canEdit: true, version: 1 });

    const full = await list(users.owner, closed);
    expect(full.map((item) => item.body)).toEqual([
      'моє',
      'нове',
      'після закриття',
    ]);
    expect(full[2]).toMatchObject({
      edited: true,
      mentions: [{ userId: users.sourcer.id }],
    });
    expect(
      (
        await updateComment(as(users.lead, at(40)), own.id, {
          expectedVersion: 1,
          body: 'моє змінене',
        })
      ).body,
    ).toBe('моє змінене');
    await expect(
      updateComment(as(users.lead, at(50)), full[1]!.id, {
        expectedVersion: 1,
        body: 'ні',
      }),
    ).rejects.toThrow(NotFoundError);

    await deleteComment(as(users.owner, at(60)), early.id, 2);
    const marker = (await list(users.lead, closed)).at(-1)!;
    expect(marker).toMatchObject({
      id: early.id,
      createdAt: at(-60).toISOString(),
      body: null,
      deleted: true,
      edited: false,
      mentions: [],
      canEdit: false,
      canDelete: false,
    });
    expect(marker.version).toBeUndefined();
  });

  it('flags the closed-application hint only for a reader who is not cut', async () => {
    const [early] = await db.admin<App[]>`
      select a.id, a.candidate_id as "candidateId", a.vacancy_id as "vacancyId",
        a.vertical_id as "verticalId"
      from app.application a join app.candidate c on c.id = a.candidate_id
      where a.stage in ('REJECTED', 'WITHDRAWN') and a.max_stage_reached < 3
        and a.deleted_at is null and c.deleted_at is null
        and c.vertical_id = a.vertical_id
      order by a.id limit 1`;
    const notice = async (user: User, app: App) =>
      (await listComments(as(user), app.id, undefined)).closedNotice;
    expect(await notice(users.owner, closed)).toBe(true);
    expect(await notice(users.lead, closed)).toBe(false);
    expect(await notice(users.owner, open)).toBe(false);
    expect(await notice(users.admin, early!)).toBe(false);
  });

  it('stamps a comment that waited for a close after that close', async () => {
    let time = nextTime();
    const ctx = { ...as(users.owner), clock: { now: () => time } };
    let pending: ReturnType<typeof createComment> | undefined;
    await db.admin.begin(async (tx) => {
      await tx`select 1 from app.application where id = ${open.id} for update`;
      pending = createComment(ctx, open.id, { body: 'чекав' }, randomUUID());
      await new Promise((done) => setTimeout(done, 500));
      time = nextTime();
    });
    const committedAfter = time;
    expect((await pending!).createdAt).toBe(committedAfter.toISOString());
  });
});

describe('paging [ADR-027 §9]', () => {
  it('pages 30 at a time, newest first, with a cursor bound to the application', async () => {
    for (let index = 0; index < 65; index += 1) {
      const id = randomUUID();
      const at = new Date(
        Date.parse('2027-01-01T00:00:00Z') + Math.floor(index / 2) * 1000,
      ).toISOString();
      await db.admin`insert into app.comment
        (id, application_id, author_id, created_at)
        values (${id}, ${crowded.id}, ${users.owner.id}, ${at})`;
      await db.admin`insert into app.comment_revision
        (comment_id, revision_no, body, written_at)
        values (${id}, 1, ${`n${index}`}, ${at})`;
    }
    const seen: string[] = [];
    const sizes: number[] = [];
    let cursor: string | undefined;
    do {
      const page = await listComments(as(users.owner), crowded.id, cursor);
      sizes.push(page.items.length);
      seen.push(...page.items.map((item) => item.body!));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(sizes).toEqual([30, 30, 5]);
    expect(new Set(seen).size).toBe(65);
    expect(seen[0]).toBe('n64');
    const first = await listComments(as(users.owner), crowded.id, undefined);
    await expect(
      listComments(as(users.owner), open.id, first.nextCursor!),
    ).rejects.toMatchObject({
      errors: [{ path: 'query.cursor', code: 'custom' }],
    });
  });
});
