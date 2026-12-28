import { randomUUID } from 'node:crypto';
import { getTableColumns } from 'drizzle-orm';
import type { ISql, TransactionSql } from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applicationStages,
  candidate,
  candidatePiiColumns,
} from '../../server/db/schema';
import { seedDemo, DEMO_VERTICALS, demoId } from '../../server/db/seed/index';
import {
  demoPositionId,
  demoVacancyId,
  seedDemoVacancies,
} from '../../server/db/seed/vacancies';
import { PROGRESSION } from '../../server/db/seed/candidates';
import { connectTestDatabase } from './database';
import { createTemporaryDatabase } from './temporary-database';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
const owner = demoId('user:recruiter1.gambling@demo');
const rollback = Symbol('rollback');

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
});
afterAll(() => db.drop());

async function isolated(run: (tx: TransactionSql) => Promise<void>) {
  await db.admin
    .begin(async (tx) => {
      await run(tx);
      throw rollback;
    })
    .catch((error: unknown) => {
      if (error !== rollback) throw error;
    });
}

type Row = Record<string, unknown>;
const at = new Date('2026-11-10T08:00:00.000Z');

async function addCandidate(tx: ISql, values: Row = {}): Promise<string> {
  const id = randomUUID();
  await tx`insert into app.candidate ${tx({
    id,
    vertical_id: DEMO_VERTICALS.gambling,
    full_name: 'Тестова Кандидатка',
    sourcer_id: owner,
    owner_id: owner,
    sourcer_since: at,
    last_activity_at: at,
    ...values,
  })}`;
  return id;
}

async function addApplication(
  tx: ISql,
  candidateId: string,
  values: Row = {},
): Promise<string> {
  const id = randomUUID();
  await tx`insert into app.application ${tx({
    id,
    candidate_id: candidateId,
    vacancy_id: demoVacancyId('vasyl-facebook-senior'),
    vertical_id: DEMO_VERTICALS.gambling,
    position_id: demoPositionId('gambling-media-buyer-facebook'),
    owner_id: owner,
    sourcer_id: owner,
    source_type: 'DIRECT',
    stage_entered_at: at,
    last_activity_at: at,
    ...values,
  })}`;
  return id;
}

const refuses = (
  tx: TransactionSql,
  run: (tx: TransactionSql) => Promise<unknown>,
  expected: Row,
) =>
  expect(tx.savepoint((inner) => run(inner))).rejects.toMatchObject(expected);

const REJECTED = {
  stage: 'REJECTED',
  closed_at: at,
  closed_reason_code: 'OTHER',
};

describe('migration 0017 reference data and metadata [ADR-021, DG-20, VIS-01]', () => {
  it('ranks exactly the ordinal stages', async () => {
    const rows =
      await db.admin`select s as stage, app.stage_rank(s) as rank from unnest(${applicationStages as unknown as string[]}::text[]) s`;
    expect(Object.fromEntries(rows.map((r) => [r.stage, r.rank]))).toEqual({
      ...Object.fromEntries(PROGRESSION.map((stage, i) => [stage, i + 1])),
      REJECTED: 0,
      WITHDRAWN: 0,
      PROBATION_FAILED: 0,
    });
  });

  it('installs the rejection reasons, system and hidden ones marked [D152, PROB-04]', async () => {
    const rows =
      await db.admin`select code, requires_comment, is_system, is_active, offered_in_form from app.rejection_reason order by sort_order`;
    expect(rows.map((r) => r.code)).toEqual([
      'TL_DECLINED_PROFILE',
      'TL_INTERVIEW_FAILED',
      'POLYGRAPH_FAILED',
      'OFFER_DECLINED_BY_CANDIDATE',
      'SALARY_MISMATCH',
      'CANDIDATE_UNRESPONSIVE',
      'DUPLICATE',
      'VACANCY_DELETED',
      'FIRST_DAY_NO_SHOW',
      'PROBATION_REQUIREMENTS_NOT_MET',
      'PROBATION_DISCIPLINE',
      'LEFT_VOLUNTARILY',
      'OTHER',
    ]);
    expect(rows.every((r) => r.is_active)).toBe(true);
    expect(rows.filter((r) => !r.is_system).map((r) => r.code)).toEqual([
      'PROBATION_REQUIREMENTS_NOT_MET',
      'PROBATION_DISCIPLINE',
    ]);
    expect(rows.filter((r) => !r.offered_in_form).map((r) => r.code)).toEqual([
      'VACANCY_DELETED',
      'FIRST_DAY_NO_SHOW',
      'PROBATION_REQUIREMENTS_NOT_MET',
      'PROBATION_DISCIPLINE',
      'LEFT_VOLUNTARILY',
    ]);
    expect(rows.filter((r) => r.requires_comment).map((r) => r.code)).toEqual([
      'OTHER',
    ]);
  });

  it('tags the same purge columns in Drizzle and in the database', async () => {
    const rows = await db.admin`select a.attname as name from pg_attribute a
      where a.attrelid = 'app.candidate'::regclass and col_description(a.attrelid, a.attnum) = 'pii'`;
    const columns = getTableColumns(candidate);
    expect(rows.map((r) => r.name as string).sort()).toEqual(
      candidatePiiColumns.map((key) => columns[key].name).sort(),
    );
  });

  it('validates the event and audit foreign keys', async () => {
    const rows =
      await db.admin`select conname from pg_constraint where contype = 'f' and convalidated and conname in
      ('entity_event_candidate_id_candidate_id_fk', 'entity_event_application_id_application_id_fk', 'audit_log_candidate_id_candidate_id_fk')`;
    expect(rows).toHaveLength(3);
    await expect(db.runtime`insert into app.entity_event
      (occurred_at, actor_kind, type, subject_type, subject_id, candidate_id, payload)
      values (now(), 'SYSTEM', 'candidate.created', 'candidate', 'x', ${randomUUID()}, '{"v":1}')`).rejects.toMatchObject(
      { code: '23503' },
    );
  });

  it('lets the runtime read but not write rejection_reason until its slice [C1]', async () => {
    await db.runtime.unsafe('select * from app.rejection_reason limit 1');
    for (const statement of [
      'insert into app.rejection_reason default values',
      'delete from app.rejection_reason',
      'truncate app.rejection_reason',
    ])
      await expect(db.runtime.unsafe(statement)).rejects.toMatchObject({
        code: '42501',
      });
  });

  it('lets the runtime read and insert candidate_vertical_transfer but never update, delete or truncate it [C1, CAND-06-1, 0033]', async () => {
    await db.runtime`select * from app.candidate_vertical_transfer limit 1`;
    await expect(
      db.runtime`insert into app.candidate_vertical_transfer default values`,
    ).rejects.toMatchObject({ code: '23502' });
    for (const statement of [
      'update app.candidate_vertical_transfer set to_vertical_id = to_vertical_id',
      'delete from app.candidate_vertical_transfer',
      'truncate app.candidate_vertical_transfer',
    ])
      await expect(db.runtime.unsafe(statement)).rejects.toMatchObject({
        code: '42501',
      });
  });

  it('lets the runtime read and insert application and update only the closing, merge, owner and pipeline columns, never delete or truncate it [C4, C6, CAND-03-1, CAND-03-4, CAND-02, ROLE-06, 0023, 0027, 0029, 0032, 0035]', async () => {
    await db.runtime`select * from app.application limit 1`;
    await expect(
      db.runtime`insert into app.application default values`,
    ).rejects.toMatchObject({ code: '23502' });
    await db.runtime`update app.application set candidate_id = candidate_id, stage = stage, version = version, closed_reason_code = closed_reason_code, closed_at = closed_at, closed_by = closed_by, stage_entered_at = stage_entered_at, last_activity_at = last_activity_at, updated_at = updated_at, owner_id = owner_id, max_stage_reached = max_stage_reached, team_lead_id = team_lead_id, tl_decision = tl_decision, tl_decided_at = tl_decided_at, submitted_at = submitted_at where false`;
    for (const statement of [
      `update app.application set vertical_id = vertical_id`,
      `update app.application set sourcer_id = sourcer_id`,
      `update app.application set source_type = source_type`,
      `update app.application set deleted_at = deleted_at`,
      `delete from app.application`,
      `truncate app.application`,
    ])
      await expect(db.runtime.unsafe(statement)).rejects.toMatchObject({
        code: '42501',
      });
  });

  it('lets the runtime read and insert candidate_file and update only its owner, version and soft removal, never delete or truncate it [C3, C6, CAND-02, D141, 0024, 0029, 0034]', async () => {
    await db.runtime`select * from app.candidate_file limit 1`;
    await db.runtime`update app.candidate_file set candidate_id = candidate_id, version = version`;
    await db.runtime`update app.candidate_file set deleted_at = deleted_at, deleted_by = deleted_by, delete_reason = delete_reason`;
    for (const statement of [
      `update app.candidate_file set kind = kind`,
      `update app.candidate_file set created_at = created_at`,
      `update app.candidate_file set file_object_id = file_object_id`,
      `delete from app.candidate_file`,
      `truncate app.candidate_file`,
    ])
      await expect(db.runtime.unsafe(statement)).rejects.toMatchObject({
        code: '42501',
      });
  });

  it('lets the runtime read, insert and update the edited columns of candidate and its activity time but the merge columns, never other columns, delete or truncate [C1, C6, CAND-01, CAND-02, CAND-03, CAND-05, 0018, 0019, 0022, 0023, 0029, 0033]', async () => {
    await db.runtime`select * from app.candidate limit 1`;
    await expect(
      db.runtime`insert into app.candidate default values`,
    ).rejects.toMatchObject({ code: '23502' });
    await db.runtime`update app.candidate set full_name = full_name, version = version, updated_at = updated_at, former_employee = former_employee, former_employee_left_on = former_employee_left_on, vertical_id = vertical_id, owner_id = owner_id`;
    await db.runtime`update app.candidate set last_activity_at = last_activity_at`;
    await db.runtime`update app.candidate set merged_into_id = merged_into_id, deleted_at = deleted_at, deleted_by = deleted_by, delete_reason = delete_reason`;
    for (const statement of [
      `update app.candidate set sourcer_id = sourcer_id`,
      `update app.candidate set purged_at = purged_at`,
      `update app.candidate set full_name = full_name, created_by = created_by`,
      `delete from app.candidate`,
      `truncate app.candidate`,
    ])
      await expect(db.runtime.unsafe(statement)).rejects.toMatchObject({
        code: '42501',
      });
  });
});

describe('client roles on hosted default privileges [N-11, VIS-01]', () => {
  it('holds nothing on the 0017 tables, sequence and functions', async () => {
    const hosted = await createTemporaryDatabase(async (admin) => {
      await admin.unsafe(`do $$ begin
        if not exists (select from pg_roles where rolname = 'app_migrator') then
          raise exception 'app_migrator is missing';
        end if;
        if not exists (select from pg_roles where rolname = 'service_role') then
          create role service_role nologin;
        end if;
        alter default privileges for role app_migrator grant all on tables to anon, authenticated, service_role;
        alter default privileges for role app_migrator grant all on sequences to anon, authenticated, service_role;
        alter default privileges for role app_migrator grant execute on functions to anon, authenticated, service_role;
      end $$`);
    });
    try {
      const granted = await hosted.admin`
        select c.relname as name, acl.grantee::regrole::text as role from pg_class c
        cross join lateral aclexplode(c.relacl) acl
        where c.relnamespace = 'app'::regnamespace and c.relname in
          ('candidate', 'application', 'candidate_vertical_transfer', 'rejection_reason', 'candidate_public_no_seq')
          and acl.grantee::regrole::text in ('anon', 'authenticated', 'service_role')
        union select p.proname, acl.grantee::regrole::text from pg_proc p
        cross join lateral aclexplode(p.proacl) acl
        where p.pronamespace = 'app'::regnamespace
          and p.proname in ('stage_rank', 'application_candidate_vertical', 'candidate_vertical_guard')
          and acl.grantee::regrole::text in ('anon', 'authenticated', 'service_role')`;
      expect(granted).toEqual([]);
    } finally {
      await hosted.drop();
    }
  });
});

describe('candidate constraints [CAND-01, CAND-02, CAND-05, ARCH-03]', () => {
  it.each<[string, Row]>([
    ['candidate_name_chk', { full_name: null }],
    ['candidate_version_chk', { version: 0 }],
    [
      'candidate_tags_chk',
      { tags: Array.from({ length: 21 }, (_, i) => `t${i}`) },
    ],
    ['candidate_keys_chk', { email_normalized: 'a@example.com' }],
    ['candidate_keys_chk', { phone_e164: '+380670000999' }],
    ['candidate_keys_chk', { telegram_normalized: 'demo_cand_9999' }],
    ['candidate_keys_chk', { linkedin_normalized: 'linkedin.com/in/x' }],
    ['candidate_linkedin_chk', { linkedin_url: 'javascript:alert(1)' }],
    ['candidate_salary_chk', { expected_salary_minor: 1 }],
    [
      'candidate_salary_chk',
      { expected_salary_minor: -1, expected_salary_currency: 'USD' },
    ],
    [
      'candidate_salary_chk',
      { expected_salary_minor: 1, expected_salary_currency: 'usd' },
    ],
    ['candidate_source_channel_chk', { source_channel: 'FACEBOOK' }],
    [
      'candidate_former_employee_chk',
      { former_employee_left_on: '2026-01-01' },
    ],
    ['candidate_soft_delete_chk', { deleted_at: at }],
    ['candidate_soft_delete_chk', { deleted_at: at, deleted_by: owner }],
    ['candidate_purged_pii_null_chk', { purged_at: at }],
    [
      'candidate_search_chk',
      { purged_at: at, full_name: null, search_name: 'x' },
    ],
    [
      'candidate_search_chk',
      { purged_at: at, full_name: null, search_contacts: 'x' },
    ],
  ])('%s refuses %j', (constraint_name, values) =>
    isolated((tx) =>
      refuses(tx, (inner) => addCandidate(inner, values), {
        code: '23514',
        constraint_name,
      }),
    ),
  );

  it('refuses a merge into itself and a missing owner', () =>
    isolated(async (tx) => {
      const id = await addCandidate(tx);
      await refuses(
        tx,
        (inner) =>
          inner`update app.candidate set merged_into_id = id where id = ${id}`,
        { code: '23514', constraint_name: 'candidate_merged_chk' },
      );
      await refuses(tx, (inner) => addCandidate(inner, { owner_id: null }), {
        code: '23502',
        column_name: 'owner_id',
      });
    }));

  it.each([
    ['email', 'email_normalized', 'candidate_email_uq', 'dup@example.com'],
    ['phone', 'phone_e164', 'candidate_phone_uq', '+380670009999'],
    [
      'telegram',
      'telegram_normalized',
      'candidate_telegram_uq',
      'demo_cand_9999',
    ],
    [
      'linkedin_url',
      'linkedin_normalized',
      'candidate_linkedin_uq',
      'https://linkedin.com/in/demo-candidate-9999',
    ],
  ])(
    'keeps %s unique company-wide until soft delete frees it [D49]',
    (raw, key, constraint_name, value) =>
      isolated(async (tx) => {
        const values = { [raw]: value, [key]: value };
        const first = await addCandidate(tx, values);
        await refuses(
          tx,
          (inner) =>
            addCandidate(inner, {
              ...values,
              vertical_id: DEMO_VERTICALS.crypto,
            }),
          { code: '23505', constraint_name },
        );
        await tx`update app.candidate set deleted_at = ${at}, deleted_by = ${owner}, delete_reason = 'Дубль' where id = ${first}`;
        await addCandidate(tx, values);
      }),
  );
});

describe('application constraints [ROUTE-06, CAND-06]', () => {
  it.each<[string, Row]>([
    ['application_stage_chk', { stage: 'HIRED', closed_at: at }],
    ['application_max_stage_chk', { stage: 'POLYGRAPH', max_stage_reached: 4 }],
    ['application_max_stage_chk', { max_stage_reached: 9 }],
    ['application_closed_chk', { closed_at: at }],
    ['application_closed_chk', { stage: 'WITHDRAWN' }],
    ['application_reason_chk', { stage: 'REJECTED', closed_at: at }],
    ['application_routed_chk', { routed: true }],
    ['application_source_chk', { source_type: 'ROUTED' }],
    ['application_source_chk', { source_type: 'REFERRAL' }],
    ['application_tl_decision_chk', { tl_decision: 'PENDING' }],
    [
      'application_tl_decision_chk',
      { tl_decision: 'DECLINED', max_stage_reached: 3 },
    ],
    ['application_soft_delete_chk', { deleted_at: at }],
    ['application_version_chk', { version: 0 }],
  ])('%s refuses %j', (constraint_name, values) =>
    isolated(async (tx) => {
      const id = await addCandidate(tx);
      await refuses(tx, (inner) => addApplication(inner, id, values), {
        code: '23514',
        constraint_name,
      });
    }),
  );

  it('allows one active application per routing group and frees the slot on close', () =>
    isolated(async (tx) => {
      const id = await addCandidate(tx);
      const first = await addApplication(tx, id);
      const other = { vacancy_id: demoVacancyId('taras-facebook') };
      await refuses(tx, (inner) => addApplication(inner, id, other), {
        code: '23505',
        constraint_name: 'application_active_in_group_uq',
      });
      await addApplication(tx, id, REJECTED);
      await tx`update app.application set ${tx(REJECTED)} where id = ${first}`;
      await addApplication(tx, id, other);
    }));

  it('pins the vertical to the vacancy and the position', () =>
    isolated(async (tx) => {
      const id = await addCandidate(tx, { vertical_id: DEMO_VERTICALS.crypto });
      const base = { vertical_id: DEMO_VERTICALS.crypto };
      await refuses(
        tx,
        (inner) => addApplication(inner, id, { ...base, position_id: null }),
        { code: '23503', constraint_name: 'application_vacancy_vertical_fk' },
      );
      await refuses(
        tx,
        (inner) =>
          addApplication(inner, id, {
            ...base,
            vacancy_id: demoVacancyId('crypto-trader-open'),
          }),
        { code: '23503', constraint_name: 'application_position_vertical_fk' },
      );
    }));
});

describe('vertical consistency triggers [CAND-06, D50]', () => {
  it('refuses an application outside the candidate vertical on insert and update', () =>
    isolated(async (tx) => {
      const crypto = await addCandidate(tx, {
        vertical_id: DEMO_VERTICALS.crypto,
      });
      const mismatch = {
        code: 'P0001',
        message: 'CANDIDATE_VERTICAL_MISMATCH',
      };
      await refuses(tx, (inner) => addApplication(inner, crypto), mismatch);
      const own = await addApplication(tx, await addCandidate(tx));
      await refuses(
        tx,
        (inner) =>
          inner`update app.application set candidate_id = ${crypto} where id = ${own}`,
        mismatch,
      );
    }));

  it('refuses a transfer while an application is active and keeps closed ones in the old vertical', () =>
    isolated(async (tx) => {
      const id = await addCandidate(tx);
      const application = await addApplication(tx, id);
      const move = (inner: ISql) =>
        inner`update app.candidate set vertical_id = ${DEMO_VERTICALS.crypto} where id = ${id}`;
      await refuses(tx, (inner) => move(inner), {
        code: 'P0001',
        message: 'CANDIDATE_HAS_ACTIVE_APPLICATIONS',
      });
      await tx`update app.application set ${tx(REJECTED)} where id = ${application}`;
      await move(tx);
      const [row] =
        await tx`select vertical_id from app.application where id = ${application}`;
      expect(row!.vertical_id).toBe(DEMO_VERTICALS.gambling);
      await tx`update app.application set version = version + 1 where id = ${application}`;
    }));

  it.each([
    ['insert', 'CANDIDATE_HAS_ACTIVE_APPLICATIONS'],
    ['transfer', 'CANDIDATE_VERTICAL_MISMATCH'],
  ])(
    'makes the loser of an insert/transfer race wait and fail when the %s goes first',
    async (winner, message) => {
      const id = await addCandidate(db.admin);
      const move = (sql: ISql) =>
        sql`update app.candidate set vertical_id = ${DEMO_VERTICALS.crypto} where id = ${id}`;
      const insert = (sql: ISql) => addApplication(sql, id);
      const [first, second] =
        winner === 'insert' ? [insert, move] : [move, insert];
      const rival = connectTestDatabase(db.source.DATABASE_MIGRATION_URL);
      try {
        let loser: Promise<unknown> = Promise.resolve();
        await rival.begin(async (tx) => {
          const [me] = await tx`select pg_backend_pid() as pid`;
          await first(tx);
          loser = expect(second(db.admin)).rejects.toMatchObject({
            code: 'P0001',
            message,
          });
          await expect
            .poll(
              async () =>
                (
                  await db.runtime`select count(*)::int as n from pg_locks l
                where not l.granted and ${me!.pid}::int = any(pg_blocking_pids(l.pid))`
                )[0]!.n,
              { timeout: 10_000 },
            )
            .toBeGreaterThan(0);
        });
        await loser;
      } finally {
        await rival.end();
      }
    },
  );

  it.each<[string, Row]>([
    ['deleted', { deleted_at: at, deleted_by: owner, delete_reason: 'Дубль' }],
    [
      'purged',
      { full_name: null, deleted_at: at, deleted_by: owner, purged_at: at },
    ],
    ['merged', { merged_into_id: 'another' }],
  ])('refuses an application on a %s candidate', (_, values) =>
    isolated(async (tx) => {
      const target = values.merged_into_id ? await addCandidate(tx) : null;
      const row = target ? { merged_into_id: target } : values;
      const gone = await addCandidate(tx, row);
      const refusal = { code: 'P0001', message: 'CANDIDATE_NOT_AVAILABLE' };
      await refuses(tx, (inner) => addApplication(inner, gone), refusal);
      const own = await addApplication(tx, await addCandidate(tx));
      await refuses(
        tx,
        (inner) =>
          inner`update app.application set candidate_id = ${gone} where id = ${own}`,
        refusal,
      );
      const foreign = await addCandidate(tx, {
        ...row,
        vertical_id: DEMO_VERTICALS.crypto,
      });
      await refuses(tx, (inner) => addApplication(inner, foreign), {
        code: 'P0001',
        message: 'CANDIDATE_VERTICAL_MISMATCH',
      });
    }),
  );

  it.each(['insert', 'delete'])(
    'orders an application insert against a soft delete when the %s goes first',
    async (winner) => {
      const id = await addCandidate(db.admin);
      const remove = (sql: ISql) =>
        sql`update app.candidate set deleted_at = ${at}, deleted_by = ${owner}, delete_reason = 'Дубль' where id = ${id}`;
      const insert = (sql: ISql) => addApplication(sql, id);
      const [first, second] =
        winner === 'insert' ? [insert, remove] : [remove, insert];
      const rival = connectTestDatabase(db.source.DATABASE_MIGRATION_URL);
      let outcome: Promise<string> = Promise.resolve('not started');
      try {
        await rival.begin(async (tx) => {
          const [me] = await tx`select pg_backend_pid() as pid`;
          await first(tx);
          outcome = Promise.resolve(second(db.admin)).then(
            () => 'done',
            (error: Error) => error.message,
          );
          await expect
            .poll(
              async () =>
                (
                  await db.runtime`select count(*)::int as n from pg_locks l
                  where not l.granted and ${me!.pid}::int = any(pg_blocking_pids(l.pid))`
                )[0]!.n,
              { timeout: 10_000 },
            )
            .toBeGreaterThan(0);
        });
        expect(await outcome).toBe(
          winner === 'insert' ? 'done' : 'CANDIDATE_NOT_AVAILABLE',
        );
      } finally {
        await rival.end();
      }
    },
  );

  it('keeps the transfer history append-only for every role', () =>
    isolated(async (tx) => {
      const id = await addCandidate(tx);
      const [event] = await tx`insert into app.entity_event
        (occurred_at, actor_kind, type, subject_type, subject_id, candidate_id, payload)
        values (${at}, 'SYSTEM', 'candidate.vertical_transferred', 'candidate', ${id}, ${id}, '{"v":1}') returning id`;
      const insert = (inner: ISql, to: string) =>
        inner`insert into app.candidate_vertical_transfer
          (candidate_id, from_vertical_id, to_vertical_id, transferred_by, transferred_at, event_id)
          values (${id}, ${DEMO_VERTICALS.gambling}, ${to}, ${owner}, ${at}, ${event!.id})`;
      await refuses(tx, (inner) => insert(inner, DEMO_VERTICALS.gambling), {
        code: '23514',
        constraint_name: 'candidate_vertical_transfer_chk',
      });
      await insert(tx, DEMO_VERTICALS.crypto);
      for (const statement of [
        'update app.candidate_vertical_transfer set transferred_at = now()',
        'delete from app.candidate_vertical_transfer',
        'truncate app.candidate_vertical_transfer',
      ])
        await refuses(tx, (inner) => inner.unsafe(statement), {
          code: 'P0001',
          message: 'APPEND_ONLY',
        });
    }));
});
