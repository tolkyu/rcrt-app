import { readFileSync } from 'node:fs';
import { getTableColumns } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrateDatabase } from '../../server/db/migrate';
import * as schema from '../../server/db/schema';
import { seedDemoCandidates } from '../../server/db/seed/candidates';
import { seedDemo } from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { OFFER_ROLLBACK } from '../support/offer-rollback';
import { AT, offerFixtures, terms } from './offer-fixtures';
import { createTemporaryDatabase } from './temporary-database';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let fix: Awaited<ReturnType<typeof offerFixtures>>;
beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  fix = await offerFixtures(db.admin);
}, 120_000);
beforeEach(() => fix.reset());
afterAll(() => db.drop());

type Values = Record<string, string | number | null>;

async function insert(values: Values = {}) {
  const row = {
    application_id: await fix.nextApplication(),
    version_no: 1,
    created_by: fix.userId,
    ...terms,
    ...values,
  };
  const [created] = await db.runtime<
    { id: string; application_id: string }[]
  >`insert into app.offer ${db.runtime(row)} returning id, application_id`;
  return created!;
}

const outcomes = (): Record<string, Values> => ({
  SENT: {},
  ACCEPTED: {
    accepted_at: AT,
    confirmed_start_date: '2026-12-01',
    answered_on: '2026-11-21',
  },
  DECLINED: { declined_at: AT, decline_reason_code: 'SALARY_MISMATCH' },
  EXPIRED: { expired_at: AT },
  SUPERSEDED: { superseded_at: AT, superseded_cause: 'CLOSED' },
});

describe('offer constraints [OFFER-01..05, D158, D190, PROB-02]', () => {
  it.each([
    ['offer_status_chk', { status: 'OTHER' }],
    ['offer_version_no_chk', { version_no: 0 }],
    ['offer_salary_amount_chk', { salary_amount_minor: 0 }],
    ['offer_salary_present_chk', { salary_amount_minor: null }],
    ['offer_currency_chk', { salary_currency: 'GBP' }],
    ['offer_gross_net_chk', { gross_net: 'BOTH' }],
    ['offer_pay_period_chk', { pay_period: 'DAY' }],
    ['offer_probation_days_chk', { probation_days: 29 }],
    ['offer_probation_days_chk', { probation_days: 91 }],
    ['offer_additional_terms_chk', { additional_terms: 'а'.repeat(2001) }],
    ['offer_comment_chk', { decline_comment: 'а'.repeat(501) }],
    ['offer_comment_chk', { superseded_comment: 'а'.repeat(501) }],
    ['offer_letter_chk', { signer_name: 'Олена' }],
    ['offer_term_chk', { letter_date: '2026-11-20' }],
    ['offer_superseded_cause_chk', { superseded_cause: 'OTHER' }],
  ] as const)('refuses %s', async (constraint, values) => {
    await expect(insert(values)).rejects.toMatchObject({
      constraint_name: constraint,
    });
  });

  it('refuses a term that ends before the letter date', async () => {
    await expect(
      insert({ ...fix.term, valid_through: '2026-11-19' }),
    ).rejects.toMatchObject({ constraint_name: 'offer_term_chk' });
  });

  it('accepts the limits of length and probation', async () => {
    await insert({
      probation_days: 30,
      additional_terms: 'а'.repeat(2000),
      decline_comment: 'а'.repeat(500),
      superseded_comment: 'а'.repeat(500),
    });
  });

  it('needs the columns that each status uses', async () => {
    for (const [status, values] of Object.entries(outcomes())) {
      const full = {
        status,
        ...(status === 'SUPERSEDED' ? {} : fix.sent),
        ...values,
      };
      await insert(full);
      for (const key of Object.keys(values))
        await expect(insert({ ...full, [key]: null })).rejects.toMatchObject({
          code: '23514',
        });
    }
    for (const missing of [
      { sent_at: null },
      { sent_by: null },
      Object.fromEntries(Object.keys(fix.letter).map((key) => [key, null])),
      Object.fromEntries(Object.keys(fix.term).map((key) => [key, null])),
    ])
      await expect(
        insert({ status: 'SENT', ...fix.sent, ...missing }),
      ).rejects.toMatchObject({ constraint_name: 'offer_sent_chk' });
  });

  it('keeps one draft, one sent and one accepted version per application', async () => {
    const cases: [string, string, Values][] = [
      ['offer_one_draft_uq', 'DRAFT', {}],
      ['offer_one_sent_uq', 'SENT', fix.sent],
      [
        'offer_one_accepted_uq',
        'ACCEPTED',
        { ...fix.sent, ...outcomes().ACCEPTED },
      ],
    ];
    for (const [index, status, values] of cases) {
      const first = await insert({ status, ...values });
      const again = (version_no: number) =>
        insert({
          application_id: first.application_id,
          version_no,
          status,
          ...values,
        });
      await expect(again(2)).rejects.toMatchObject({ constraint_name: index });
      await expect(again(1)).rejects.toMatchObject({ code: '23505' });
    }
  });

  it('refuses an unknown decline reason', async () => {
    await expect(
      insert({ decline_reason_code: 'UNKNOWN' }),
    ).rejects.toMatchObject({ code: '23503' });
  });

  it('keeps one active template and unique names without case', async () => {
    const add = (name: string, is_active: boolean) =>
      db.runtime`insert into app.offer_template ${db.runtime({
        name,
        body: db.runtime.json({ type: 'doc' }),
        company_name: 'Тест',
        signer_title: 'Керівник HR',
        is_active,
        created_by: fix.userId,
        updated_by: fix.userId,
      })}`;
    await add('Основний', true);
    await expect(add('Другий', true)).rejects.toMatchObject({
      constraint_name: 'offer_template_active_uq',
    });
    await expect(add('основний', false)).rejects.toMatchObject({
      constraint_name: 'offer_template_name_uq',
    });
    await expect(
      db.runtime`update app.offer_template set body = '[]'::jsonb`,
    ).rejects.toMatchObject({ constraint_name: 'offer_template_body_chk' });
  });
});

const frozen: Values = {
  salary_amount_minor: 1,
  salary_currency: 'EUR',
  gross_net: 'GROSS',
  pay_period: 'YEAR',
  start_date: '2027-01-01',
  probation_days: 30,
  additional_terms: 'Інші умови',
  letter_file_id: null,
  template_version: 2,
  signer_name: 'Інше імʼя',
  prepared_at: '2026-11-21T10:00:00Z',
  letter_date: '2026-11-21',
  validity_days: 6,
  valid_through: '2026-11-26',
  valid_until: '2026-11-26T22:00:00Z',
};

describe('a version outside DRAFT never changes [OFFER-05]', () => {
  it.each(Object.keys(outcomes()))(
    'freezes the terms and letter of %s',
    async (status) => {
      const { id } = await insert({
        status,
        additional_terms: 'Умови',
        ...fix.sent,
        ...outcomes()[status],
      });
      for (const [column, value] of [
        ...Object.entries(frozen),
        ['status', 'DRAFT'],
      ])
        await expect(
          db.runtime`update app.offer set ${db.runtime({ [column!]: value! })} where id = ${id}`,
          column!,
        ).rejects.toMatchObject({ message: 'OFFER_VERSION_FROZEN' });
      await db.runtime`update app.offer set updated_at = now(),
        superseded_at = ${AT}, superseded_cause = 'NEW_VERSION' where id = ${id}`;
    },
  );

  it('lets a draft change', async () => {
    const { id } = await insert({ ...fix.letter, ...fix.term });
    await db.runtime`update app.offer set salary_amount_minor = 1,
      letter_file_id = null, template_id = null, template_version = null,
      signer_id = null, signer_name = null, prepared_by = null,
      prepared_at = null where id = ${id}`;
  });

  it('lets only a purge null the personal data of a frozen version', async () => {
    const { id } = await insert({
      status: 'SENT',
      additional_terms: 'Умови',
      ...fix.sent,
    });
    const clear = 'salary_amount_minor = null, additional_terms = null';
    await expect(
      db.admin.unsafe(`update app.offer set ${clear} where id = '${id}'`),
    ).rejects.toMatchObject({ message: 'OFFER_VERSION_FROZEN' });
    await expect(
      db.admin`update app.offer set purged_at = now(), salary_amount_minor = 1
        where id = ${id}`,
    ).rejects.toMatchObject({ message: 'OFFER_VERSION_FROZEN' });
    await db.admin.unsafe(
      `update app.offer set purged_at = now(), ${clear} where id = '${id}'`,
    );
  });
});

describe('offer grants [DG-17, VIS-01]', () => {
  it.each([
    'update app.offer set application_id = application_id',
    'update app.offer set version_no = version_no',
    'update app.offer set created_by = created_by',
    'update app.offer set purged_at = now()',
    'update app.offer_template set created_by = created_by',
    'delete from app.offer',
    'delete from app.offer_template',
    'truncate app.offer',
  ])('denies the runtime role: %s', async (statement) => {
    await expect(db.runtime.unsafe(statement)).rejects.toMatchObject({
      code: '42501',
    });
  });

  it('lets the runtime role read and write the granted columns', async () => {
    const { id } = await insert();
    await db.runtime`update app.offer set status = 'SUPERSEDED',
      superseded_at = now(), superseded_cause = 'CLOSED' where id = ${id}`;
    expect(
      await db.runtime`select id from app.offer where id = ${id}`,
    ).toHaveLength(1);
  });

  it('marks the purged columns as personal data', async () => {
    const marked = await db.admin<{ attname: string }[]>`select a.attname
      from pg_attribute a where a.attrelid = 'app.offer'::regclass
        and col_description(a.attrelid, a.attnum) = 'pii'`;
    const columns: Record<string, { name: string }> = getTableColumns(
      schema.offer,
    );
    expect(marked.map((row) => row.attname).sort()).toEqual(
      schema.offerPiiColumns.map((key) => columns[key]!.name).sort(),
    );
  });
});

describe('offer migration rollback [0048]', () => {
  it('rolls back and applies again', async () => {
    const journal = JSON.parse(
      readFileSync(
        new URL(
          '../../server/db/migrations/meta/_journal.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ) as { entries: { tag: string; when: number }[] };
    const entry = journal.entries.find((e) => e.tag === '0048_offer')!;
    await db.admin.begin(async (tx) => {
      await tx.unsafe('set local role app_migrator');
      for (const statement of OFFER_ROLLBACK) await tx.unsafe(statement);
      await tx.unsafe('reset role');
      await tx`delete from drizzle.__drizzle_migrations where created_at >= ${entry.when}`;
    });
    await migrateDatabase(db.source.DATABASE_MIGRATION_URL);
    expect(await db.admin`select 1 from app.offer`).toHaveLength(0);
  }, 60_000);
});
