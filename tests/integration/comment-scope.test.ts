import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commentScopes } from '../../server/authz/comment-scope';
import { buildAuthContext } from '../../server/authz/context';
import { privateNoteScopes } from '../../server/authz/private-note-scope';
import type { BuiltinRole, UserId } from '../../server/authz/types';
import {
  application,
  candidate,
  comment,
  commentMention,
  commentRevision,
  entityEvent,
  privateNote,
} from '../../server/db/schema';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { seedDemo } from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { createTemporaryDatabase } from './temporary-database';

interface App {
  id: string;
  candidateId: string;
  verticalId: string;
  ownerId: string;
  sourcerId: string;
  teamLeadId: string;
}
type Role = readonly [BuiltinRole, string | null];

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let orm: ReturnType<typeof drizzle>;
let closed: App;
let open: App;
let early: App;
let otherVertical: string;

const at = (day: number) => new Date(Date.UTC(2026, 10, day, 10)).toISOString();
const CLOSE = 10;

async function addComment(
  app: App,
  authorId: string,
  body: string,
  day: number,
  extra: { edit?: string; deleted?: boolean; mention?: string } = {},
) {
  const id = randomUUID();
  await db.admin`insert into app.comment
    (id, application_id, author_id, created_at, deleted_at, deleted_by)
    values (${id}, ${app.id}, ${authorId}, ${at(day)},
      ${extra.deleted ? at(CLOSE + 2) : null}, ${extra.deleted ? authorId : null})`;
  await db.admin`insert into app.comment_revision
    (comment_id, revision_no, body, written_at) values (${id}, 1, ${body}, ${at(day)})`;
  if (extra.edit) {
    await db.admin`insert into app.comment_revision
      (comment_id, revision_no, body, written_at)
      values (${id}, 2, ${extra.edit}, ${at(CLOSE + 1)})`;
    await db.admin`insert into app.comment_mention (comment_id, user_id, added_at)
      values (${id}, ${app.sourcerId}, ${at(CLOSE + 1)})`;
  }
  if (extra.mention)
    await db.admin`insert into app.comment_mention (comment_id, user_id, added_at)
      values (${id}, ${extra.mention}, ${at(day)})`;
  await db.admin`insert into app.entity_event
    (occurred_at, actor_id, actor_kind, type, application_id, candidate_id,
      subject_type, subject_id, payload)
    values (${at(day)}, ${authorId}, 'USER', 'comment.added', ${app.id},
      ${app.candidateId}, 'comment', ${id}, ${db.admin.json({ v: 1, commentId: id })})`;
}

async function find(where: string): Promise<App> {
  const [row] = await db.admin.unsafe<App[]>(
    `select a.id, a.candidate_id as "candidateId", a.vertical_id as "verticalId",
      a.owner_id as "ownerId", a.sourcer_id as "sourcerId",
      a.team_lead_id as "teamLeadId"
    from app.application a join app.candidate c on c.id = a.candidate_id
    where a.deleted_at is null and c.deleted_at is null
      and c.vertical_id = a.vertical_id and ${where}
    order by a.id limit 1`,
  );
  if (!row) throw new Error(`No demo application: ${where}`);
  return row;
}

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  orm = drizzle(db.runtime);
  closed = await find(
    `a.stage = 'PROBATION_FAILED' and a.team_lead_id is not null`,
  );
  open = await find(
    `a.stage = 'OFFER' and a.team_lead_id is not null and a.id <> '${closed.id}'`,
  );
  early = await find(`a.stage = 'IN_WORK'`);
  const [vertical] = await db.admin<
    { id: string }[]
  >`select id from app.vertical
    where id <> ${closed.verticalId} order by id limit 1`;
  otherVertical = vertical!.id;
  await db.admin`update app.application set closed_at = ${at(CLOSE)}
    where id = ${closed.id}`;
  await db.admin`delete from app.comment_mention`;
  await db.admin`delete from app.comment_revision`;
  await db.admin`delete from app.comment`;
  for (const app of [closed, open]) {
    await addComment(app, app.ownerId, 'before', 1, {
      edit: 'edited after',
      mention: app.teamLeadId,
    });
    await addComment(app, app.ownerId, 'deleted', 2, { deleted: true });
    await addComment(app, app.teamLeadId, 'lead deleted', 3, {
      deleted: true,
    });
    await addComment(app, app.ownerId, 'at close', CLOSE);
    await addComment(app, app.ownerId, 'after', CLOSE + 3);
    await addComment(app, app.teamLeadId, 'lead own', CLOSE + 4);
  }
  await addComment(early, early.ownerId, 'early', 1);
}, 300_000);
afterAll(() => db.drop());

const context = (userId: string, ...roles: Role[]) =>
  buildAuthContext({
    userId: userId as UserId,
    roles: roles.map(([role, verticalId]) => ({ role, verticalId })),
    aal: 'aal2',
    timezone: 'Europe/Kyiv',
  });

async function read(ctx: ReturnType<typeof context>, app: App) {
  const scopes = commentScopes(ctx);
  const bodies = await orm.execute<{
    body: string | null;
    created: string;
    mentions: number;
  }>(sql`select r.body, ${comment.createdAt} as created,
      (select count(*)::int from ${commentMention}
        where ${commentMention.commentId} = ${comment.id} and ${scopes.mention}) as mentions
    from ${comment}
    join ${application} on ${application.id} = ${comment.applicationId}
    left join lateral (select ${commentRevision.body} from ${commentRevision}
      where ${commentRevision.commentId} = ${comment.id} and ${scopes.revision}
      order by ${commentRevision.revisionNo} desc limit 1) r on true
    where ${comment.applicationId} = ${app.id} and ${scopes.application}
      and ${scopes.comment}
    order by ${comment.createdAt}`);
  const events = await orm.execute<{ n: number }>(sql`select count(*)::int as n
    from ${entityEvent}
    join ${application} on ${application.id} = ${entityEvent.applicationId}
    where ${entityEvent.applicationId} = ${app.id}
      and ${entityEvent.type} = 'comment.added'
      and ${entityEvent.subjectId} in (select ${comment.id}::text from ${comment})
      and ${scopes.application} and ${scopes.event}`);
  const deletes = await orm.execute(sql`select 1 from ${application}
    where ${application.id} = ${app.id} and ${scopes.application}
      and ${scopes.deleteAny}`);
  return {
    bodies: [...bodies].map((row) => row.body),
    mentions: [...bodies].reduce((sum, row) => sum + row.mentions, 0),
    events: events[0]!.n,
    deleteAny: deletes.length === 1,
  };
}

const FULL = {
  bodies: ['edited after', null, null, 'at close', 'after', 'lead own'],
  mentions: 2,
  events: 6,
};
const CUT = {
  bodies: ['before', null, null, 'at close', 'lead own'],
  mentions: 1,
  events: 5,
};
const NONE = { bodies: [], mentions: 0, events: 0, deleteAny: false };

type Actor = readonly [
  name: string,
  role: BuiltinRole,
  user: (app: App) => string,
];
const stranger = () => randomUUID();
const owner = (app: App) => app.ownerId;
const sourcer = (app: App) => app.sourcerId;
const lead = (app: App) => app.teamLeadId;

const actors: readonly Actor[] = [
  ['head recruiter', 'HEAD_RECRUITER', stranger],
  ['owner', 'RECRUITER', owner],
  ['sourcer', 'RECRUITER', sourcer],
  ['other recruiter', 'RECRUITER', stranger],
  ['head of HR', 'HEAD_HR', stranger],
  ['HR', 'HR', stranger],
  ['team lead', 'TEAM_LEAD', lead],
  ['other team lead', 'TEAM_LEAD', stranger],
];
const outsiders = new Set(['other recruiter', 'other team lead']);
const deleters = new Set(['head recruiter']);

describe('comment read scope: role × vertical [CAND-04, D225, D227, D235]', () => {
  it.each(actors)('%s of the vertical', async (name, role, user) => {
    for (const app of [closed, open]) {
      const seen = await read(context(user(app), [role, app.verticalId]), app);
      const full = app === open ? FULL : name === 'team lead' ? CUT : FULL;
      expect(seen).toEqual(
        outsiders.has(name) ? NONE : { ...full, deleteAny: deleters.has(name) },
      );
    }
  });

  it.each(actors)('%s of another vertical', async (_name, role, user) => {
    for (const app of [closed, open])
      expect(
        await read(context(user(app), [role, otherVertical]), app),
      ).toEqual(NONE);
  });

  it('gives Admin everything and Finance nothing', async () => {
    for (const app of [closed, open]) {
      expect(await read(context(stranger(), ['ADMIN', null]), app)).toEqual({
        ...FULL,
        deleteAny: true,
      });
      expect(await read(context(owner(app), ['FINANCE', null]), app)).toEqual(
        NONE,
      );
    }
  });

  it('cuts only when the Team Lead role is the only way to read', async () => {
    for (const role of ['HEAD_RECRUITER', 'HR', 'HEAD_HR'] as const)
      expect(
        (
          await read(
            context(
              closed.teamLeadId,
              ['TEAM_LEAD', closed.verticalId],
              [role, closed.verticalId],
            ),
            closed,
          )
        ).bodies,
      ).toEqual(FULL.bodies);
    expect(
      (
        await read(
          context(
            closed.teamLeadId,
            ['TEAM_LEAD', closed.verticalId],
            ['HEAD_RECRUITER', otherVertical],
          ),
          closed,
        )
      ).bodies,
    ).toEqual(CUT.bodies);
  });

  it('opens comments to HR and the Team Lead only from their stage', async () => {
    for (const role of ['HR', 'HEAD_HR', 'TEAM_LEAD'] as const)
      expect(
        await read(
          context(early.teamLeadId ?? stranger(), [role, early.verticalId]),
          early,
        ),
      ).toEqual(NONE);
    expect(
      (
        await read(
          context(early.ownerId, ['RECRUITER', early.verticalId]),
          early,
        )
      ).bodies,
    ).toEqual(['early']);
  });

  it.each([
    [
      'deleted candidate',
      () => db.admin`update app.candidate
        set deleted_at = now(), deleted_by = ${open.ownerId}, delete_reason = 'test'
        where id = ${open.candidateId}`,
      () => db.admin`update app.candidate
        set deleted_at = null, deleted_by = null, delete_reason = null
        where id = ${open.candidateId}`,
    ],
    [
      'merged candidate',
      () => db.admin`update app.candidate set merged_into_id = ${closed.candidateId}
        where id = ${open.candidateId}`,
      () => db.admin`update app.candidate set merged_into_id = null
        where id = ${open.candidateId}`,
    ],
    [
      'deleted application',
      () => db.admin`update app.application
        set deleted_at = now(), deleted_by = ${open.ownerId}, delete_reason = 'test'
        where id = ${open.id}`,
      () => db.admin`update app.application
        set deleted_at = null, deleted_by = null, delete_reason = null
        where id = ${open.id}`,
    ],
  ])('hides everything of a %s from every role', async (_name, hide, show) => {
    const readers = [
      context(stranger(), ['ADMIN', null]),
      ...actors.map(([, role, user]) =>
        context(user(open), [role, open.verticalId]),
      ),
    ];
    await hide();
    try {
      for (const reader of readers)
        expect(await read(reader, open)).toEqual(NONE);
    } finally {
      await show();
    }
    expect((await read(readers[0]!, open)).bodies).toEqual(FULL.bodies);
  });

  it('lets deletion win over the cut for the cut Team Lead, a full reader and the author', async () => {
    for (const [userId, role] of [
      [closed.teamLeadId, 'TEAM_LEAD'],
      [randomUUID(), 'HEAD_RECRUITER'],
      [closed.ownerId, 'RECRUITER'],
    ] as const) {
      const { bodies } = await read(
        context(userId, [role, closed.verticalId]),
        closed,
      );
      expect(bodies.slice(1, 3)).toEqual([null, null]);
      expect(bodies).not.toContain('deleted');
      expect(bodies).not.toContain('lead deleted');
    }
  });
});

describe('private note scope [CAND-07, D56, D192]', () => {
  const visible = async (ctx: ReturnType<typeof context>) => {
    const scopes = privateNoteScopes(ctx);
    const rows = await orm.execute<{
      body: string;
    }>(sql`select ${privateNote.body} as body from ${privateNote}
      join ${candidate} on ${candidate.id} = ${privateNote.candidateId}
      where ${privateNote.candidateId} = ${closed.candidateId}
        and ${scopes.candidate} and ${scopes.note}`);
    return [...rows].map((row) => row.body);
  };

  beforeAll(async () => {
    await db.admin`insert into app.private_note (candidate_id, author_id, body)
      values (${closed.candidateId}, ${closed.ownerId}, 'mine')`;
    await db.admin`insert into app.private_note
      (candidate_id, author_id, body, deleted_at)
      values (${closed.candidateId}, ${closed.ownerId}, 'removed', now())`;
  });

  it('shows a note to its author on a card he can open', async () => {
    expect(
      await visible(context(closed.ownerId, ['RECRUITER', closed.verticalId])),
    ).toEqual(['mine']);
  });

  it.each([
    'ADMIN',
    'HEAD_RECRUITER',
    'HEAD_HR',
    'HR',
    'TEAM_LEAD',
    'FINANCE',
  ] as const)('hides it from another %s', async (role) => {
    const global = role === 'ADMIN' || role === 'FINANCE';
    expect(
      await visible(
        context(closed.teamLeadId, [role, global ? null : closed.verticalId]),
      ),
    ).toEqual([]);
  });

  it('hides it from the author without access to the card', async () => {
    expect(
      await visible(context(closed.ownerId, ['RECRUITER', otherVertical])),
    ).toEqual([]);
    expect(await visible(context(closed.ownerId, ['FINANCE', null]))).toEqual(
      [],
    );
  });
});
