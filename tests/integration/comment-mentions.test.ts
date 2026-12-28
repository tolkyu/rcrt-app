import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import type { BuiltinRole } from '../../server/authz/types';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { seedDemo } from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { fixedClock } from '../../server/domain/clock';
import { ForbiddenError, NotFoundError } from '../../server/http/errors';
import { SEARCH_RATE_LIMIT } from '../../server/security/rate-limit';
import {
  createComment,
  listComments,
  updateComment,
} from '../../server/services/comment';
import { listMentionable } from '../../server/services/comment-mentions';
import { rewound } from '../support/rewound';
import { candidateContextFactory } from './candidate-context';
import {
  addUser,
  pickApplication,
  type App,
  type User,
} from './comment-fixtures';
import { createTemporaryDatabase } from './temporary-database';

const PEOPLE = {
  admin: ['ADMIN', 'Згадка Адмін'],
  head: ['HEAD_RECRUITER', 'Згадка Голова'],
  owner: ['RECRUITER', 'Згадка Яна'],
  sourcer: ['RECRUITER', 'Згадка Юлія'],
  lead: ['TEAM_LEAD', 'Згадка Щорс'],
  headHr: ['HEAD_HR', 'Згадка Борис'],
  hr: ['HR', 'Згадка Віра'],
  recruiter: ['RECRUITER', 'Згадка Чужий рекрутер'],
  otherLead: ['TEAM_LEAD', 'Згадка Чужий лід'],
  finance: ['FINANCE', 'Згадка Фінанси'],
} as const satisfies Record<string, readonly [BuiltinRole, string]>;
type Actor = keyof typeof PEOPLE;

const ACTORS = Object.keys(PEOPLE) as Actor[];
const READERS: readonly Actor[] = [
  'owner',
  'lead',
  'sourcer',
  'admin',
  'headHr',
  'hr',
  'head',
];
const STRANGERS: readonly Actor[] = ['recruiter', 'otherLead', 'finance'];
const NOT_READER = {
  errors: [{ path: 'body.mentionIds', code: 'not_reader' }],
};

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let context: ReturnType<typeof candidateContextFactory>;
let open: App;
let otherVertical: string;
let users: Record<Actor, User>;

let tick = 0;
const nextTime = () => {
  tick += 1;
  return new Date(Date.parse(FIXED_CLOCK_ISO) + tick * 120_000);
};
const as = (user: User, at: Date = nextTime()) => ({
  ...context('unused@demo', { as: user.id, roles: user.roles }),
  clock: fixedClock(at),
});

const mentionable = async (actor: Actor, q = 'Згадка') =>
  (await listMentionable(as(users[actor]), open.id, q)).items;
const offered = async (actor: Actor = 'owner') =>
  (await mentionable(actor)).map((item) => item.userId);
const idsOf = (actors: readonly Actor[]) =>
  actors.map((actor) => users[actor].id);

const post = (
  actor: Actor,
  mentionIds: string[],
  body = 'Гляньте',
  at?: Date,
) =>
  createComment(
    as(users[actor], at),
    open.id,
    { body, mentionIds },
    randomUUID(),
  );
const edit = (
  actor: Actor,
  commentId: string,
  expectedVersion: number,
  body: string,
  mentionIds?: string[],
  at?: Date,
) =>
  updateComment(as(users[actor], at), commentId, {
    expectedVersion,
    body,
    ...(mentionIds ? { mentionIds } : {}),
  });

const recipients = async (commentId: string) =>
  (
    await db.admin<{ type: string; recipients: string[] | null }[]>`
      select type, payload->'recipientUserIds' as recipients
      from app.entity_event where subject_id = ${commentId} order by id`
  ).map((row) => [row.type, row.recipients]);

const written = async () => {
  const [row] = await db.admin<Record<string, number>[]>`select
    (select count(*)::int from app.comment) as comments,
    (select count(*)::int from app.comment_revision) as revisions,
    (select count(*)::int from app.comment_mention) as mentions,
    (select count(*)::int from app.entity_event) as events,
    (select count(*)::int from app.audit_log) as audit,
    (select count(*)::int from app.change_feed) as feed,
    (select count(*)::int from app.idempotency_key) as keys`;
  return row;
};

const setStage = (stage: string, maxStage: number, closedAt: Date | null) =>
  rewound(
    db.admin,
    (tx) => tx`update app.application set stage = ${stage},
    max_stage_reached = ${maxStage},
    closed_at = ${closedAt?.toISOString() ?? null},
    tl_decision = case when ${maxStage}::int >= 3 then tl_decision end
    where id = ${open.id}`,
  );

let initial: { stage: string; maxStage: number; closedAt: Date | null };

async function atStage(
  stage: string,
  maxStage: number,
  closedAt: Date | null,
  run: () => Promise<void>,
) {
  await setStage(stage, maxStage, closedAt);
  try {
    await run();
  } finally {
    await setStage(initial.stage, initial.maxStage, initial.closedAt);
  }
}

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  context = candidateContextFactory(() => db.runtime);
  open = await pickApplication(db, 'OFFER');
  const [vertical] = await db.admin<{ id: string }[]>`
    select id from app.vertical where id <> ${open.verticalId} order by id limit 1`;
  otherVertical = vertical!.id;
  const made = {} as Record<Actor, User>;
  for (const actor of ACTORS) {
    const [role, name] = PEOPLE[actor];
    const global = role === 'ADMIN' || role === 'FINANCE';
    made[actor] = await addUser(
      db,
      role,
      global ? null : open.verticalId,
      name,
    );
  }
  users = made;
  await db.admin`update app.application set owner_id = ${users.owner.id},
    sourcer_id = ${users.sourcer.id}, team_lead_id = ${users.lead.id}
    where id = ${open.id}`;
  const [row] = await db.admin<(typeof initial)[]>`
    select stage, max_stage_reached as "maxStage", closed_at as "closedAt"
    from app.application where id = ${open.id}`;
  initial = row!;
}, 300_000);
afterAll(() => db.drop());

describe('mention list [CAND-04, D231]', () => {
  it.each(READERS)(
    'offers %s every other reader, owner, Team Lead and sourcer first',
    async (actor) => {
      const items = await mentionable(actor);
      const rest = (['headHr', 'admin', 'hr', 'head'] as const).toSorted(
        (a, b) => PEOPLE[a][1].localeCompare(PEOPLE[b][1], 'uk'),
      );
      const expected = (['owner', 'lead', 'sourcer', ...rest] as const).filter(
        (other) => other !== actor,
      );
      expect(items).toEqual(
        expected.map((other) => ({
          userId: users[other].id,
          fullName: PEOPLE[other][1],
          role: PEOPLE[other][0],
        })),
      );
    },
  );

  it.each(STRANGERS)(
    'answers 404 to %s and never offers him',
    async (actor) => {
      await expect(mentionable(actor)).rejects.toThrow(NotFoundError);
      expect(await offered()).not.toContain(users[actor].id);
      await expect(post('owner', [users[actor].id])).rejects.toMatchObject(
        NOT_READER,
      );
    },
  );

  it('refuses the caller himself', async () => {
    expect(await offered()).not.toContain(users.owner.id);
    await expect(post('owner', [users.owner.id])).rejects.toMatchObject(
      NOT_READER,
    );
  });

  it.each([
    ['inactive', 'is_active = false, deactivated_at = now()'],
    ['not activated', 'activated_at = null'],
  ])('leaves out an %s user', async (_name, change) => {
    const user = await addUser(db, 'HR', open.verticalId, 'Згадка Аарон');
    expect(await offered()).toContain(user.id);
    await db.admin.unsafe(
      `update app.app_user set ${change} where id = '${user.id}'`,
    );
    expect(await offered()).not.toContain(user.id);
    await expect(post('owner', [user.id])).rejects.toMatchObject(NOT_READER);
  });

  it('leaves out a reader role of another vertical', async () => {
    const user = await addUser(db, 'HR', otherVertical, 'Згадка Аарон');
    expect(await offered()).not.toContain(user.id);
    await expect(post('owner', [user.id])).rejects.toMatchObject(NOT_READER);
  });

  it('keeps only Admin when the candidate is in another vertical', async () => {
    await setStage('WITHDRAWN', 6, nextTime());
    await db.admin`update app.candidate set vertical_id = ${otherVertical}
      where id = ${open.candidateId}`;
    try {
      expect(await offered('admin')).toEqual([]);
      const second = await addUser(db, 'ADMIN', null, 'Згадка Другий адмін');
      expect(await offered('admin')).toEqual([second.id]);
      await expect(post('admin', idsOf(['head']))).rejects.toMatchObject(
        NOT_READER,
      );
      await expect(mentionable('owner')).rejects.toThrow(NotFoundError);
      await db.admin`update app.app_user set is_active = false,
        deactivated_at = now() where id = ${second.id}`;
    } finally {
      await db.admin`update app.candidate set vertical_id = ${open.verticalId}
        where id = ${open.candidateId}`;
      await setStage(initial.stage, initial.maxStage, initial.closedAt);
    }
  });

  it('drops a Team Lead of a closed application, not one with another role', async () => {
    await atStage('WITHDRAWN', 6, nextTime(), async () => {
      expect(await offered()).not.toContain(users.lead.id);
      await expect(post('owner', idsOf(['lead']))).rejects.toMatchObject(
        NOT_READER,
      );
      await db.admin`insert into app.user_role (user_id, role, vertical_id)
        values (${users.lead.id}, 'HEAD_RECRUITER', ${open.verticalId})`;
      try {
        expect(await offered()).toContain(users.lead.id);
      } finally {
        await db.admin`delete from app.user_role
          where user_id = ${users.lead.id} and role = 'HEAD_RECRUITER'`;
      }
    });
    await atStage('PROBATION_PASSED', 8, nextTime(), async () => {
      expect(await offered()).toContain(users.lead.id);
    });
  });

  it.each([
    ['IN_WORK', 2, false],
    ['SUBMITTED_TO_TL', 3, false],
    ['POLYGRAPH', 5, false],
    ['WITHDRAWN', 5, true],
  ])(
    'matches the read scope of each person at %s',
    async (stage, maxStage, isClosed) => {
      await atStage(stage, maxStage, isClosed ? nextTime() : null, async () => {
        const list = await offered();
        for (const actor of ACTORS.filter((one) => one !== 'owner')) {
          const reads = await listComments(
            as(users[actor]),
            open.id,
            undefined,
          ).then(
            () => true,
            () => false,
          );
          const expected = reads && !(isClosed && actor === 'lead');
          expect([actor, list.includes(users[actor].id)]).toEqual([
            actor,
            expected,
          ]);
        }
      });
    },
  );

  it('matches part of the name, without case, and treats % _ \\ as text', async () => {
    const percent = await addUser(db, 'HR', open.verticalId, 'Згадка 100%');
    const under = await addUser(db, 'HR', open.verticalId, 'Згадка a_b');
    const found = async (q: string) =>
      (await mentionable('owner', q)).map((item) => item.userId);
    expect(await found('%')).toEqual([percent.id]);
    expect(await found('_')).toEqual([under.id]);
    expect(await found('\\')).toEqual([]);
    expect(await found('ГОЛОВА')).toEqual([users.head.id]);
    expect(await found('нема такого')).toEqual([]);
    await db.admin`update app.app_user set is_active = false,
      deactivated_at = now() where id in (${percent.id}, ${under.id})`;
  });

  it('shares the limit of 120 searches per user per minute', async () => {
    const at = nextTime();
    const search = () =>
      listMentionable(as(users.owner, at), open.id, 'Згадка');
    for (let index = 0; index < SEARCH_RATE_LIMIT.perUser; index += 1)
      await search();
    await expect(search()).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  });

  it('returns at most 10 without a total', async () => {
    const extra: User[] = [];
    for (let index = 0; index < 8; index += 1)
      extra.push(
        await addUser(db, 'HR', open.verticalId, `Згадка Ліміт ${index}`),
      );
    const result = await listMentionable(as(users.owner), open.id, undefined);
    expect(Object.keys(result)).toEqual(['items']);
    expect(result.items).toHaveLength(10);
    expect((await mentionable('owner')).slice(0, 2)).toMatchObject([
      { userId: users.lead.id },
      { userId: users.sourcer.id },
    ]);
    await db.admin`update app.app_user set is_active = false,
      deactivated_at = now() where id = any(${extra.map((u) => u.id)}::uuid[])`;
  });
});

describe('mentions on create [CAND-04, D178]', () => {
  it('stores the rows and names them as recipients', async () => {
    const ids = idsOf(['head', 'lead']);
    const created = await post('owner', ids);
    expect(created.mentions.map((m) => m.userId).sort()).toEqual(
      [...ids].sort(),
    );
    expect(await recipients(created.id)).toEqual([['comment.added', ids]]);
    const plain = await post('owner', []);
    expect(await recipients(plain.id)).toEqual([['comment.added', null]]);
  });

  it.each([
    ['11 ids', () => Array.from({ length: 11 }, randomUUID), 'too_many'],
    ['an unknown id', () => [users.head.id, randomUUID()], 'not_reader'],
    ['a stranger', () => idsOf(['head', 'finance']), 'not_reader'],
  ])('saves nothing for %s', async (_name, ids, code) => {
    const before = await written();
    await expect(post('owner', ids())).rejects.toMatchObject({
      errors: [{ path: 'body.mentionIds', code }],
    });
    expect(await written()).toEqual(before);
  });

  it('refuses a person who lost the role after the list was shown', async () => {
    const user = await addUser(db, 'HR', open.verticalId, 'Згадка Аарон');
    expect(await offered()).toContain(user.id);
    await db.admin`delete from app.user_role where user_id = ${user.id}`;
    const before = await written();
    await expect(post('owner', [user.id])).rejects.toMatchObject(NOT_READER);
    expect(await written()).toEqual(before);
  });

  it('waits for a parallel role change and then refuses', async () => {
    const user = await addUser(db, 'HR', open.verticalId, 'Згадка Аарон');
    let pending: Promise<unknown> | undefined;
    let settled = false;
    await db.admin.begin(async (tx) => {
      await tx`select 1 from app.app_user where id = ${user.id} for update`;
      await tx`delete from app.user_role where user_id = ${user.id}`;
      pending = post('owner', [user.id])
        .catch((error: unknown) => error)
        .finally(() => {
          settled = true;
        });
      await new Promise((done) => setTimeout(done, 500));
      expect(settled).toBe(false);
    });
    expect(await pending).toMatchObject(NOT_READER);
  });
});

describe('mentions on edit [CAND-04, D228]', () => {
  it('keeps, adds and removes, and names only the new people', async () => {
    const created = await post('owner', idsOf(['head', 'hr']), 'один');
    const names = (items: { userId: string }[]) =>
      items.map((item) => item.userId).sort();
    const changed = await edit(
      'owner',
      created.id,
      1,
      'два',
      idsOf(['head', 'lead']),
    );
    expect(names(changed.mentions)).toEqual(idsOf(['head', 'lead']).sort());
    const omitted = await edit('owner', created.id, 2, 'три');
    expect(names(omitted.mentions)).toEqual(names(changed.mentions));
    const cleared = await edit('owner', created.id, 3, 'чотири', []);
    expect(cleared.mentions).toEqual([]);
    const again = await edit('owner', created.id, 4, 'пʼять', idsOf(['hr']));
    expect(names(again.mentions)).toEqual(idsOf(['hr']));
    expect(await recipients(created.id)).toEqual([
      ['comment.added', idsOf(['head', 'hr'])],
      ['comment.edited', idsOf(['lead'])],
      ['comment.edited', null],
      ['comment.edited', null],
      ['comment.edited', idsOf(['hr'])],
    ]);
  });

  it('saves a change of mentions when the text stays the same', async () => {
    const created = await post('owner', idsOf(['lead']), 'Без змін');
    const changed = await edit(
      'owner',
      created.id,
      1,
      'Без змін',
      idsOf(['hr']),
    );
    expect(changed).toMatchObject({ version: 2, edited: false });
    expect(changed.mentions.map((mention) => mention.userId)).toEqual(
      idsOf(['hr']),
    );
    expect(await recipients(created.id)).toEqual([
      ['comment.added', idsOf(['lead'])],
      ['comment.edited', idsOf(['hr'])],
    ]);
    const before = await written();
    expect(
      await edit('owner', created.id, 2, 'Без змін', idsOf(['hr'])),
    ).toMatchObject({ version: 2, edited: false });
    expect(await written()).toEqual(before);
    const cleared = await edit('owner', created.id, 2, 'Без змін', []);
    expect(cleared).toMatchObject({ version: 3, edited: false, mentions: [] });
    expect((await written())?.revisions).toBe(before?.revisions);
  });

  it('keeps a person who lost access, but checks every new one', async () => {
    const gone = await addUser(db, 'HR', open.verticalId, 'Згадка Аарон');
    const created = await post('owner', [gone.id], 'один');
    await db.admin`delete from app.user_role where user_id = ${gone.id}`;
    const before = await written();
    await expect(
      edit('owner', created.id, 1, 'два', [gone.id, users.finance.id]),
    ).rejects.toMatchObject(NOT_READER);
    expect(await written()).toEqual(before);
    const changed = await edit('owner', created.id, 1, 'два', [
      gone.id,
      users.head.id,
    ]);
    expect(changed.mentions.map((m) => m.userId)).toEqual([
      gone.id,
      users.head.id,
    ]);
    expect((await recipients(created.id)).at(-1)).toEqual([
      'comment.edited',
      idsOf(['head']),
    ]);
  });

  it('leaves another author unable to change mentions', async () => {
    const created = await post('owner', []);
    await expect(
      edit('head', created.id, 1, 'чуже', idsOf(['hr'])),
    ).rejects.toThrow(ForbiddenError);
  });

  it('shows a cut Team Lead the mentions as at the close', async () => {
    const closedAt = new Date('2027-03-01T10:00:00Z');
    const at = (minutes: number) =>
      new Date(closedAt.getTime() + minutes * 60_000);
    const created = await post(
      'owner',
      idsOf(['head', 'hr']),
      'до закриття',
      at(-60),
    );
    await atStage('WITHDRAWN', 6, closedAt, async () => {
      const seen = async (actor: Actor) =>
        (await listComments(as(users[actor]), open.id, undefined)).items
          .find((item) => item.id === created.id)!
          .mentions.map((m) => m.userId);
      const asAtClose = await seen('lead');
      expect([...asAtClose].sort()).toEqual(idsOf(['head', 'hr']).sort());

      await edit('owner', created.id, 1, 'б', idsOf(['headHr']), at(10));
      expect(await seen('lead')).toEqual(asAtClose);
      expect(await seen('owner')).toEqual(idsOf(['headHr']));

      await edit(
        'owner',
        created.id,
        2,
        'в',
        idsOf(['headHr', 'head']),
        at(20),
      );
      expect(await seen('lead')).toEqual(asAtClose);
      expect((await seen('owner')).sort()).toEqual(
        idsOf(['headHr', 'head']).sort(),
      );
    });
  });

  it('hides a mention removed before the close and added again after it', async () => {
    const closedAt = new Date('2027-04-01T10:00:00Z');
    const at = (minutes: number) =>
      new Date(closedAt.getTime() + minutes * 60_000);
    const created = await post('owner', idsOf(['hr']), 'один', at(-60));
    await edit('owner', created.id, 1, 'два', [], at(-30));
    await atStage('WITHDRAWN', 6, closedAt, async () => {
      await edit('owner', created.id, 2, 'три', idsOf(['hr']), at(10));
      const seen = async (actor: Actor) =>
        (await listComments(as(users[actor]), open.id, undefined)).items.find(
          (item) => item.id === created.id,
        )!.mentions;
      expect(await seen('lead')).toEqual([]);
      expect(await seen('owner')).toHaveLength(1);
    });
  });
});
