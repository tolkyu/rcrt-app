import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { getTableColumns } from 'drizzle-orm';
import type { ParameterOrJSON } from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  COMMENT_BODY_MAX,
  PRIVATE_NOTE_BODY_MAX,
} from '../../lib/comment-options';
import { migrateDatabase } from '../../server/db/migrate';
import * as schema from '../../server/db/schema';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import {
  DEMO_COMMENTS,
  DEMO_PRIVATE_NOTES,
} from '../../server/db/seed/comments';
import { seedDemo } from '../../server/db/seed/index';
import { seedPerf } from '../../server/db/seed/perf';
import { PERF_COMMENTS } from '../../server/db/seed/perf-comments';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { COMMENTS_ROLLBACK } from '../support/comments-rollback';
import { createTemporaryDatabase } from './temporary-database';

const MIGRATION_TAG = '0045_comments';
const TABLES = [
  'comment',
  'comment_mention',
  'comment_revision',
  'private_note',
];
const BODIES = [
  ...DEMO_COMMENTS.flatMap((c) => [
    c.body,
    ...(c.edited ? [c.edited.body] : []),
  ]),
  ...DEMO_PRIVATE_NOTES.map((n) => n.body),
];

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  await seedPerf(db.source);
}, 300_000);
afterAll(() => db.drop());

const rows = async () => {
  const [row] = await db.admin`select
    (select count(*)::int from app.comment) as comments,
    (select count(*)::int from app.comment_revision) as revisions,
    (select count(*)::int from app.comment_mention) as mentions,
    (select count(*)::int from app.private_note) as notes`;
  return row as Record<'comments' | 'revisions' | 'mentions' | 'notes', number>;
};

async function target() {
  const [row] = await db.admin<
    { application_id: string; candidate_id: string; user_id: string }[]
  >`select id as application_id, candidate_id, owner_id as user_id
    from app.application order by id limit 1`;
  return row!;
}

async function newComment() {
  const { application_id, user_id } = await target();
  const id = randomUUID();
  await db.runtime`insert into app.comment (id, application_id, author_id, created_at)
    values (${id}, ${application_id}, ${user_id}, now())`;
  return id;
}

const revision = (
  commentId: string,
  no: number,
  body: string | null,
  purged = false,
) =>
  db.runtime`insert into app.comment_revision
    (comment_id, revision_no, body, written_at, purged_at)
    values (${commentId}, ${no}, ${body}, now(), ${purged ? new Date().toISOString() : null})`;

const note = async (body: string | null, purged = false) => {
  const { candidate_id, user_id } = await target();
  return db.runtime`insert into app.private_note (candidate_id, author_id, body, purged_at)
    values (${candidate_id}, ${user_id}, ${body}, ${purged ? new Date().toISOString() : null})
    returning id`;
};

describe('comment and private note constraints [CAND-04, CAND-07]', () => {
  it('counts the body limits in characters', async () => {
    const id = await newComment();
    await revision(id, 1, 'ї'.repeat(COMMENT_BODY_MAX));
    await note('ї'.repeat(PRIVATE_NOTE_BODY_MAX));
    for (const body of ['', 'ї'.repeat(COMMENT_BODY_MAX + 1)]) {
      await expect(revision(id, 2, body)).rejects.toMatchObject({
        constraint_name: 'comment_revision_body_chk',
      });
      await expect(note(body)).rejects.toMatchObject({
        constraint_name: 'private_note_body_chk',
      });
    }
  });

  it('keeps a body empty exactly when it is purged', async () => {
    const id = await newComment();
    await revision(id, 1, null, true);
    await note(null, true);
    await expect(revision(id, 2, null)).rejects.toMatchObject({
      constraint_name: 'comment_revision_purged_chk',
    });
    await expect(revision(id, 2, 'Текст', true)).rejects.toMatchObject({
      constraint_name: 'comment_revision_purged_chk',
    });
    await expect(note(null)).rejects.toMatchObject({
      constraint_name: 'private_note_purged_chk',
    });
    await expect(note('Текст', true)).rejects.toMatchObject({
      constraint_name: 'private_note_purged_chk',
    });
  });

  it('refuses a bad version, half a soft delete and repeated keys', async () => {
    const id = await newComment();
    const { user_id } = await target();
    await revision(id, 1, 'Текст');
    await expect(revision(id, 1, 'Інший')).rejects.toMatchObject({
      constraint_name: 'comment_revision_comment_id_revision_no_pk',
    });
    await expect(revision(id, 0, 'Інший')).rejects.toMatchObject({
      constraint_name: 'comment_revision_no_chk',
    });
    await expect(
      db.runtime`update app.comment set version = 0 where id = ${id}`,
    ).rejects.toMatchObject({ constraint_name: 'comment_version_chk' });
    await expect(
      db.runtime`update app.comment set deleted_at = now() where id = ${id}`,
    ).rejects.toMatchObject({ constraint_name: 'comment_soft_delete_chk' });
    await expect(
      db.runtime`update app.comment set deleted_by = ${user_id} where id = ${id}`,
    ).rejects.toMatchObject({ constraint_name: 'comment_soft_delete_chk' });
    await db.runtime`update app.comment
      set deleted_at = now(), deleted_by = ${user_id}, version = 2 where id = ${id}`;
    const mention = () =>
      db.runtime`insert into app.comment_mention (comment_id, user_id, added_at)
        values (${id}, ${user_id}, now())`;
    await mention();
    await expect(mention()).rejects.toMatchObject({
      constraint_name: 'comment_mention_comment_id_user_id_pk',
    });
    const [created] = await note('Текст');
    await expect(
      db.runtime`update app.private_note set version = 0 where id = ${created!.id}`,
    ).rejects.toMatchObject({ constraint_name: 'private_note_version_chk' });
  });

  it('lets the runtime edit a note and move it on merge', async () => {
    const [created] = await note('Текст');
    const [other] = await db.admin<{ id: string }[]>`select id
      from app.candidate order by id desc limit 1`;
    await db.runtime`update app.private_note set body = 'Нова', version = 2,
      updated_at = now(), deleted_at = now(), candidate_id = ${other!.id}
      where id = ${created!.id}`;
  });

  it.each([
    'update app.comment set application_id = application_id',
    'update app.comment set author_id = author_id',
    'update app.comment set created_at = created_at',
    'update app.comment_revision set body = body',
    'update app.comment_mention set user_id = user_id',
    'update app.comment_mention set comment_id = comment_id',
    'update app.private_note set author_id = author_id',
    'update app.private_note set created_at = created_at',
    'update app.private_note set purged_at = purged_at',
    ...TABLES.flatMap((table) => [
      `delete from app.${table}`,
      `truncate app.${table} cascade`,
    ]),
  ])('denies the runtime role: %s', async (statement) => {
    await expect(db.runtime.unsafe(statement)).rejects.toMatchObject({
      code: '42501',
    });
  });

  it('marks the body columns as personal data', async () => {
    for (const [table, definition, piiColumns] of [
      [
        'comment_revision',
        schema.commentRevision,
        schema.commentRevisionPiiColumns,
      ],
      ['private_note', schema.privateNote, schema.privateNotePiiColumns],
    ] as const) {
      const marked = await db.admin<{ attname: string }[]>`select a.attname
        from pg_attribute a where a.attrelid = ${`app.${table}`}::regclass
          and col_description(a.attrelid, a.attnum) = 'pii'`;
      const columns = getTableColumns(definition);
      expect(marked.map((row) => row.attname)).toEqual(
        piiColumns.map((key) => columns[key].name),
      );
    }
  });
});

describe('comment demo seed [CAND-04, CAND-07, D56]', () => {
  it('stores the text only in the revision and the note tables', async () => {
    const columns = await db.admin<
      { table_name: string; column_name: string }[]
    >`select c.table_name, c.column_name from information_schema.columns c
      join information_schema.tables t using (table_schema, table_name)
      where c.table_schema = 'app' and t.table_type = 'BASE TABLE'
        and c.data_type in ('text', 'jsonb', 'ARRAY', 'character varying')`;
    const patterns = BODIES.map((body) => `%${body}%`);
    const found: string[] = [];
    for (const { table_name, column_name } of columns) {
      const [row] = await db.admin.unsafe(
        `select exists (select from app."${table_name}"
          where "${column_name}"::text like any($1)) as hit`,
        [patterns],
      );
      if (row!.hit) found.push(`${table_name}.${column_name}`);
    }
    expect(found.sort()).toEqual([
      'comment_revision.body',
      'private_note.body',
    ]);
  });

  it('holds no contact or salary and is written after its application', async () => {
    for (const body of BODIES)
      expect(body).not.toMatch(/\d{6,}|@[a-z0-9_]|\$|грн|usd|https?:|t\.me/i);
    const early = await db.admin`select c.id from app.comment c
      join app.application a on a.id = c.application_id
      where c.created_at < a.created_at`;
    expect(early).toEqual([]);
  });

  it('writes one added event per comment with its mentions', async () => {
    const events = await db.admin<
      { recipients: number }[]
    >`select coalesce(jsonb_array_length(e.payload->'recipientUserIds'), 0) as recipients
      from app.entity_event e join app.comment c on c.id::text = e.subject_id
      where e.type = 'comment.added' and e.application_id = c.application_id
        and e.actor_id = c.author_id and e.occurred_at = c.created_at`;
    expect(events).toHaveLength(DEMO_COMMENTS.length);
    expect(events.reduce((sum, e) => sum + e.recipients, 0)).toBe(
      DEMO_COMMENTS.reduce((sum, c) => sum + (c.mentions?.length ?? 0), 0),
    );
  });

  it('adds nothing on a second run', async () => {
    const added = () =>
      db.admin`select count(*)::int as n from app.entity_event
        where type = 'comment.added'`;
    const before = [await rows(), await added()];
    await seedDemoCandidates(db.source);
    expect([await rows(), await added()]).toEqual(before);
  });
});

interface PlanNode {
  'Node Type': string;
  'Index Name'?: string;
  'Relation Name'?: string;
  Plans?: PlanNode[];
}
const nodesOf = (node: PlanNode): PlanNode[] => [
  node,
  ...(node.Plans ?? []).flatMap(nodesOf),
];

async function explain(statement: string, params: ParameterOrJSON<never>[]) {
  const [row] = await db.runtime.unsafe(
    `explain (analyze, format json) ${statement}`,
    params,
  );
  const [result] = row!['QUERY PLAN'] as [
    { Plan: PlanNode; 'Execution Time': number },
  ];
  return { nodes: nodesOf(result.Plan), ms: result['Execution Time'] };
}

const COMMENT_PAGE = `select c.id, c.created_at, c.deleted_at, r.body, r.revision_no,
    u.full_name, m.ids
  from app.comment c
  join app.app_user u on u.id = c.author_id
  join lateral (select body, revision_no from app.comment_revision
    where comment_id = c.id and written_at <= $2
    order by revision_no desc limit 1) r on true
  left join lateral (select array_agg(user_id) as ids from app.comment_mention
    where comment_id = c.id) m on true
  where c.application_id = $1 and (c.created_at, c.id) < ($2, $3)
  order by c.created_at desc, c.id desc limit 31`;

describe('comment query plans at PERF-01 volume [CAND-04, CAND-07, PERF-02]', () => {
  const check = async (
    label: string,
    statement: string,
    params: ParameterOrJSON<never>[],
    indexes: string[],
  ) => {
    const { nodes, ms } = await explain(statement, params);
    process.stdout.write(
      `PLAN ${label} ${ms} ms: ${nodes.map((n) => [n['Node Type'], n['Index Name'] ?? n['Relation Name']].filter(Boolean).join(' ')).join(' > ')}\n`,
    );
    for (const index of indexes)
      expect(nodes.map((n) => n['Index Name'])).toContain(index);
    expect(
      nodes.filter(
        (n) =>
          n['Node Type'] === 'Seq Scan' &&
          TABLES.includes(n['Relation Name'] ?? ''),
      ),
    ).toEqual([]);
    expect(ms).toBeLessThan(20);
  };

  it('pages the comments of the busiest application', async () => {
    const [hot] = await db.admin<{ id: string; n: number }[]>`select
      application_id as id, count(*)::int as n from app.comment
      group by 1 order by 2 desc limit 1`;
    expect(hot!.n).toBeGreaterThanOrEqual(PERF_COMMENTS.hotApplication);
    await check(
      'comment page',
      COMMENT_PAGE,
      [hot!.id, '2100-01-01T00:00:00Z', 'ffffffff-ffff-ffff-ffff-ffffffffffff'],
      [
        'comment_application_idx',
        'comment_revision_comment_id_revision_no_pk',
        'comment_mention_comment_id_user_id_pk',
      ],
    );
  });

  it('finds my recent mentions', async () => {
    const [mine] = await db.admin<{ user_id: string; since: string }[]>`select
      user_id, (max(added_at) - interval '3 days')::text as since
      from app.comment_mention group by 1 order by count(*) desc, 1 limit 1`;
    await check(
      'mention task',
      `select c.application_id, max(m.added_at) from app.comment_mention m
        join app.comment c on c.id = m.comment_id and c.deleted_at is null
        where m.user_id = $1 and m.added_at >= $2 group by c.application_id`,
      [mine!.user_id, mine!.since],
      ['comment_mention_user_idx'],
    );
  });

  it('lists my notes and finds every note of a merged candidate', async () => {
    const [hot] = await db.admin<
      { candidate_id: string; author_id: string }[]
    >`select candidate_id, author_id from app.private_note
      where deleted_at is null group by 1, 2 order by count(*) desc limit 1`;
    await check(
      'private notes',
      `select id, body, version, created_at, updated_at from app.private_note
        where author_id = $1 and candidate_id = $2 and deleted_at is null
        order by created_at desc, id desc limit 50`,
      [hot!.author_id, hot!.candidate_id],
      ['private_note_author_idx'],
    );
    await check(
      'merge notes',
      'select id from app.private_note where candidate_id = $1',
      [hot!.candidate_id],
      ['private_note_candidate_idx'],
    );
  });
});

describe('migration 0045 on a filled database [CAND-04, CAND-07]', () => {
  it('rolls back and applies again without a change to the applications', async () => {
    const journal = JSON.parse(
      readFileSync(
        new URL(
          '../../server/db/migrations/meta/_journal.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ) as { entries: { tag: string; when: number }[] };
    const entry = journal.entries.find((e) => e.tag === MIGRATION_TAG)!;
    const applications = () =>
      db.admin`select count(*)::int as n from app.application`;
    const present = () => db.admin`select tablename from pg_tables
      where schemaname = 'app' and tablename = any(${TABLES}) order by 1`;
    const before = await applications();

    await db.admin.begin(async (tx) => {
      await tx.unsafe('set local role app_migrator');
      for (const statement of COMMENTS_ROLLBACK) await tx.unsafe(statement);
      await tx.unsafe('reset role');
      await tx`delete from drizzle.__drizzle_migrations where created_at >= ${entry.when}`;
    });
    expect(await present()).toHaveLength(0);
    await migrateDatabase(db.source.DATABASE_MIGRATION_URL);
    expect((await present()).map((row) => row.tablename)).toEqual(TABLES);
    expect(await applications()).toEqual(before);
  }, 120_000);
});
