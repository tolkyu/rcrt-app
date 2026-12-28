import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import type { ParameterOrJSON } from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../../server/db/schema';
import { seedDemo } from '../../server/db/seed/index';
import { seedPerf } from '../../server/db/seed/perf';
import {
  listDueOffers,
  lockOfferVersions,
} from '../../server/repositories/offer';
import { readOfferVersions } from '../../server/repositories/offer-read';
import { offerFixtures } from './offer-fixtures';
import { createTemporaryDatabase } from './temporary-database';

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

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let applicationId: string;
let fileId: string;
const captured: { query: string; params: ParameterOrJSON<never>[] }[] = [];
let orm: ReturnType<typeof drizzle<typeof schema>>;

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedPerf(db.source);
  const fix = await offerFixtures(db.admin);
  fileId = fix.fileId;
  await db.admin`insert into app.offer (application_id, version_no, status,
      created_by, salary_amount_minor, salary_currency, gross_net, pay_period,
      start_date, probation_days, letter_file_id, template_id, template_version,
      signer_id, signer_name, prepared_by, prepared_at, letter_date,
      validity_days, valid_through, valid_until, sent_by, sent_at, expired_at,
      accepted_at, confirmed_start_date, answered_on)
    select a.id, v.n,
      case when v.n = 1 then 'EXPIRED' when a.r % 2 = 0 then 'SENT'
        when a.r % 4 = 1 then 'ACCEPTED' else 'DRAFT' end,
      ${fix.userId}, 250000, 'USD', 'NET', 'MONTH', '2026-12-01', 90,
      ${fileId}, ${fix.letter.template_id}, 1, ${fix.userId}, 'Олена Тестова',
      ${fix.userId}, now(), '2026-11-20', 5, '2026-11-25',
      timestamptz '2026-11-25T22:00:00Z' + (a.r % 100) * interval '1 day',
      ${fix.userId}, now(), now(), now(), '2026-12-01', '2026-11-21'
    from (select id, row_number() over (order by id) as r from app.application
      order by id limit 2000) a
    cross join (values (1), (2)) v(n)`;
  await db.admin`vacuum (analyze) app.offer`;
  const [row] = await db.admin<{ application_id: string }[]>`select
    application_id from app.offer where status = 'SENT'
    order by valid_until, id limit 1`;
  applicationId = row!.application_id;
  orm = drizzle(db.runtime, {
    schema,
    logger: {
      logQuery: (query, params) =>
        captured.push({ query, params: params as ParameterOrJSON<never>[] }),
    },
  });
}, 600_000);
afterAll(() => db.drop());

async function explain(
  label: string,
  query: string,
  params: ParameterOrJSON<never>[],
  index: string,
) {
  const [row] = await db.runtime.unsafe(
    `explain (analyze, format json) ${query}`,
    params,
  );
  const [result] = row!['QUERY PLAN'] as [
    { Plan: PlanNode; 'Execution Time': number },
  ];
  const nodes = nodesOf(result.Plan);
  process.stdout.write(
    `PLAN ${label} ${result['Execution Time']} ms: ${nodes.map((n) => [n['Node Type'], n['Index Name'] ?? n['Relation Name']].filter(Boolean).join(' ')).join(' > ')}\n`,
  );
  expect(nodes.map((n) => n['Index Name'])).toContain(index);
  expect(
    nodes.filter(
      (n) =>
        n['Node Type'] === 'Seq Scan' &&
        ['application', 'offer'].includes(n['Relation Name'] ?? ''),
    ),
  ).toEqual([]);
  expect(result['Execution Time']).toBeLessThan(50);
}

async function explainLast(
  label: string,
  run: () => PromiseLike<unknown>,
  index: string,
) {
  captured.length = 0;
  await run();
  const { query, params } = captured.at(-1)!;
  await explain(label, query, params, index);
}

describe('offer query plans with 4000 versions [PERF-02, ADR-029 §15]', () => {
  it('reads the versions of a card', () =>
    explainLast(
      'card',
      () =>
        readOfferVersions(orm, applicationId, sql`true`, sql`true`, sql`true`),
      'offer_application_version_uq',
    ));

  it('locks the versions of an application', () =>
    explainLast(
      'lock',
      () => lockOfferVersions(orm, applicationId),
      'offer_application_version_uq',
    ));

  it('reads due offers for the job', () =>
    explainLast(
      'expiry',
      () => listDueOffers(orm, new Date('2026-11-25T22:00:00Z'), null, 500),
      'offer_expiry_idx',
    ));

  it.each([
    ['DRAFT', 'offer_one_draft_uq'],
    ['SENT', 'offer_one_sent_uq'],
    ['ACCEPTED', 'offer_one_accepted_uq'],
  ])('finds the %s version of an application', async (status, index) => {
    const [row] = await db.admin<{ application_id: string }[]>`select
      application_id from app.offer where status = ${status} limit 1`;
    await explain(
      status,
      `select id from app.offer where application_id = $1 and status = '${status}'`,
      [row!.application_id],
      index,
    );
  });

  it('finds whether a letter file is in use', () =>
    explain(
      'letter file',
      'select 1 from app.offer where letter_file_id = $1 limit 1',
      ['00000000-0000-0000-0000-000000000000'],
      'offer_letter_file_idx',
    ));
});
