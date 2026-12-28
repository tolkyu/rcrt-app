import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Sql, TransactionSql } from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import { migrateDatabase } from '../../server/db/migrate';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { seedDemo } from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { COMMENTS_ROLLBACK } from '../support/comments-rollback';
import { ROUTING_ROLLBACK } from '../support/routing-rollback';
import { rewound } from '../support/rewound';
import { createTemporaryDatabase } from './temporary-database';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;

const MIGRATION_TAG = '0035_application_pipeline_phase_3_1';
const SPLIT = '--> statement-breakpoint';
const MEET = 'https://meet.google.com/abc-defg-hij';
const APPLICATION_UPDATE_COLUMNS = [
  'team_lead_id',
  'max_stage_reached',
  'tl_decision',
  'tl_decided_at',
  'tl_decided_by',
  'tl_rejected_at',
  'tl_remind_on',
  'tl_escalate_on',
  'closed_from_stage',
  'handover_due_at',
  'handover_at',
  'submitted_at',
  'routed',
  'handover_offer',
];
const ROLLBACK = [
  'DROP TABLE app.reschedule_request, app.notification_delivery',
  'DROP TABLE app.interview',
  'DROP INDEX app.application_board_vertical_idx, app.application_board_owner_idx, app.application_board_sourcer_idx, app.application_board_team_lead_idx',
  `ALTER TABLE app.application DROP COLUMN tl_decided_by, DROP COLUMN tl_rejected_at,
    DROP COLUMN tl_remind_on, DROP COLUMN tl_escalate_on, DROP COLUMN closed_from_stage,
    DROP COLUMN handover_due_at, DROP COLUMN handover_at`,
  `REVOKE UPDATE (team_lead_id, max_stage_reached, tl_decision, tl_decided_at, submitted_at)
    ON app.application FROM app_rw`,
  'ALTER TABLE app.rejection_reason DROP COLUMN offered_to_team_lead',
  'ALTER TABLE app.vacancy DROP CONSTRAINT vacancy_team_lead_chk',
  'ALTER TABLE app.vacancy ADD CONSTRAINT vacancy_team_lead_chk CHECK (recruiter_initiated OR team_lead_id IS NOT NULL)',
];

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
}, 120_000);
afterAll(() => db.drop());

async function applicationWhere(where: string): Promise<string> {
  const [row] = await db.admin.unsafe(
    `select id from app.application a where ${where} order by id limit 1`,
  );
  if (!row) throw new Error(`No seeded application where ${where}`);
  return row.id as string;
}

async function refused(
  statement: string,
  code: string,
  constraint?: string,
  run = (text: string): Promise<unknown> =>
    db.admin.begin((tx) => tx.unsafe(text)),
): Promise<void> {
  await expect(run(statement)).rejects.toMatchObject(
    constraint ? { code, constraint_name: constraint } : { code },
  );
}

class Rollback extends Error {}

async function rolledBack<T>(
  connection: Sql,
  work: (tx: TransactionSql) => Promise<T>,
): Promise<T> {
  let result: { value: T } | undefined;
  await connection
    .begin(async (tx) => {
      result = { value: await work(tx) };
      throw new Rollback();
    })
    .catch((error: unknown) => {
      if (!(error instanceof Rollback)) throw error;
    });
  if (!result) throw new Error('Work did not complete');
  return result.value;
}

describe('application columns and constraints [PIPE-07, PIPE-09, HIST-03]', () => {
  it('keeps closed_from_stage to an active stage on a closed application', async () => {
    const rejected = await applicationWhere(`a.stage = 'REJECTED'`);
    const active = await applicationWhere(`a.stage = 'IN_WORK'`);
    await refused(
      `update app.application set closed_from_stage = 'IN_WORK' where id = '${active}'`,
      '23514',
      'application_closed_from_chk',
    );
    await refused(
      `update app.application set closed_from_stage = 'REJECTED' where id = '${rejected}'`,
      '23514',
      'application_closed_from_chk',
      (text) => rewound(db.admin, (tx) => tx.unsafe(text)),
    );
    await refused(
      `update app.application set closed_from_stage = 'PROBATION_PASSED' where id = '${rejected}'`,
      '23514',
      'application_closed_from_chk',
      (text) => rewound(db.admin, (tx) => tx.unsafe(text)),
    );
    const [row] = await rolledBack(db.admin, async (tx) => {
      await tx`set local session_replication_role = replica`;
      return tx.unsafe(
        `update app.application set closed_from_stage = 'POLYGRAPH' where id = '${rejected}' returning closed_from_stage`,
      );
    });
    expect(row).toEqual({ closed_from_stage: 'POLYGRAPH' });
  });

  it('allows a hand-over time only with its due time', async () => {
    const rejected = await applicationWhere(
      `a.stage = 'REJECTED' and a.handover_due_at is null`,
    );
    await refused(
      `update app.application set handover_at = now() where id = '${rejected}'`,
      '23514',
      'application_handover_chk',
    );
    const [row] = await rolledBack(db.admin, (tx) =>
      tx.unsafe(
        `update app.application set handover_due_at = now(), handover_at = now() where id = '${rejected}' returning id`,
      ),
    );
    expect(row).toEqual({ id: rejected });
  });

  it('keeps the reminder and escalation dates together and in order', async () => {
    const waiting = await applicationWhere(`a.tl_remind_on is null`);
    for (const set of [
      `tl_remind_on = '2026-11-10'`,
      `tl_escalate_on = '2026-11-12'`,
      `tl_remind_on = '2026-11-12', tl_escalate_on = '2026-11-12'`,
      `tl_remind_on = '2026-11-13', tl_escalate_on = '2026-11-12'`,
    ])
      await refused(
        `update app.application set ${set} where id = '${waiting}'`,
        '23514',
        'application_tl_remind_chk',
      );
    const [row] = await rolledBack(db.admin, (tx) =>
      tx.unsafe(
        `update app.application set tl_remind_on = '2026-11-12', tl_escalate_on = '2026-11-14' where id = '${waiting}' returning tl_remind_on::text`,
      ),
    );
    expect(row).toEqual({ tl_remind_on: '2026-11-12' });
  });

  it('references a real user in tl_decided_by', async () => {
    const waiting = await applicationWhere(`a.stage = 'SUBMITTED_TO_TL'`);
    await refused(
      `update app.application set tl_decided_by = '${randomUUID()}' where id = '${waiting}'`,
      '23503',
      'application_tl_decided_by_app_user_id_fk',
    );
  });

  it('flags exactly the reasons a Team Lead may be offered [D194]', async () => {
    const rows = await db.admin`select code from app.rejection_reason
      where offered_to_team_lead order by code`;
    expect(rows.map((r) => r.code)).toEqual([
      'OTHER',
      'SALARY_MISMATCH',
      'TL_DECLINED_PROFILE',
    ]);
  });

  it('still closes, withdraws and reassigns through the Phase 2 column grants', async () => {
    const fresh = await applicationWhere(
      `a.stage = 'NEW' and a.deleted_at is null`,
    );
    await rolledBack(db.runtime, async (tx) => {
      const [closed] = await tx`update app.application
        set stage = 'WITHDRAWN', closed_reason_code = null, closed_at = now(), closed_by = owner_id,
          stage_entered_at = now(), last_activity_at = now(), updated_at = now(), version = version + 1
        where id = ${fresh} returning stage, closed_from_stage`;
      expect(closed).toEqual({ stage: 'WITHDRAWN', closed_from_stage: null });
    });
  });
});

describe('interview table [PIPE-04, PIPE-07]', () => {
  const insert = (values: Record<string, string | number | null>) => {
    const columns = Object.keys(values).join(', ');
    const literals = Object.values(values)
      .map((v) => (v === null ? 'null' : typeof v === 'number' ? v : `'${v}'`))
      .join(', ');
    return `insert into app.interview (${columns}) values (${literals})`;
  };
  let fresh: string;
  let owner: string;
  beforeAll(async () => {
    fresh = await applicationWhere(`a.stage = 'NEW'`);
    const [row] =
      await db.admin`select owner_id from app.application where id = ${fresh}`;
    owner = row!.owner_id as string;
  });
  const base = () => ({
    application_id: fresh,
    kind: 'SCREENING',
    scheduled_at: '2026-11-20T10:00:00Z',
  });

  it('applies defaults and accepts a screening without a Meet link', async () => {
    const [row] = await rolledBack(db.admin, (tx) =>
      tx.unsafe(
        `${insert(base())} returning status, duration_minutes, meet_url, interviewer_id`,
      ),
    );
    expect(row).toEqual({
      status: 'SCHEDULED',
      duration_minutes: 45,
      meet_url: null,
      interviewer_id: null,
    });
  });

  it.each([
    ['bad kind', { kind: 'PHONE' }, 'interview_kind_chk'],
    ['bad status', { status: 'DONE' }, 'interview_status_chk'],
    ['duration 4', { duration_minutes: 4 }, 'interview_duration_chk'],
    ['duration 481', { duration_minutes: 481 }, 'interview_duration_chk'],
    [
      'foreign Meet host',
      { meet_url: 'https://zoom.us/j/123' },
      'interview_meet_url_chk',
    ],
    [
      'Meet link with a path suffix',
      { meet_url: `${MEET}/x` },
      'interview_meet_url_chk',
    ],
    [
      'Meet link in capitals',
      { meet_url: 'https://meet.google.com/ABC-defg-hij' },
      'interview_meet_url_chk',
    ],
    [
      'TL interview without a link',
      { kind: 'TL_INTERVIEW', interviewer_id: '$OWNER' },
      'interview_meet_url_required_chk',
    ],
    [
      'completed without a link',
      { status: 'COMPLETED', completed_at: '2026-11-20T11:00:00Z' },
      'interview_meet_url_required_chk',
    ],
    [
      'TL interview without an interviewer',
      { kind: 'TL_INTERVIEW', meet_url: MEET },
      'interview_interviewer_chk',
    ],
    [
      'result on a screening',
      {
        status: 'COMPLETED',
        completed_at: '2026-11-20T11:00:00Z',
        meet_url: MEET,
        result: 'PASS',
      },
      'interview_result_chk',
    ],
    [
      'unknown result',
      {
        kind: 'TL_INTERVIEW',
        interviewer_id: '$OWNER',
        status: 'COMPLETED',
        completed_at: '2026-11-20T11:00:00Z',
        meet_url: MEET,
        result: 'MAYBE',
      },
      'interview_result_chk',
    ],
    [
      'result recorder without a result',
      { result_recorded_by: '$OWNER' },
      'interview_result_chk',
    ],
    [
      'completed without completed_at',
      { status: 'COMPLETED', meet_url: MEET },
      'interview_completed_chk',
    ],
    [
      'completed_at on an open interview',
      { completed_at: '2026-11-20T11:00:00Z' },
      'interview_completed_chk',
    ],
    [
      'cancelled without cancelled_at',
      { status: 'CANCELLED' },
      'interview_cancelled_chk',
    ],
  ])('refuses %s', async (_, extra, constraint) => {
    await refused(
      insert({ ...base(), ...extra }).replaceAll('$OWNER', owner),
      '23514',
      constraint,
    );
  });

  it('accepts a completed Team Lead interview with its result', async () => {
    const [row] = await rolledBack(db.admin, (tx) =>
      tx.unsafe(
        `${insert({
          ...base(),
          kind: 'TL_INTERVIEW',
          interviewer_id: owner,
          status: 'COMPLETED',
          completed_at: '2026-11-20T11:00:00Z',
          meet_url: MEET,
          result: 'PASS',
          result_recorded_by: owner,
        })} returning result`,
      ),
    );
    expect(row).toEqual({ result: 'PASS' });
  });

  it('allows one open interview per application and lets a closed one be followed by a new one', async () => {
    await expect(
      db.admin.begin(async (tx) => {
        await tx.unsafe(insert(base()));
        await tx.unsafe(insert({ ...base(), status: 'RESCHEDULE_PENDING' }));
      }),
    ).rejects.toMatchObject({
      code: '23505',
      constraint_name: 'interview_open_uq',
    });
    const [count] = await rolledBack(db.admin, async (tx) => {
      await tx.unsafe(
        insert({
          ...base(),
          status: 'CANCELLED',
          cancelled_at: '2026-11-20T10:30:00Z',
        }),
      );
      await tx.unsafe(insert(base()));
      return tx.unsafe(
        `select count(*)::int as n from app.interview where application_id = '${fresh}'`,
      );
    });
    expect(count).toEqual({ n: 2 });
  });

  it('restricts the application reference', async () => {
    await refused(
      insert({ ...base(), application_id: randomUUID() }),
      '23503',
      'interview_application_id_application_id_fk',
    );
    const rows = await db.admin`select conname, confdeltype from pg_constraint
      where conrelid = 'app.interview'::regclass and contype = 'f' order by conname`;
    expect(rows.map((r) => [r.conname, r.confdeltype])).toEqual([
      ['interview_application_id_application_id_fk', 'r'],
      ['interview_created_by_app_user_id_fk', 'r'],
      ['interview_interviewer_id_app_user_id_fk', 'r'],
      ['interview_result_recorded_by_app_user_id_fk', 'r'],
      ['interview_result_recorded_for_app_user_id_fk', 'r'],
    ]);
  });
});

describe('grants and row-level security [VIS-01, DG-17]', () => {
  it('enables RLS and gives no table access to PUBLIC, anon or authenticated', async () => {
    const [table] = await db.admin`select relrowsecurity from pg_class
      where oid = 'app.interview'::regclass`;
    expect(table).toEqual({ relrowsecurity: true });
    for (const role of ['anon', 'authenticated', 'public']) {
      const [grant] = await db.admin.unsafe(
        `select has_table_privilege('${role}', 'app.interview', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') as allowed`,
      );
      expect(grant, role).toEqual({ allowed: false });
    }
  });

  it('gives the runtime role select, insert and column-limited update on interview', async () => {
    const [fresh] =
      await db.admin`select a.id, a.owner_id from app.application a
      where a.stage = 'NEW' order by a.id limit 1`;
    await rolledBack(db.runtime, async (tx) => {
      const [row] =
        await tx`insert into app.interview (application_id, kind, scheduled_at, interviewer_id, created_by)
        values (${fresh!.id}, 'SCREENING', '2026-11-20T10:00:00Z', ${fresh!.owner_id}, ${fresh!.owner_id})
        returning id`;
      await tx`update app.interview set status = 'COMPLETED', meet_url = ${MEET},
        completed_at = '2026-11-20T11:00:00Z', updated_at = now() where id = ${row!.id}`;
      await tx`select 1 from app.interview where id = ${row!.id}`;
    });
    const denied = [
      `update app.interview set kind = 'TL_INTERVIEW'`,
      `update app.interview set application_id = application_id`,
      `update app.interview set created_at = now()`,
      `delete from app.interview`,
    ];
    for (const statement of denied)
      await expect(
        db.runtime.begin((tx) => tx.unsafe(statement)),
        statement,
      ).rejects.toMatchObject({ code: '42501' });
  });

  it('grants the runtime role update on exactly the pipeline columns of application', async () => {
    const rows = await db.admin`select a.attname as name from pg_attribute a
      cross join lateral aclexplode(a.attacl) acl
      join pg_roles r on r.oid = acl.grantee and r.rolname = 'app_rw'
      where a.attrelid = 'app.application'::regclass and acl.privilege_type = 'UPDATE'`;
    const names = rows.map((r) => r.name as string);
    expect(names).toEqual(expect.arrayContaining(APPLICATION_UPDATE_COLUMNS));
    for (const column of [
      'routed_from_application_id',
      'source_type',
      'vertical_id',
      'created_at',
      'deleted_at',
    ])
      expect(names, column).not.toContain(column);
    await expect(
      db.runtime.begin((tx) =>
        tx.unsafe(`update app.application set source_type = source_type`),
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });
});

describe('board and finalizer indexes [IDX-01, IDX-02, IDX-03, IDX-51]', () => {
  const ACTIVE =
    "(stage = ANY (ARRAY['NEW'::text, 'IN_WORK'::text, 'SUBMITTED_TO_TL'::text, 'TL_INTERVIEW'::text, 'POLYGRAPH'::text, 'OFFER'::text, 'PROBATION'::text]))";
  const KEYS = 'stage, stage_entered_at DESC, id DESC';
  const expected: Record<string, string> = {
    application_board_vertical_idx: `btree (vertical_id, ${KEYS}) WHERE ((deleted_at IS NULL) AND ${ACTIVE})`,
    application_board_owner_idx: `btree (owner_id, ${KEYS}) WHERE ((deleted_at IS NULL) AND ${ACTIVE})`,
    application_board_sourcer_idx: `btree (sourcer_id, ${KEYS}) WHERE ((deleted_at IS NULL) AND ${ACTIVE})`,
    application_board_team_lead_idx: `btree (team_lead_id, ${KEYS}) WHERE ((deleted_at IS NULL) AND ${ACTIVE} AND (max_stage_reached >= 3))`,
    application_handover_due_idx:
      'btree (handover_due_at) WHERE ((handover_at IS NULL) AND (handover_due_at IS NOT NULL))',
    interview_application_idx: 'btree (application_id, scheduled_at DESC)',
    interview_open_uq:
      "UNIQUE btree (application_id) WHERE (status = ANY (ARRAY['SCHEDULED'::text, 'RESCHEDULE_PENDING'::text]))",
  };

  it('defines each index with its key order and predicate', async () => {
    const rows = await db.admin`select indexname, indexdef from pg_indexes
      where schemaname = 'app' and indexname = any(${Object.keys(expected)})`;
    expect(
      Object.fromEntries(
        rows.map((r) => [
          r.indexname as string,
          (r.indexdef as string).replace(
            /^CREATE (UNIQUE )?INDEX .*? USING /,
            '$1',
          ),
        ]),
      ),
    ).toEqual(expected);
  });

  const uuid = '00000000-0000-0000-0000-000000000001';
  const board = (owner: string, extra = '') =>
    `select id from app.application where ${owner} = '${uuid}' and deleted_at is null and stage = 'IN_WORK'${extra} order by stage_entered_at desc, id desc limit 20`;
  it.each([
    ['application_board_vertical_idx', board('vertical_id')],
    ['application_board_owner_idx', board('owner_id')],
    ['application_board_sourcer_idx', board('sourcer_id')],
    [
      'application_board_team_lead_idx',
      board('team_lead_id', ' and max_stage_reached >= 3'),
    ],
    [
      'application_handover_due_idx',
      `select id from app.application where handover_at is null and handover_due_at is not null and handover_due_at <= now() order by handover_due_at limit 500`,
    ],
    [
      'interview_application_idx',
      `select id from app.interview where application_id = '${uuid}' order by scheduled_at desc limit 1`,
    ],
  ])('lets the planner use %s', async (index, query) => {
    const plan = await rolledBack(db.admin, async (tx) => {
      await tx.unsafe('set local enable_seqscan = off');
      await tx.unsafe('set local enable_bitmapscan = off');
      const rows = await tx.unsafe(`explain ${query}`);
      return rows.map((r) => r['QUERY PLAN'] as string).join('\n');
    });
    expect(plan).toContain(index);
  });
});

describe('seeded pipeline states [D142]', () => {
  it('gives every screened, non-routed application exactly one screening interview', async () => {
    const wrong = await db.admin`select a.id from app.application a
      left join app.interview i on i.application_id = a.id and i.kind = 'SCREENING'
      group by a.id, a.source_type, a.max_stage_reached
      having count(i.id) <> case
        when a.source_type = 'ROUTED' or a.max_stage_reached < 2
          or not exists (select from app.entity_event e where e.application_id = a.id and e.payload->>'to' = 'IN_WORK') then 0 else 1 end`;
    expect(wrong).toEqual([]);
  });

  it('matches the interview status to the application state', async () => {
    const rows =
      await db.admin`select a.stage, i.status, (i.meet_url is not null) as has_meet,
      (a.closed_at is not null) as closed, a.max_stage_reached
      from app.interview i join app.application a on a.id = i.application_id
      where i.kind = 'SCREENING'
      group by 1, 2, 3, 4, 5 order by 1, 2`;
    expect(rows.length).toBeGreaterThan(3);
    for (const r of rows) {
      if (r.status === 'SCHEDULED') expect(r.stage).toBe('IN_WORK');
      if (r.status === 'CANCELLED') expect(r.closed).toBe(true);
      if (r.status === 'COMPLETED') expect(r.has_meet).toBe(true);
      if (r.stage === 'IN_WORK') expect(r.status).toBe('SCHEDULED');
    }
    const states = new Set(rows.map((r) => r.status));
    expect(states).toEqual(new Set(['SCHEDULED', 'COMPLETED', 'CANCELLED']));
    const [meet] =
      await db.admin`select count(*) filter (where meet_url is null)::int as without,
      count(*) filter (where meet_url is not null)::int as with
      from app.interview where status = 'SCHEDULED' and kind = 'SCREENING'`;
    expect(meet!.without).toBeGreaterThan(0);
    expect(meet!.with).toBeGreaterThan(0);
  });

  it('gives every application that reached the Team Lead interview one matching row', async () => {
    const wrong = await db.admin`select a.id, a.stage, i.status, i.result
      from app.application a
      left join app.interview i on i.application_id = a.id and i.kind = 'TL_INTERVIEW'
      where (a.max_stage_reached >= 4) <> (i.id is not null)
        or (a.stage = 'TL_INTERVIEW' and (i.status <> 'SCHEDULED' or i.scheduled_at <= ${FIXED_CLOCK_ISO}))
        or (i.id is not null and i.interviewer_id is distinct from a.team_lead_id)
        or (a.stage in ('POLYGRAPH', 'OFFER', 'PROBATION', 'PROBATION_PASSED', 'PROBATION_FAILED')
          and (i.status <> 'COMPLETED' or i.result <> 'PASS'))
        or (a.closed_from_stage = 'TL_INTERVIEW' and i.status <> case
          when a.closed_reason_code = 'TL_INTERVIEW_FAILED' then 'COMPLETED' else 'CANCELLED' end)
        or (a.closed_reason_code = 'TL_INTERVIEW_FAILED' and i.result is distinct from 'REJECT')`;
    expect(wrong).toEqual([]);
    const states =
      await db.admin`select distinct status, result from app.interview
      where kind = 'TL_INTERVIEW' order by 1, 2`;
    expect(states.map((r) => [r.status, r.result])).toEqual(
      expect.arrayContaining([
        ['COMPLETED', 'PASS'],
        ['COMPLETED', 'REJECT'],
        ['SCHEDULED', null],
      ]),
    );
  });

  it('puts the reminder dates on waiting applications only, on working days', async () => {
    const rows =
      await db.admin`select a.id, a.stage, a.tl_decision, a.closed_at is null as open,
      a.tl_remind_on, a.tl_escalate_on,
      (a.submitted_at at time zone 'Europe/Kyiv')::date as submitted_on,
      extract(isodow from a.tl_remind_on)::int as remind_day,
      extract(isodow from a.tl_escalate_on)::int as escalate_day
      from app.application a where a.tl_remind_on is not null or a.stage = 'SUBMITTED_TO_TL'`;
    const waiting = rows.filter((r) => r.stage === 'SUBMITTED_TO_TL' && r.open);
    expect(waiting.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.tl_remind_on !== null, r.id).toBe(
        r.stage === 'SUBMITTED_TO_TL' && r.open && r.tl_decision === 'PENDING',
      );
      if (r.tl_remind_on) {
        expect(r.remind_day).toBeLessThanOrEqual(5);
        expect(r.escalate_day).toBeLessThanOrEqual(5);
      }
    }
    const [spans] = await db.admin`select
      min(tl_remind_on - (submitted_at at time zone 'Europe/Kyiv')::date) as remind_min,
      max(tl_remind_on - (submitted_at at time zone 'Europe/Kyiv')::date) as remind_max,
      min(tl_escalate_on - (submitted_at at time zone 'Europe/Kyiv')::date) as escalate_min,
      max(tl_escalate_on - (submitted_at at time zone 'Europe/Kyiv')::date) as escalate_max
      from app.application where tl_remind_on is not null`;
    expect(Number(spans!.remind_min)).toBeGreaterThanOrEqual(2);
    expect(Number(spans!.remind_max)).toBeLessThanOrEqual(4);
    expect(Number(spans!.escalate_min)).toBeGreaterThanOrEqual(4);
    expect(Number(spans!.escalate_max)).toBeLessThanOrEqual(6);
  });

  it('records the Team Lead decline with a finished 5-second window', async () => {
    const rows =
      await db.admin`select a.id, a.routed, a.tl_decision, a.closed_from_stage,
      a.tl_rejected_at = a.closed_at as at_close,
      a.handover_due_at = a.closed_at + interval '5 seconds' as due,
      a.handover_at = a.handover_due_at as finished
      from app.application a where a.closed_reason_code = 'TL_DECLINED_PROFILE'`;
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows)
      expect(r).toMatchObject({
        tl_decision: 'PENDING',
        closed_from_stage: 'SUBMITTED_TO_TL',
        at_close: true,
        due: true,
        finished: true,
      });
    const stray = await db.admin`select id from app.application
      where (handover_due_at is not null or tl_rejected_at is not null)
        and closed_reason_code not in ('TL_DECLINED_PROFILE', 'TL_INTERVIEW_FAILED')`;
    expect(stray).toEqual([]);
  });

  it('names the Team Lead who decided, and the stage each closed application came from', async () => {
    const decided = await db.admin`select id from app.application
      where (tl_decided_at is not null) is distinct from (tl_decided_by is not null)
        or tl_decided_by is distinct from case when tl_decided_at is not null then team_lead_id end`;
    expect(decided).toEqual([]);
    const wrong = await db.admin`select a.id from app.application a
      left join lateral (select e.payload->>'from' as from_stage from app.entity_event e
        where e.application_id = a.id and e.type = 'application.stage_changed'
        order by e.id desc limit 1) last on true
      where a.closed_from_stage is distinct from
        case when a.stage in ('REJECTED', 'WITHDRAWN', 'PROBATION_FAILED') then last.from_stage end`;
    expect(wrong).toEqual([]);
    const [seen] = await db.admin`select
      count(*) filter (where closed_from_stage = 'IN_WORK')::int as from_work,
      count(*) filter (where closed_from_stage = 'SUBMITTED_TO_TL')::int as from_submitted,
      count(*) filter (where closed_from_stage = 'PROBATION')::int as from_probation
      from app.application`;
    expect(Object.values(seen!).every((n) => Number(n) > 0)).toBe(true);
  });

  it('is unchanged by a second run', async () => {
    const snapshot = () => db.admin`select
      (select jsonb_agg(to_jsonb(i) order by i.id) from app.interview i) as interviews,
      (select jsonb_agg(to_jsonb(a) order by a.id) from app.application a) as applications`;
    const before = await snapshot();
    await seedDemoCandidates(db.source);
    expect(await snapshot()).toEqual(before);
  });
});

describe('reversibility of migration 0035', () => {
  it('rolls back with the documented statements, then re-applies and backfills closed_from_stage', async () => {
    const journal = JSON.parse(
      readFileSync(
        new URL(
          '../../server/db/migrations/meta/_journal.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ) as { entries: { tag: string; when: number }[] };
    const entry = journal.entries.find((e) => e.tag === MIGRATION_TAG);
    expect(entry, 'journal entry').toBeDefined();
    const sql = readFileSync(
      new URL(
        `../../server/db/migrations/${MIGRATION_TAG}.sql`,
        import.meta.url,
      ),
      'utf8',
    );
    expect(sql.split(SPLIT).length).toBeGreaterThan(10);

    const closedFrom = () =>
      db.admin`select id, closed_from_stage from app.application order by id`;
    const before = await closedFrom();
    expect(
      before.filter((r) => r.closed_from_stage !== null).length,
    ).toBeGreaterThan(0);

    await db.admin.begin(async (tx) => {
      await tx.unsafe('set local role app_migrator');
      for (const statement of COMMENTS_ROLLBACK) await tx.unsafe(statement);
      for (const statement of ROUTING_ROLLBACK) await tx.unsafe(statement);
      await tx.unsafe('drop index app.application_tl_recorded_idx');
      await tx.unsafe('alter table app.application drop column tl_decided_for');
      await tx.unsafe(
        'alter table app.app_user drop column invite_right_granted_at, drop column invite_right_granted_by',
      );
      await tx.unsafe('alter table app.user_invite drop column delegated');
      for (const statement of ROLLBACK) await tx.unsafe(statement);
      await tx.unsafe('reset role');
      await tx`delete from drizzle.__drizzle_migrations where created_at >= ${entry!.when}`;
    });
    const gone =
      await db.admin`select table_name, column_name from information_schema.columns
      where table_schema = 'app' and (table_name = 'interview'
        or column_name in ('closed_from_stage', 'handover_at', 'offered_to_team_lead', 'tl_decided_by'))`;
    expect(gone).toEqual([]);
    const [leftover] =
      await db.admin`select count(*)::int as n from pg_attribute a
      cross join lateral aclexplode(a.attacl) acl
      join pg_roles r on r.oid = acl.grantee and r.rolname = 'app_rw'
      where a.attrelid = 'app.application'::regclass and not a.attisdropped
        and a.attname in ('team_lead_id', 'max_stage_reached', 'tl_decision', 'tl_decided_at', 'submitted_at')`;
    expect(leftover).toEqual({ n: 0 });
    await migrateDatabase(db.source.DATABASE_MIGRATION_URL);
    expect(await closedFrom()).toEqual(before);
    const [recorded] =
      await db.admin`select count(*)::int as n from pg_indexes where schemaname = 'app' and indexname = 'application_tl_recorded_idx'`;
    expect(recorded).toEqual({ n: 1 });
    const [flags] =
      await db.admin`select count(*) filter (where offered_to_team_lead)::int as on_count
      from app.rejection_reason`;
    expect(flags).toEqual({ on_count: 3 });
    const [interviews] =
      await db.admin`select count(*)::int as n from app.interview`;
    expect(interviews).toEqual({ n: 0 });
  }, 60_000);
});
