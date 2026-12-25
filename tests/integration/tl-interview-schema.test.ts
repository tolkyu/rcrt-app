import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Sql, TransactionSql } from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DELIVERY_ATTEMPTS_MAX,
  DELIVERY_STATUSES,
  RESCHEDULE_CLOSED_REASONS,
  RESCHEDULE_STATUSES,
} from '../../lib/interview-options';
import { migrateDatabase } from '../../server/db/migrate';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { seedDemo } from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { COMMENTS_ROLLBACK } from '../support/comments-rollback';
import { ROUTING_ROLLBACK } from '../support/routing-rollback';
import { createTemporaryDatabase } from './temporary-database';

const MIGRATION_TAG = '0039_tl_interview_and_delivery';
const MEET = 'https://meet.google.com/abc-defg-hij';
const WHEN = '2026-11-20T10:00:00Z';
const SLOT = { startsAt: WHEN };
const TABLES = ['reschedule_request', 'notification_delivery'];
const ROLLBACK = [
  'DROP TABLE app.reschedule_request, app.notification_delivery',
  'DROP INDEX app.interview_calendar_idx',
  'ALTER TABLE app.interview DROP CONSTRAINT interview_tl_result_chk, DROP CONSTRAINT interview_id_application_uq, DROP COLUMN schedule_revision',
];

type Row = Record<string, unknown>;

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let applicationId: string;
let candidateId: string;
let userId: string;

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  const [row] = await db.admin`select a.id, a.candidate_id, a.owner_id
    from app.application a where a.stage = 'NEW' order by a.id limit 1`;
  applicationId = row!.id as string;
  candidateId = row!.candidate_id as string;
  userId = row!.owner_id as string;
}, 120_000);
afterAll(() => db.drop());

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

async function insert(
  tx: TransactionSql,
  table: string,
  values: Row,
): Promise<Row> {
  const prepared = Object.fromEntries(
    Object.entries(values).map(([key, value]) => [
      key,
      value !== null && typeof value === 'object'
        ? tx.json(value as never)
        : value,
    ]),
  );
  const [row] = await tx`insert into ${tx(`app.${table}`)} ${tx(
    prepared as never,
  )} returning *`;
  return row!;
}

const interviewValues = (extra: Row = {}): Row => ({
  application_id: applicationId,
  kind: 'TL_INTERVIEW',
  scheduled_at: WHEN,
  meet_url: MEET,
  interviewer_id: userId,
  ...extra,
});

async function requestValues(
  tx: TransactionSql,
  extra: Row = {},
): Promise<Row> {
  const interview = await insert(tx, 'interview', interviewValues());
  return {
    interview_id: interview.id,
    application_id: applicationId,
    requested_by: userId,
    slots: [SLOT],
    ...extra,
  };
}

const deliveryValues = (extra: Row = {}): Row => ({
  type: 'TL_INVITE',
  recipient_kind: 'CANDIDATE',
  recipient_candidate_id: candidateId,
  entity_type: 'interview',
  entity_id: randomUUID(),
  application_id: applicationId,
  revision: 1,
  next_attempt_at: WHEN,
  dedupe_key: randomUUID(),
  ...extra,
});

const requestState = (status: string): Row => ({
  status,
  counter_slots: status === 'PENDING_TL' ? [SLOT] : null,
  confirmed_slot_at: status === 'CONFIRMED' ? WHEN : null,
  closed_reason: status === 'CANCELLED' ? 'CLOSED' : null,
});

const deliveryState = (status: string): Row => ({
  status,
  next_attempt_at: status === 'PENDING' || status === 'RETRY' ? WHEN : null,
  manual_sent_on: status === 'SENT_MANUALLY' ? '2026-11-20' : null,
  manual_by: status === 'SENT_MANUALLY' ? userId : null,
});

const refusedRequest = (extra: Row) =>
  expect(
    db.admin.begin(async (tx) =>
      insert(tx, 'reschedule_request', await requestValues(tx, extra)),
    ),
  ).rejects;

const refusedDelivery = (extra: Row) =>
  expect(
    db.admin.begin((tx) =>
      insert(tx, 'notification_delivery', deliveryValues(extra)),
    ),
  ).rejects;

describe('interview additions [PIPE-04, RESCH-01]', () => {
  it('starts schedule_revision at 1 and refuses zero', async () => {
    const row = await rolledBack(db.admin, (tx) =>
      insert(tx, 'interview', interviewValues()),
    );
    expect(row.schedule_revision).toBe(1);
    await expect(
      db.admin.begin((tx) =>
        insert(tx, 'interview', interviewValues({ schedule_revision: 0 })),
      ),
    ).rejects.toMatchObject({
      code: '23514',
      constraint_name: 'interview_revision_chk',
    });
  });

  it('requires a result on a completed Team Lead interview, not on a screening', async () => {
    const completed = { status: 'COMPLETED', completed_at: WHEN };
    await expect(
      db.admin.begin((tx) =>
        insert(tx, 'interview', interviewValues(completed)),
      ),
    ).rejects.toMatchObject({
      code: '23514',
      constraint_name: 'interview_tl_result_chk',
    });
    for (const extra of [
      { ...completed, result: 'REJECT' },
      { ...completed, kind: 'SCREENING' },
    ])
      await expect(
        rolledBack(db.admin, (tx) =>
          insert(tx, 'interview', interviewValues(extra)),
        ),
      ).resolves.toMatchObject({ status: 'COMPLETED' });
  });

  it('indexes the calendar range over interviews that are not cancelled', async () => {
    const [row] = await db.admin`select indexdef from pg_indexes
      where schemaname = 'app' and indexname = 'interview_calendar_idx'`;
    expect(row!.indexdef).toContain(
      "btree (scheduled_at, id) WHERE (status <> 'CANCELLED'::text)",
    );
  });
});

describe('reschedule_request [RESCH-01, RESCH-02]', () => {
  it('applies defaults and accepts every status with its own fields', async () => {
    const row = await rolledBack(db.admin, async (tx) =>
      insert(tx, 'reschedule_request', await requestValues(tx)),
    );
    expect(row).toMatchObject({
      status: 'PENDING_RECRUITER',
      slots: [SLOT],
      counter_slots: null,
    });
    for (const status of RESCHEDULE_STATUSES)
      await expect(
        rolledBack(db.admin, async (tx) =>
          insert(
            tx,
            'reschedule_request',
            await requestValues(tx, requestState(status)),
          ),
        ),
      ).resolves.toMatchObject({ status });
    for (const closed_reason of RESCHEDULE_CLOSED_REASONS)
      await expect(
        rolledBack(db.admin, async (tx) =>
          insert(
            tx,
            'reschedule_request',
            await requestValues(tx, { status: 'CANCELLED', closed_reason }),
          ),
        ),
      ).resolves.toMatchObject({ closed_reason });
  });

  it('accepts three slots and three counter slots', async () => {
    const slots = [SLOT, SLOT, SLOT];
    await expect(
      rolledBack(db.admin, async (tx) =>
        insert(
          tx,
          'reschedule_request',
          await requestValues(tx, { slots, counter_slots: slots }),
        ),
      ),
    ).resolves.toMatchObject({ slots, counter_slots: slots });
  });

  it.each([
    ['unknown status', { status: 'DONE' }, 'reschedule_status_chk'],
    ['no slots', { slots: [] }, 'reschedule_slots_chk'],
    ['four slots', { slots: [SLOT, SLOT, SLOT, SLOT] }, 'reschedule_slots_chk'],
    ['slots that are not an array', { slots: SLOT }, 'reschedule_slots_chk'],
    ['empty counter slots', { counter_slots: [] }, 'reschedule_counter_chk'],
    [
      'counter slots that are not an array',
      { counter_slots: SLOT },
      'reschedule_counter_chk',
    ],
    [
      'PENDING_TL without counter slots',
      { status: 'PENDING_TL' },
      'reschedule_pending_tl_chk',
    ],
    [
      'CONFIRMED without a time',
      { status: 'CONFIRMED' },
      'reschedule_confirmed_chk',
    ],
    [
      'a confirmed time while pending',
      { confirmed_slot_at: WHEN },
      'reschedule_confirmed_chk',
    ],
    [
      'CANCELLED without a reason',
      { status: 'CANCELLED' },
      'reschedule_closed_chk',
    ],
    [
      'a reason while pending',
      { closed_reason: 'CLOSED' },
      'reschedule_closed_chk',
    ],
    [
      'an unknown reason',
      { status: 'CANCELLED', closed_reason: 'OTHER' },
      'reschedule_closed_chk',
    ],
  ])('refuses %s', async (_, extra, constraint) => {
    await refusedRequest(extra).toMatchObject({
      code: '23514',
      constraint_name: constraint,
    });
  });

  it.each(['interview_id', 'application_id', 'requested_by', 'answered_by'])(
    'refuses an unknown %s',
    async (column) => {
      await refusedRequest({ [column]: randomUUID() }).toMatchObject({
        code: '23503',
      });
    },
  );

  it('refuses a request whose application is not the one of its interview', async () => {
    const [other] = await db.admin`select id from app.application
      where id <> ${applicationId} order by id limit 1`;
    await refusedRequest({ application_id: other!.id }).toMatchObject({
      code: '23503',
      constraint_name: 'reschedule_request_interview_application_fk',
    });
  });

  it('allows one pending request per interview and any number of closed ones', async () => {
    await expect(
      db.admin.begin(async (tx) => {
        const values = await requestValues(tx);
        await insert(tx, 'reschedule_request', values);
        await insert(tx, 'reschedule_request', {
          ...values,
          ...requestState('PENDING_TL'),
        });
      }),
    ).rejects.toMatchObject({
      code: '23505',
      constraint_name: 'reschedule_pending_uq',
    });
    await expect(
      rolledBack(db.admin, async (tx) => {
        const values = await requestValues(tx);
        for (const status of ['CANCELLED', 'CONFIRMED', 'PENDING_RECRUITER'])
          await insert(tx, 'reschedule_request', {
            ...values,
            ...requestState(status),
          });
        const [count] =
          await tx`select count(*)::int as n from app.reschedule_request`;
        return count;
      }),
    ).resolves.toEqual({ n: 3 });
  });
});

describe('notification_delivery [PIPE-05, D200]', () => {
  it('applies defaults', async () => {
    const row = await rolledBack(db.admin, (tx) =>
      insert(tx, 'notification_delivery', deliveryValues()),
    );
    expect(row).toMatchObject({
      channel: 'EMAIL',
      status: 'PENDING',
      attempts: 0,
      params: {},
    });
  });

  it('accepts every status with its due and manual fields', async () => {
    for (const status of DELIVERY_STATUSES)
      await expect(
        rolledBack(db.admin, (tx) =>
          insert(
            tx,
            'notification_delivery',
            deliveryValues(deliveryState(status)),
          ),
        ),
      ).resolves.toMatchObject({ status });
  });

  it('accepts a staff recipient, another channel and the last attempt', async () => {
    await expect(
      rolledBack(db.admin, (tx) =>
        insert(
          tx,
          'notification_delivery',
          deliveryValues({
            recipient_kind: 'USER',
            recipient_user_id: userId,
            recipient_candidate_id: null,
            channel: 'TELEGRAM',
            attempts: DELIVERY_ATTEMPTS_MAX,
          }),
        ),
      ),
    ).resolves.toMatchObject({ recipient_kind: 'USER' });
  });

  it.each([
    ['unknown status', { status: 'QUEUED', next_attempt_at: null }, 'status'],
    ['unknown recipient kind', { recipient_kind: 'GROUP' }, 'recipient'],
    ['no recipient', { recipient_candidate_id: null }, 'recipient'],
    ['two recipients', { recipient_user_id: '$USER' }, 'recipient'],
    ['a user kind with a candidate', { recipient_kind: 'USER' }, 'recipient'],
    ['PENDING without a due time', { next_attempt_at: null }, 'due'],
    ['a due time on SENT', { status: 'SENT' }, 'due'],
    [
      'SENT_MANUALLY without a date',
      { status: 'SENT_MANUALLY', next_attempt_at: null, manual_by: '$USER' },
      'manual',
    ],
    [
      'SENT_MANUALLY without a person',
      {
        status: 'SENT_MANUALLY',
        next_attempt_at: null,
        manual_sent_on: '2026-11-20',
      },
      'manual',
    ],
    ['a manual date while pending', { manual_sent_on: '2026-11-20' }, 'manual'],
    ['a manual person while pending', { manual_by: '$USER' }, 'manual'],
    ['negative attempts', { attempts: -1 }, 'attempts'],
    ['too many attempts', { attempts: DELIVERY_ATTEMPTS_MAX + 1 }, 'attempts'],
  ])('refuses %s', async (_, extra, name) => {
    const resolved = Object.fromEntries(
      Object.entries(extra).map(([key, value]) => [
        key,
        value === '$USER' ? userId : value,
      ]),
    );
    await refusedDelivery(resolved).toMatchObject({
      code: '23514',
      constraint_name: `delivery_${name}_chk`,
    });
  });

  it.each(['application_id', 'recipient_candidate_id'])(
    'refuses an unknown %s',
    async (column) => {
      await refusedDelivery({ [column]: randomUUID() }).toMatchObject({
        code: '23503',
      });
    },
  );

  it.each([
    ['dedupe_key', 'notification_delivery_dedupe_uq'],
    ['provider_message_id', 'notification_delivery_provider_uq'],
  ])('keeps %s unique', async (column, constraint) => {
    const value = randomUUID();
    await expect(
      db.admin.begin(async (tx) => {
        for (let i = 0; i < 2; i += 1)
          await insert(
            tx,
            'notification_delivery',
            deliveryValues({ [column]: value }),
          );
      }),
    ).rejects.toMatchObject({ code: '23505', constraint_name: constraint });
  });

  it('holds no column for an address, a name, a subject or a body', async () => {
    const rows =
      await db.admin`select column_name from information_schema.columns
      where table_schema = 'app' and table_name = 'notification_delivery'`;
    expect(
      rows
        .map((r) => r.column_name as string)
        .filter((name) =>
          /email|address|name|subject|body|text|url/.test(name),
        ),
    ).toEqual([]);
  });
});

describe('foreign keys, grants and row-level security [VIS-01, DG-17]', () => {
  it('restricts every reference of the new tables', async () => {
    const rows = await db.admin`select confdeltype from pg_constraint
      where conrelid in ('app.reschedule_request'::regclass, 'app.notification_delivery'::regclass)
        and contype = 'f'`;
    expect(rows.map((r) => r.confdeltype)).toEqual(Array(8).fill('r'));
  });

  it('enables RLS and gives nothing to PUBLIC, anon or authenticated', async () => {
    for (const table of TABLES) {
      const [row] = await db.admin`select relrowsecurity from pg_class
        where oid = ${`app.${table}`}::regclass`;
      expect(row, table).toEqual({ relrowsecurity: true });
      for (const role of ['public', 'anon', 'authenticated']) {
        const [grant] = await db.admin`select has_table_privilege(${role},
          ${`app.${table}`}, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') as allowed`;
        expect(grant, `${role}:${table}`).toEqual({ allowed: false });
      }
    }
  });

  it('lets the runtime role insert, read and move the state columns', async () => {
    const [other] = await db.admin`select id from app.candidate
      where id <> ${candidateId} order by id limit 1`;
    await rolledBack(db.runtime, async (tx) => {
      const request = await insert(
        tx,
        'reschedule_request',
        await requestValues(tx),
      );
      await tx`update app.reschedule_request set status = 'CONFIRMED',
        counter_slots = ${tx.json([SLOT])}, confirmed_slot_at = now(),
        answered_by = ${userId}, answered_at = now(), closed_reason = null,
        updated_at = now() where id = ${request.id as string}`;
      await tx`update app.interview set schedule_revision = schedule_revision + 1
        where id = ${request.interview_id as string}`;
      const delivery = await insert(
        tx,
        'notification_delivery',
        deliveryValues(),
      );
      await tx`update app.notification_delivery set status = 'SENT_MANUALLY',
        reason_code = null, attempts = 1, next_attempt_at = null,
        provider_message_id = 'p-1', last_error_code = null,
        manual_sent_on = '2026-11-20', manual_by = ${userId}, sent_at = now(),
        recipient_candidate_id = ${other!.id as string}, updated_at = now()
        where id = ${delivery.id as string}`;
    });
  });

  it.each([
    'delete from app.reschedule_request',
    'delete from app.notification_delivery',
    'update app.reschedule_request set interview_id = interview_id',
    'update app.reschedule_request set application_id = application_id',
    'update app.reschedule_request set requested_by = requested_by',
    'update app.reschedule_request set slots = slots',
    'update app.notification_delivery set type = type',
    'update app.notification_delivery set recipient_user_id = null',
    'update app.notification_delivery set application_id = application_id',
    'update app.notification_delivery set entity_id = entity_id',
    'update app.notification_delivery set revision = revision',
    'update app.notification_delivery set params = params',
    'update app.notification_delivery set dedupe_key = dedupe_key',
  ])('denies the runtime role: %s', async (statement) => {
    await expect(
      db.runtime.begin((tx) => tx.unsafe(statement)),
    ).rejects.toMatchObject({ code: '42501' });
  });
});

describe('reversibility of migration 0039', () => {
  it('rolls back with the documented statements and re-applies over existing interviews', async () => {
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
    const interviews = () =>
      db.admin`select id, status, scheduled_at, schedule_revision from app.interview order by id`;
    const before = await interviews();
    expect(before.length).toBeGreaterThan(0);

    await db.admin.begin(async (tx) => {
      await tx.unsafe('set local role app_migrator');
      for (const statement of COMMENTS_ROLLBACK) await tx.unsafe(statement);
      for (const statement of ROUTING_ROLLBACK) await tx.unsafe(statement);
      for (const statement of ROLLBACK) await tx.unsafe(statement);
      await tx.unsafe('alter table app.application drop column tl_decided_for');
      await tx.unsafe(
        'alter table app.app_user drop column invite_right_granted_at, drop column invite_right_granted_by',
      );
      await tx.unsafe('alter table app.user_invite drop column delegated');
      await tx.unsafe(
        'alter table app.interview drop column result_recorded_for',
      );
      await tx.unsafe('reset role');
      await tx`delete from drizzle.__drizzle_migrations where created_at >= ${entry!.when}`;
    });
    const gone = await db.admin`select table_name, column_name
      from information_schema.columns where table_schema = 'app'
        and (table_name = any(${TABLES}) or column_name = 'schedule_revision')`;
    expect(gone).toEqual([]);

    await migrateDatabase(db.source.DATABASE_MIGRATION_URL);
    expect(await interviews()).toEqual(before);
    const [restored] = await db.admin`select count(*)::int as n from pg_class
      where relnamespace = 'app'::regnamespace and relname = any(${[...TABLES, 'interview_calendar_idx']})`;
    expect(restored).toEqual({ n: 3 });
  }, 60_000);
});
