import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import { mergeCandidatesSchema } from '../../lib/schemas/candidate-merge';
import type { BuiltinRole } from '../../server/authz/types';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { seedDemo } from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { fixedClock } from '../../server/domain/clock';
import { NotFoundError } from '../../server/http/errors';
import { mergeCandidates } from '../../server/services/candidate-merge';
import {
  createPrivateNote,
  deletePrivateNote,
  listPrivateNotes,
  updatePrivateNote,
} from '../../server/services/private-note';
import { candidateContextFactory } from './candidate-context';
import { createTemporaryDatabase } from './temporary-database';

interface App {
  id: string;
  candidateId: string;
  verticalId: string;
}
interface User {
  id: string;
  roles: { role: BuiltinRole; verticalId: string | null }[];
}

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let context: ReturnType<typeof candidateContextFactory>;
let open: App;
let second: App;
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

let tick = 0;
const nextTime = () => {
  tick += 1;
  return new Date(Date.parse(FIXED_CLOCK_ISO) + tick * 120_000);
};
const as = (user: User) => ({
  ...context('unused@demo', { as: user.id, roles: user.roles }),
  clock: fixedClock(nextTime()),
});

const add = (
  user: User,
  body: string,
  candidateId = open.candidateId,
  key: string = randomUUID(),
) => createPrivateNote(as(user), candidateId, { body }, key);
const bodies = async (user: User, candidateId = open.candidateId) =>
  (await listPrivateNotes(as(user), candidateId)).items.map((n) => n.body);
const edit = (user: User, id: string, expectedVersion: number, body = 'нове') =>
  updatePrivateNote(as(user), id, { expectedVersion, body });
const remove = (user: User, id: string, expectedVersion: number) =>
  deletePrivateNote(as(user), id, expectedVersion);

const stale = { code: 'STALE_STATE' };
const limit = { code: 'PRIVATE_NOTE_LIMIT' };

const fill = (user: User, candidateId: string, count: number) =>
  db.admin`insert into app.private_note (candidate_id, author_id, body)
    select ${candidateId}, ${user.id}, 'заповнення'
    from generate_series(1, ${count})`;
const liveCount = async (user: User, candidateId: string) => {
  const [row] = await db.admin<{ n: number }[]>`
    select count(*)::int as n from app.private_note
    where author_id = ${user.id} and candidate_id = ${candidateId}
      and deleted_at is null`;
  return row!.n;
};

async function pick(except: string[] = [], verticalId: string | null = null) {
  const rows = await db.admin<App[]>`
    select a.id, a.candidate_id as "candidateId", a.vertical_id as "verticalId"
    from app.application a join app.candidate c on c.id = a.candidate_id
    where a.stage = 'OFFER' and a.deleted_at is null and c.deleted_at is null
      and c.vertical_id = a.vertical_id and a.id <> all(${except}::uuid[])
      and (${verticalId}::uuid is null or a.vertical_id = ${verticalId}::uuid)
    order by a.id limit 1`;
  return rows[0];
}

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  context = candidateContextFactory(() => db.runtime);
  open = (await pick())!;
  const [other] = await db.admin<App[]>`
    select a.id, a.candidate_id as "candidateId", a.vertical_id as "verticalId"
    from app.application a join app.candidate c on c.id = a.candidate_id
    where a.stage = 'IN_WORK' and a.deleted_at is null and c.deleted_at is null
      and c.vertical_id = a.vertical_id and a.vertical_id = ${open.verticalId}
      and a.candidate_id <> ${open.candidateId}
    order by a.id limit 1`;
  second = other!;
  const [vertical] = await db.admin<{ id: string }[]>`
    select id from app.vertical where id <> ${open.verticalId} order by id limit 1`;
  otherVertical = vertical!.id;
  const made = {} as Record<Actor, User>;
  for (const actor of ACTORS)
    made[actor] = await addUser(
      ROLE_OF[actor],
      GLOBAL.includes(ROLE_OF[actor]) ? null : open.verticalId,
    );
  users = made;
  for (const app of [open, second])
    await db.admin`update app.application set owner_id = ${users.owner.id},
      sourcer_id = ${users.sourcer.id}, team_lead_id = ${users.lead.id}
      where id = ${app.id}`;
  await db.admin`update app.candidate set owner_id = ${users.owner.id},
    sourcer_id = ${users.sourcer.id}
    where id in (${open.candidateId}, ${second.candidateId})`;
}, 300_000);
afterAll(() => db.drop());
beforeEach(async () => {
  await db.admin`delete from app.private_note`;
});

describe('private notes by role [CAND-07, D56, D192]', () => {
  it.each(readers)(
    'lets %s keep notes that only the author sees',
    async (actor) => {
      const user = users[actor];
      const created = await add(user, `від ${actor}`);
      expect(created).toMatchObject({ body: `від ${actor}`, version: 1 });
      const edited = await edit(user, created.id, 1, 'змінена');
      expect(edited).toMatchObject({ body: 'змінена', version: 2 });
      expect(edited.updatedAt > created.updatedAt).toBe(true);
      expect(edited.createdAt).toBe(created.createdAt);
      expect(await bodies(user)).toEqual(['змінена']);
      for (const other of readers.filter((name) => name !== actor))
        expect(await bodies(users[other])).toEqual([]);
      await remove(user, created.id, 2);
      expect(await bodies(user)).toEqual([]);
    },
  );

  it.each(strangers)('answers 404 to %s', async (actor) => {
    const user = users[actor];
    const target = await add(users.owner, 'чужа');
    await expect(bodies(user)).rejects.toThrow(NotFoundError);
    await expect(add(user, 'ні')).rejects.toThrow(NotFoundError);
    await expect(edit(user, target.id, 1)).rejects.toThrow(NotFoundError);
    await expect(remove(user, target.id, 1)).rejects.toThrow(NotFoundError);
  });

  it.each(readers.filter((actor) => actor !== 'owner'))(
    'answers 404 to %s on another author’s note',
    async (actor) => {
      const target = await add(users.owner, 'не твоя');
      await expect(edit(users[actor], target.id, 1)).rejects.toThrow(
        NotFoundError,
      );
      await expect(remove(users[actor], target.id, 1)).rejects.toThrow(
        NotFoundError,
      );
      expect(await bodies(users.owner)).toEqual(['не твоя']);
    },
  );

  it('lists newest first and refuses a stale or deleted note', async () => {
    const first = await add(users.lead, 'перша');
    await add(users.lead, 'друга');
    expect(await bodies(users.lead)).toEqual(['друга', 'перша']);
    await edit(users.lead, first.id, 1, 'перша 2');
    await expect(edit(users.lead, first.id, 1)).rejects.toMatchObject(stale);
    await expect(remove(users.lead, first.id, 1)).rejects.toMatchObject(stale);
    await remove(users.lead, first.id, 2);
    await expect(remove(users.lead, first.id, 3)).rejects.toMatchObject(stale);
    await expect(edit(users.lead, first.id, 3)).rejects.toMatchObject(stale);
  });

  it('writes nothing for an unchanged text', async () => {
    const note = await add(users.lead, 'та сама');
    expect(await edit(users.lead, note.id, 1, 'та сама')).toEqual(note);
  });
});

describe('access lost and hidden candidates [CAND-07, D234]', () => {
  it('hides notes from an author who lost access and returns them', async () => {
    const author = await addUser('RECRUITER', open.verticalId);
    await db.admin`update app.candidate set sourcer_id = ${author.id}
      where id = ${open.candidateId}`;
    const key = randomUUID();
    const note = await add(author, 'моя', open.candidateId, key);
    await db.admin`update app.candidate set sourcer_id = ${users.sourcer.id}
      where id = ${open.candidateId}`;
    try {
      await expect(bodies(author)).rejects.toThrow(NotFoundError);
      await expect(edit(author, note.id, 1)).rejects.toThrow(NotFoundError);
      await expect(remove(author, note.id, 1)).rejects.toThrow(NotFoundError);
      await expect(add(author, 'моя', open.candidateId, key)).rejects.toThrow(
        NotFoundError,
      );
    } finally {
      await db.admin`update app.candidate set sourcer_id = ${author.id}
        where id = ${open.candidateId}`;
    }
    expect(await bodies(author)).toEqual(['моя']);
    await db.admin`update app.candidate set sourcer_id = ${users.sourcer.id}
      where id = ${open.candidateId}`;
  });

  it('answers 404 for a soft-deleted candidate and shows notes after restore', async () => {
    const note = await add(users.owner, 'під кошиком');
    await db.admin`update app.candidate set deleted_at = now(),
      deleted_by = ${users.owner.id}, delete_reason = 'test'
      where id = ${open.candidateId}`;
    try {
      for (const actor of ['admin', 'owner'] as const) {
        await expect(bodies(users[actor])).rejects.toThrow(NotFoundError);
        await expect(add(users[actor], 'ні')).rejects.toThrow(NotFoundError);
      }
      await expect(edit(users.owner, note.id, 1)).rejects.toThrow(
        NotFoundError,
      );
      await expect(remove(users.owner, note.id, 1)).rejects.toThrow(
        NotFoundError,
      );
    } finally {
      await db.admin`update app.candidate set deleted_at = null,
        deleted_by = null, delete_reason = null where id = ${open.candidateId}`;
    }
    expect(await bodies(users.owner)).toEqual(['під кошиком']);
  });

  it('follows the scope of a candidate moved to another vertical', async () => {
    const [pooled] = await db.admin<{ id: string }[]>`
      select c.id from app.candidate c
      where c.vertical_id = ${open.verticalId} and c.deleted_at is null
        and not exists (select 1 from app.application a where a.candidate_id = c.id)
      order by c.id limit 1`;
    const candidateId = pooled!.id;
    await db.admin`update app.candidate set owner_id = ${users.owner.id}
      where id = ${candidateId}`;
    const note = await add(users.owner, 'перед переведенням', candidateId);
    await add(users.admin, 'адміна', candidateId);
    await db.admin`update app.candidate set vertical_id = ${otherVertical}
      where id = ${candidateId}`;
    await expect(bodies(users.owner, candidateId)).rejects.toThrow(
      NotFoundError,
    );
    await expect(edit(users.owner, note.id, 1)).rejects.toThrow(NotFoundError);
    expect(await bodies(users.admin, candidateId)).toEqual(['адміна']);
  });
});

describe('writes that wait for another command [ADR-027 §5]', () => {
  const holdRow = async (
    change: (tx: typeof db.admin) => Promise<unknown>,
    write: () => Promise<unknown>,
  ) => {
    let pending: Promise<unknown> | undefined;
    await db.admin.begin(async (tx) => {
      await change(tx as unknown as typeof db.admin);
      pending = write();
      pending.catch(() => undefined);
      await new Promise((done) => setTimeout(done, 500));
    });
    return pending!;
  };

  it('refuses a create that waited for a soft delete', async () => {
    const attempt = holdRow(
      (tx) => tx`update app.candidate set deleted_at = now(),
        deleted_by = ${users.owner.id}, delete_reason = 'test'
        where id = ${open.candidateId}`,
      () => add(users.owner, 'пізно'),
    );
    try {
      await expect(attempt).rejects.toThrow(NotFoundError);
    } finally {
      await db.admin`update app.candidate set deleted_at = null,
        deleted_by = null, delete_reason = null where id = ${open.candidateId}`;
    }
  });

  it('answers STALE_STATE to an edit whose note a merge moved meanwhile', async () => {
    const note = await add(users.owner, 'на місці');
    const attempt = holdRow(
      async (tx) => {
        await tx`select 1 from app.candidate where id = ${open.candidateId}
          for no key update`;
        await tx`update app.private_note set candidate_id = ${second.candidateId}
          where id = ${note.id}`;
      },
      () => edit(users.owner, note.id, 1),
    );
    await expect(attempt).rejects.toMatchObject(stale);
    expect(await bodies(users.owner, second.candidateId)).toEqual(['на місці']);
  });
});

describe('idempotency and the limit of 50 [CAND-07, D230]', () => {
  it('replays one key, refuses another text and a deleted note', async () => {
    const key = randomUUID();
    const [first, again] = await Promise.all([
      add(users.owner, 'раз', open.candidateId, key),
      add(users.owner, 'раз', open.candidateId, key),
    ]);
    expect(again.id).toBe(first.id);
    expect(await bodies(users.owner)).toEqual(['раз']);
    await expect(
      add(users.owner, 'інше', open.candidateId, key),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
    await remove(users.owner, first.id, 1);
    await expect(
      add(users.owner, 'раз', open.candidateId, key),
    ).rejects.toMatchObject(stale);
  });

  it('counts only the author’s live notes', async () => {
    await fill(users.lead, open.candidateId, 50);
    await expect(add(users.lead, '51')).rejects.toMatchObject(limit);
    await add(users.owner, 'інший автор');
    const [one] = (await listPrivateNotes(as(users.lead), open.candidateId))
      .items;
    await remove(users.lead, one!.id, 1);
    await add(users.lead, 'знову 50');
    expect(await bodies(users.lead)).toHaveLength(50);
  });

  it('lets exactly one of two parallel creates take the last place', async () => {
    await fill(users.lead, open.candidateId, 49);
    const results = await Promise.allSettled([
      add(users.lead, 'а'),
      add(users.lead, 'б'),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({
      reason: limit,
    });
    expect(await liveCount(users.lead, open.candidateId)).toBe(50);
  });
});

describe('candidate merge [CAND-02, CAND-07, ADR-027 §3]', () => {
  it('moves every author’s notes, deleted ones included, past the limit', async () => {
    const source = await db.admin<{ id: string; created: Date }[]>`
      select id, created_at as created from app.candidate
      where id in (${open.candidateId}, ${second.candidateId})
      order by created_at, id`;
    const winner = source[0]!.id;
    const loser = source[1]!.id;
    await db.admin`update app.application set deleted_at = now(),
      deleted_by = ${users.admin.id}, delete_reason = 'test'
      where candidate_id = ${loser}`;
    await fill(users.lead, winner, 30);
    await fill(users.lead, loser, 25);
    const key = randomUUID();
    const moved = await add(users.admin, 'переїде', loser, key);
    const gone = await add(users.admin, 'видалена', loser);
    await remove(users.admin, gone.id, 1);
    const versions = await db.admin<{ id: string; version: number }[]>`
      select id, version from app.candidate where id in (${winner}, ${loser})`;
    const versionOf = (id: string) =>
      versions.find((row) => row.id === id)!.version;

    await mergeCandidates(
      as(users.admin),
      loser,
      mergeCandidatesSchema.parse({
        intoCandidateId: winner,
        expectedVersion: versionOf(loser),
        intoExpectedVersion: versionOf(winner),
        reason: 'дубль',
      }),
      randomUUID(),
    );

    const [left] = await db.admin<{ n: number }[]>`
      select count(*)::int as n from app.private_note
      where candidate_id = ${loser}`;
    expect(left!.n).toBe(0);
    expect(await liveCount(users.lead, winner)).toBe(55);
    expect(await bodies(users.admin, winner)).toEqual(['переїде']);
    await expect(bodies(users.admin, loser)).rejects.toThrow(NotFoundError);
    expect((await add(users.admin, 'переїде', loser, key)).id).toBe(moved.id);
    expect(await bodies(users.lead, winner)).toHaveLength(50);
    await expect(add(users.lead, 'понад', winner)).rejects.toMatchObject(limit);
  });
});
