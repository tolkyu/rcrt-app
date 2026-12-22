import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../../server/db/schema';
import {
  assessRealtimeDrift,
  readRealtimeState,
} from '../../scripts/realtime-drift-check';
import { listRealtimeVerticalIds } from '../../server/repositories/realtime-topic';
import { createTemporaryDatabase } from './temporary-database';

type Temporary = Awaited<ReturnType<typeof createTemporaryDatabase>>;
type Sql = Temporary['admin'];

let stubbed: Temporary;
let plain: Temporary;

async function installSupabaseStubs(admin: Sql) {
  await admin.unsafe(`
    do $$ begin
      if not exists (select from pg_roles where rolname = 'anon') then create role anon nologin; end if;
      if not exists (select from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
    end $$;
    create schema auth;
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable
      as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    create schema realtime;
    create table realtime.messages (
      id bigint generated always as identity primary key,
      topic text not null, extension text not null, event text, payload jsonb, private boolean not null default false
    );
    alter table realtime.messages enable row level security;
    create function realtime.topic() returns text language sql stable
      as $$ select nullif(current_setting('realtime.topic', true), '') $$;
    create function realtime.send(payload jsonb, event text, topic text, private boolean default true)
      returns void language plpgsql as $$
      begin
        if current_setting('hris.fail_send', true) = '1' then raise exception 'send failed'; end if;
        insert into realtime.messages (topic, extension, event, payload, private)
          values (topic, 'broadcast', event, payload, private);
      end $$;
    grant usage on schema auth, realtime to anon, authenticated;
    grant execute on function auth.uid(), auth.jwt(), realtime.topic() to anon, authenticated;
    grant select, insert on realtime.messages to anon, authenticated;
  `);
}

const fixtures = {
  verticalA: randomUUID(),
  verticalB: randomUUID(),
  missingVertical: randomUUID(),
};
const users = {
  recruiterA: { id: randomUUID(), auth: randomUUID() },
  headB: { id: randomUUID(), auth: randomUUID() },
  multi: { id: randomUUID(), auth: randomUUID() },
  finance: { id: randomUUID(), auth: randomUUID() },
  admin: { id: randomUUID(), auth: randomUUID() },
  inactive: { id: randomUUID(), auth: randomUUID() },
  roleless: { id: randomUUID(), auth: randomUUID() },
};
type UserName = keyof typeof users;
const now = '2026-12-22T10:00:00.000Z';

async function seedPeople(admin: Sql) {
  for (const verticalId of [fixtures.verticalA, fixtures.verticalB])
    await admin`insert into app.vertical (id, name) values (${verticalId}, ${`Вертикаль ${verticalId}`})`;
  for (const [name, user] of Object.entries(users)) {
    const inactive = name === 'inactive';
    await admin`insert into app.app_user (id, auth_user_id, email, full_name, activated_at, is_active, deactivated_at)
      values (${user.id}, ${user.auth}, ${`${user.id}@fixture.test`}, ${`Стрічка ${name}`}, ${now}, ${!inactive}, ${inactive ? now : null})`;
  }
  const roles: [UserName, string, string | null][] = [
    ['recruiterA', 'RECRUITER', fixtures.verticalA],
    ['headB', 'HEAD_RECRUITER', fixtures.verticalB],
    ['multi', 'RECRUITER', fixtures.verticalA],
    ['multi', 'TEAM_LEAD', fixtures.verticalB],
    ['finance', 'FINANCE', null],
    ['admin', 'ADMIN', null],
    ['inactive', 'RECRUITER', fixtures.verticalA],
  ];
  for (const [name, role, verticalId] of roles)
    await admin`insert into app.user_role (user_id, role, vertical_id) values (${users[name].id}, ${role}, ${verticalId})`;
}

async function listens(
  admin: Sql,
  input: {
    role: 'authenticated' | 'anon';
    sub: string | null;
    aal?: string;
    topic: string;
  },
) {
  return admin.begin(async (tx) => {
    await tx.unsafe(`set local role ${input.role}`);
    await tx`select set_config('request.jwt.claim.sub', ${input.sub ?? ''}, true),
      set_config('request.jwt.claims', ${JSON.stringify({ sub: input.sub, aal: input.aal ?? 'aal1' })}, true),
      set_config('realtime.topic', ${input.topic}, true)`;
    const [row] = await tx<
      { count: number }[]
    >`select count(*)::int as count from realtime.messages`;
    return row!.count > 0;
  });
}

beforeAll(async () => {
  stubbed = await createTemporaryDatabase(installSupabaseStubs);
  plain = await createTemporaryDatabase();
  await seedPeople(stubbed.admin);
  await stubbed.admin`insert into realtime.messages (topic, extension, event, payload, private)
    values ('seed', 'broadcast', 'change', '{}', true), ('seed', 'presence', 'change', '{}', true)`;
}, 120_000);

afterAll(async () => {
  await Promise.all([stubbed?.drop(), plain?.drop()]);
});

describe('change feed migration on a database with Supabase Realtime [ADR-007, DG-11]', () => {
  it('installs the AFTER INSERT trigger with a definer function pinned to pg_catalog', async () => {
    const { admin } = stubbed;
    const triggers =
      await admin`select t.tgname, t.tgtype, p.prosecdef, p.proconfig,
        pg_get_userbyid(p.proowner) as owner
      from pg_trigger t join pg_proc p on p.oid = t.tgfoid
      where t.tgrelid = 'app.change_feed'::regclass and not t.tgisinternal`;
    expect(triggers).toHaveLength(1);
    expect(triggers[0]).toMatchObject({
      tgname: 'change_feed_broadcast',
      prosecdef: true,
      proconfig: ['search_path=pg_catalog, pg_temp'],
    });
    expect(triggers[0]!.tgtype & 1).toBe(1);
    expect(triggers[0]!.tgtype & 4).toBe(4);
    expect(triggers[0]!.tgtype & 2).toBe(0);
    const [gate] =
      await admin`select prosecdef, proconfig, pg_get_userbyid(proowner) as owner
      from pg_proc where oid = 'app_realtime.can_subscribe(uuid,text,text)'::regprocedure`;
    expect(gate).toEqual({
      prosecdef: true,
      proconfig: ['search_path=pg_catalog, pg_temp'],
      owner: 'app_migrator',
    });
  });

  it('grants the gate to authenticated only and keeps the sender away from every client role', async () => {
    const { admin } = stubbed;
    const [grants] = await admin`select
      has_function_privilege('authenticated', 'app_realtime.can_subscribe(uuid,text,text)', 'EXECUTE') as auth_gate,
      has_function_privilege('anon', 'app_realtime.can_subscribe(uuid,text,text)', 'EXECUTE') as anon_gate,
      has_function_privilege('authenticated', 'app_realtime.emit_change()', 'EXECUTE') as auth_emit,
      has_function_privilege('anon', 'app_realtime.emit_change()', 'EXECUTE') as anon_emit,
      has_function_privilege('app_rw', 'app_realtime.emit_change()', 'EXECUTE') as runtime_emit,
      has_schema_privilege('authenticated', 'app_realtime', 'USAGE') as auth_schema,
      has_schema_privilege('anon', 'app_realtime', 'USAGE') as anon_schema,
      has_schema_privilege('authenticated', 'app', 'USAGE') as auth_app,
      has_schema_privilege('app_migrator', 'app_realtime', 'CREATE') as migrator_create`;
    expect(grants).toEqual({
      auth_gate: true,
      anon_gate: false,
      auth_emit: false,
      anon_emit: false,
      runtime_emit: false,
      auth_schema: true,
      anon_schema: false,
      auth_app: false,
      migrator_create: false,
    });
  });

  it('defines one SELECT policy for authenticated and no client write policy', async () => {
    const policies =
      await stubbed.admin`select policyname, cmd, roles::text as roles
      from pg_policies where schemaname = 'realtime' and tablename = 'messages'`;
    expect(policies).toEqual([
      {
        policyname: 'change_feed_receive',
        cmd: 'SELECT',
        roles: '{authenticated}',
      },
    ]);
  });

  it('refuses a client broadcast: no INSERT policy', async () => {
    const { admin } = stubbed;
    await expect(
      admin.begin(async (tx) => {
        await tx.unsafe('set local role authenticated');
        await tx`select set_config('request.jwt.claim.sub', ${users.recruiterA.auth}, true),
          set_config('realtime.topic', ${`vertical:${fixtures.verticalA}`}, true)`;
        await tx`insert into realtime.messages (topic, extension, event, payload, private)
          values (${`vertical:${fixtures.verticalA}`}, 'broadcast', 'change', '{"spoof":true}', true)`;
      }),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('passes the post-deploy drift query here and fails it where the migration skipped Realtime', async () => {
    expect(assessRealtimeDrift(await readRealtimeState(stubbed.admin))).toEqual(
      [],
    );
    expect(assessRealtimeDrift(await readRealtimeState(plain.admin))).toEqual([
      'change_feed_broadcast trigger',
      'realtime.messages row security',
      'change_feed_receive policy',
    ]);
  });

  it('is skipped on a database without Realtime: no schema, no trigger, feed rows still written', async () => {
    const { admin, runtime } = plain;
    const [absent] = await admin`select
      to_regnamespace('app_realtime') is null as no_schema,
      (select count(*) from pg_trigger where tgrelid = 'app.change_feed'::regclass and not tgisinternal)::int as triggers`;
    expect(absent).toEqual({ no_schema: true, triggers: 0 });
    const verticalId = randomUUID();
    await admin`insert into app.vertical (id, name) values (${verticalId}, 'Без Realtime')`;
    await runtime`insert into app.change_feed (entity_type, entity_id, vertical_id, kind)
      values ('application', ${randomUUID()}, ${verticalId}, 'created')`;
    const [feed] =
      await admin`select count(*)::int as count from app.change_feed`;
    expect(feed!.count).toBe(1);
  });
});

describe('change feed trigger [ADR-007, DG-11, VIS-02]', () => {
  it('sends one private change per vertical row with opaque ids only', async () => {
    const { admin, runtime } = stubbed;
    const entityId = randomUUID();
    const mutationId = randomUUID();
    const [feed] =
      await runtime`insert into app.change_feed (entity_type, entity_id, vertical_id, kind, mutation_id)
      values ('application', ${entityId}, ${fixtures.verticalA}, 'stage_changed', ${mutationId})
      returning created_at`;
    const messages =
      await admin`select topic, extension, event, private, payload from realtime.messages
      where payload ->> 'entityId' = ${entityId}`;
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      topic: `vertical:${fixtures.verticalA}`,
      extension: 'broadcast',
      event: 'change',
      private: true,
    });
    const payload = messages[0]!.payload as Record<string, unknown>;
    expect(Object.keys(payload).sort()).toEqual([
      'at',
      'entityId',
      'entityType',
      'kind',
      'mutationId',
      'verticalId',
    ]);
    expect(payload).toMatchObject({
      entityType: 'application',
      entityId,
      verticalId: fixtures.verticalA,
      kind: 'stage_changed',
      mutationId,
    });
    expect(new Date(String(payload.at)).getTime()).toBe(
      (feed!.created_at as Date).getTime(),
    );
  });

  it('routes a user row to the user topic with a null vertical', async () => {
    const { admin, runtime } = stubbed;
    const entityId = randomUUID();
    await runtime`insert into app.change_feed (entity_type, entity_id, user_id, kind)
      values ('task', ${entityId}, ${users.recruiterA.id}, 'assigned')`;
    const [message] = await admin`select topic, payload from realtime.messages
      where payload ->> 'entityId' = ${entityId}`;
    expect(message).toMatchObject({
      topic: `user:${users.recruiterA.id}`,
      payload: { verticalId: null, mutationId: null },
    });
  });

  it('delivers nothing when the writing transaction rolls back', async () => {
    const { admin, runtime } = stubbed;
    const entityId = randomUUID();
    await expect(
      runtime.begin(async (tx) => {
        await tx`insert into app.change_feed (entity_type, entity_id, vertical_id, kind)
          values ('application', ${entityId}, ${fixtures.verticalA}, 'created')`;
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    expect(
      await admin`select 1 from realtime.messages where payload ->> 'entityId' = ${entityId}`,
    ).toHaveLength(0);
    expect(
      await admin`select 1 from app.change_feed where entity_id = ${entityId}`,
    ).toHaveLength(0);
  });

  it('keeps the business write when the broadcast fails', async () => {
    const { admin, runtime } = stubbed;
    const entityId = randomUUID();
    await runtime.begin(async (tx) => {
      await tx`select set_config('hris.fail_send', '1', true)`;
      await tx`insert into app.change_feed (entity_type, entity_id, vertical_id, kind)
        values ('application', ${entityId}, ${fixtures.verticalA}, 'created')`;
    });
    expect(
      await admin`select 1 from app.change_feed where entity_id = ${entityId}`,
    ).toHaveLength(1);
    expect(
      await admin`select 1 from realtime.messages where payload ->> 'entityId' = ${entityId}`,
    ).toHaveLength(0);
  });
});

describe('realtime.messages policy: who may listen to which topic [DG-11, SEC-TC-22, T-Z08]', () => {
  const vertical = (id: string) => `vertical:${id}`;
  const user = (id: string) => `user:${id}`;
  const cases: [string, UserName, string, string, boolean][] = [
    [
      'recruiter on own vertical',
      'recruiterA',
      'aal1',
      vertical(fixtures.verticalA),
      true,
    ],
    [
      'recruiter on another vertical',
      'recruiterA',
      'aal1',
      vertical(fixtures.verticalB),
      false,
    ],
    [
      'recruiter on own user topic',
      'recruiterA',
      'aal1',
      user(users.recruiterA.id),
      true,
    ],
    [
      'recruiter on a colleague user topic',
      'recruiterA',
      'aal1',
      user(users.headB.id),
      false,
    ],
    [
      'recruiter on an unknown vertical',
      'recruiterA',
      'aal1',
      vertical(fixtures.missingVertical),
      false,
    ],
    ['head of B on A', 'headB', 'aal1', vertical(fixtures.verticalA), false],
    ['head of B on B', 'headB', 'aal1', vertical(fixtures.verticalB), true],
    [
      'two-vertical user on A',
      'multi',
      'aal1',
      vertical(fixtures.verticalA),
      true,
    ],
    [
      'two-vertical user on B',
      'multi',
      'aal1',
      vertical(fixtures.verticalB),
      true,
    ],
    [
      'finance on a vertical',
      'finance',
      'aal2',
      vertical(fixtures.verticalA),
      false,
    ],
    [
      'finance on own user topic',
      'finance',
      'aal2',
      user(users.finance.id),
      false,
    ],
    [
      'admin with aal2 on A',
      'admin',
      'aal2',
      vertical(fixtures.verticalA),
      true,
    ],
    [
      'admin with aal2 on B',
      'admin',
      'aal2',
      vertical(fixtures.verticalB),
      true,
    ],
    [
      'admin with aal2 on an unknown vertical',
      'admin',
      'aal2',
      vertical(fixtures.missingVertical),
      false,
    ],
    [
      'admin without aal2 on A',
      'admin',
      'aal1',
      vertical(fixtures.verticalA),
      false,
    ],
    [
      'admin without aal2 on own user topic',
      'admin',
      'aal1',
      user(users.admin.id),
      true,
    ],
    [
      'deactivated user on own vertical',
      'inactive',
      'aal1',
      vertical(fixtures.verticalA),
      false,
    ],
    [
      'deactivated user on own user topic',
      'inactive',
      'aal1',
      user(users.inactive.id),
      false,
    ],
    [
      'user without roles on own user topic',
      'roleless',
      'aal1',
      user(users.roleless.id),
      false,
    ],
  ];

  it.each(cases)('%s', async (_name, who, aal, topic, allowed) => {
    expect(
      await listens(stubbed.admin, {
        role: 'authenticated',
        sub: users[who].auth,
        aal,
        topic,
      }),
    ).toBe(allowed);
  });

  it.each([
    ['uppercase uuid', `vertical:${fixtures.verticalA.toUpperCase()}`],
    ['trailing text', `vertical:${fixtures.verticalA}:extra`],
    ['leading text', `x vertical:${fixtures.verticalA}`],
    ['wrong prefix', `verticals:${fixtures.verticalA}`],
    ['empty id', 'vertical:'],
    ['not a uuid', 'vertical:not-a-uuid'],
    ['bare word', 'realtime'],
    ['wildcard', 'vertical:%'],
  ])('refuses a malformed topic: %s', async (_name, topic) => {
    expect(
      await listens(stubbed.admin, {
        role: 'authenticated',
        sub: users.admin.auth,
        aal: 'aal2',
        topic,
      }),
    ).toBe(false);
  });

  it('gives nothing to anon, to a token without a subject and to an unknown subject', async () => {
    const topic = vertical(fixtures.verticalA);
    expect(
      await listens(stubbed.admin, { role: 'anon', sub: null, topic }),
    ).toBe(false);
    expect(
      await listens(stubbed.admin, {
        role: 'anon',
        sub: users.admin.auth,
        aal: 'aal2',
        topic,
      }),
    ).toBe(false);
    expect(
      await listens(stubbed.admin, {
        role: 'authenticated',
        sub: null,
        topic,
      }),
    ).toBe(false);
    expect(
      await listens(stubbed.admin, {
        role: 'authenticated',
        sub: randomUUID(),
        aal: 'aal2',
        topic,
      }),
    ).toBe(false);
  });

  it('hides presence traffic even from an allowed listener', async () => {
    const { admin } = stubbed;
    const seen = await admin.begin(async (tx) => {
      await tx.unsafe('set local role authenticated');
      await tx`select set_config('request.jwt.claim.sub', ${users.recruiterA.auth}, true),
        set_config('request.jwt.claims', '{"aal":"aal1"}', true),
        set_config('realtime.topic', ${vertical(fixtures.verticalA)}, true)`;
      return tx<
        { extension: string }[]
      >`select distinct extension from realtime.messages`;
    });
    expect(seen).toEqual([{ extension: 'broadcast' }]);
  });
});

describe('topic list the session route hands to the browser equals the policy [DG-11]', () => {
  it.each(Object.keys(users) as UserName[])(
    '%s receives exactly the verticals the policy allows',
    async (who) => {
      const db = drizzle(stubbed.runtime, { schema });
      const aal = who === 'admin' ? 'aal2' : 'aal1';
      const listed = await listRealtimeVerticalIds(
        db,
        users[who].id,
        aal === 'aal2',
      );
      const allowed: string[] = [];
      for (const verticalId of [fixtures.verticalA, fixtures.verticalB])
        if (
          await listens(stubbed.admin, {
            role: 'authenticated',
            sub: users[who].auth,
            aal,
            topic: `vertical:${verticalId}`,
          })
        )
          allowed.push(verticalId);
      expect(listed).toEqual(allowed.sort());
    },
  );

  it('gives an Admin without aal2 no vertical and a Finance user none', async () => {
    const db = drizzle(stubbed.runtime, { schema });
    expect(await listRealtimeVerticalIds(db, users.admin.id, false)).toEqual(
      [],
    );
    expect(await listRealtimeVerticalIds(db, users.finance.id, true)).toEqual(
      [],
    );
  });
});
