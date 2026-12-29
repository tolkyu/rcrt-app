import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import { parseCandidateSearch } from '../../lib/candidate-search';
import type { ParameterOrJSON } from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applicationReadWhere,
  candidatePoolVisibleWhere,
  candidateReadWhere,
  candidateRowReadWhere,
  candidateSearchWhere,
  vacancyApplicationRowReadWhere,
} from '../../server/authz/candidate-scope';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import * as schema from '../../server/db/schema';
import {
  perfUserId,
  perfVerticalId,
  seedPerf,
} from '../../server/db/seed/perf';
import {
  vacancyHistoryWhere,
  vacancyReadWhere,
} from '../../server/authz/vacancy-scope';
import { listVacancyApplications } from '../../server/repositories/vacancy-application';
import { listVacancyPoolCandidates } from '../../server/repositories/vacancy-pool';
import { listCloneSuggestionRows } from '../../server/repositories/clone-suggestion';
import { vacancyHistoryQuery } from '../../server/repositories/vacancy-history';
import { allowHandMadeApplications } from '../support/hand-made-applications';
import { createTemporaryDatabase } from './temporary-database';
import { rewound } from '../support/rewound';

const HOT_APPLICATIONS = 5_000;
const SOURCE_REJECTIONS = 150;
const EXPLAIN_RUNS = 3;
const SHARED_BUFFER_CEILING = {
  HEAD_RECRUITER: { active: 245, closed: 310 },
  RECRUITER: { active: 370, closed: 500 },
} as const;

const POOL_BUFFER_CEILING = 4_500;
const HISTORY_BUFFER_CEILING = 19_000;
let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let hotVacancyId: string;
let captured: { query: string; params: unknown[] } | null = null;

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedPerf(db.source);
  await allowHandMadeApplications(db.admin);
  const [vacancy] = await db.admin`select v.id from app.vacancy v
    where v.vertical_id = ${perfVerticalId(0)} and v.status = 'OPEN' and v.deleted_at is null
    order by v.public_no limit 1`;
  hotVacancyId = vacancy!.id as string;
  await db.admin`insert into app.application (candidate_id, vacancy_id, vertical_id, stage, max_stage_reached,
      owner_id, sourcer_id, source_type, stage_entered_at, last_activity_at, closed_at, closed_reason_code)
    select c.id, ${hotVacancyId}::uuid, c.vertical_id,
      case when c.n % 4 = 0 then 'WITHDRAWN' else 'NEW' end, 1,
      ${perfUserId(0, 'RECRUITER', 0)}::uuid, ${perfUserId(0, 'RECRUITER', 0)}::uuid, 'DIRECT',
      now(), now() - (c.n % 700) * interval '1 hour',
      case when c.n % 4 = 0 then now() end, null
    from (select id, vertical_id, row_number() over (order by public_no) as n from app.candidate
      where vertical_id = ${perfVerticalId(0)} and deleted_at is null and purged_at is null
      order by public_no limit ${HOT_APPLICATIONS}) c`;
  await db.admin`insert into app.entity_event (occurred_at, actor_id, actor_kind, type, vertical_id, vacancy_id,
      candidate_id, application_id, subject_type, subject_id, payload)
    select a.last_activity_at - (n.n * interval '1 minute'), a.owner_id, 'USER',
      case when n.n = 0 then 'application.stage_changed' else 'application.created' end,
      a.vertical_id, a.vacancy_id, a.candidate_id, a.id, 'application', a.id::text, '{"v":1}'::jsonb
    from app.application a cross join generate_series(0, 1) as n(n) where a.vacancy_id = ${hotVacancyId}::uuid`;
  await db.admin`vacuum (analyze) app.application, app.entity_event`;
}, 300_000);
afterAll(() => db.drop());

const authOf = (role: 'HEAD_RECRUITER' | 'RECRUITER', member = 0) =>
  buildAuthContext({
    userId: perfUserId(0, 'RECRUITER', member) as UserId,
    roles: [{ role, verticalId: perfVerticalId(0) }],
    aal: 'aal2',
    timezone: 'Europe/Kyiv',
  });

const scopes = (role: 'HEAD_RECRUITER' | 'RECRUITER') => {
  const auth = authOf(role);
  return {
    scope: vacancyApplicationRowReadWhere(auth),
    candidateReadable: candidateRowReadWhere(auth),
  };
};

interface PlanNode {
  'Node Type': string;
  'Index Name'?: string;
  'Relation Name'?: string;
  'Actual Rows'?: number;
  'Shared Hit Blocks'?: number;
  'Shared Read Blocks'?: number;
  Plans?: PlanNode[];
}

async function explain(run: () => Promise<unknown>) {
  captured = null;
  await run();
  const { query, params } = captured!;
  const runs: { Plan: PlanNode; 'Execution Time': number }[] = [];
  for (let attempt = 0; attempt < EXPLAIN_RUNS; attempt++) {
    const [row] = await db.runtime.unsafe(
      `explain (analyze, buffers, format json) ${query}`,
      params as ParameterOrJSON<never>[],
    );
    runs.push(
      (
        row!['QUERY PLAN'] as { Plan: PlanNode; 'Execution Time': number }[]
      )[0]!,
    );
  }
  const root = runs.reduce((best, run) =>
    run['Execution Time'] < best['Execution Time'] ? run : best,
  );
  const nodes: PlanNode[] = [];
  const walk = (node: PlanNode) => {
    nodes.push(node);
    node.Plans?.forEach(walk);
  };
  walk(root.Plan);
  const buffers =
    root.Plan['Shared Hit Blocks']! + root.Plan['Shared Read Blocks']!;
  return { nodes, ms: root['Execution Time'], buffers };
}

const page = (
  role: 'HEAD_RECRUITER' | 'RECRUITER',
  state: 'active' | 'closed',
) =>
  listVacancyApplications(
    drizzle(db.runtime, {
      schema,
      logger: {
        logQuery: (query, params) => {
          captured = { query, params };
        },
      },
    }),
    {
      vacancyId: hotVacancyId,
      ...scopes(role),
      state,
      cursor: null,
      limit: 26,
    },
  );

const history = (role: 'HEAD_RECRUITER' | 'RECRUITER', member = 0) => {
  const auth = authOf(role, member);
  return vacancyHistoryQuery(
    drizzle(db.runtime, {
      schema,
      logger: {
        logQuery: (query, params) => {
          captured = { query, params };
        },
      },
    }),
    {
      scope: vacancyHistoryWhere(auth, {
        id: hotVacancyId,
        verticalId: perfVerticalId(0),
      }),
      candidateReadable: candidateRowReadWhere(auth),
      vacancyReadable: vacancyReadWhere(auth),
      cursor: null,
      limit: 31,
    },
  );
};

const pool = (role: 'HEAD_RECRUITER' | 'RECRUITER', q: string | null) => {
  const auth = authOf(role);
  const parsed = q ? parseCandidateSearch(q) : null;
  return listVacancyPoolCandidates(
    drizzle(db.runtime, {
      schema,
      logger: {
        logQuery: (query, params) => {
          captured = { query, params };
        },
      },
    }),
    {
      verticalId: perfVerticalId(0),
      readable: candidateReadWhere(auth),
      poolVisible: candidatePoolVisibleWhere(auth),
      search:
        parsed && parsed.kind !== 'TOO_SHORT'
          ? candidateSearchWhere(auth, parsed)
          : null,
      cursor: null,
      limit: 21,
    },
  );
};

const suggestions = (role: 'HEAD_RECRUITER' | 'RECRUITER') => {
  const auth = authOf(role);
  return listCloneSuggestionRows(
    drizzle(db.runtime, {
      schema,
      logger: {
        logQuery: (query, params) => {
          captured = { query, params };
        },
      },
    }),
    {
      sourceId: hotVacancyId,
      cloneId: randomUUID(),
      verticalId: perfVerticalId(0),
      readable: candidateRowReadWhere(auth),
      applications: applicationReadWhere(auth),
      poolVisible: candidatePoolVisibleWhere(auth),
      cursor: null,
      limit: 21,
    },
  );
};

describe('clone suggestion plan at PERF-01 volume [STORY-VAC-05-1, PERF-02]', () => {
  beforeAll(async () => {
    await rewound(
      db.admin,
      (
        tx,
      ) => tx`update app.application set stage = 'REJECTED', closed_at = now() - interval '1 day',
      closed_reason_code = 'TL_DECLINED_PROFILE' where id in (select id from app.application
        where vacancy_id = ${hotVacancyId}::uuid and stage = 'WITHDRAWN' order by id limit ${SOURCE_REJECTIONS})`,
    );
    await db.admin`vacuum (analyze) app.application`;
  }, 120_000);

  for (const role of ['HEAD_RECRUITER', 'RECRUITER'] as const)
    it(`${role} reads one page of the source without a sequential scan of applications`, async () => {
      const { nodes, ms } = await explain(() => suggestions(role));
      const scans = nodes
        .filter((node) => node['Node Type'] === 'Seq Scan')
        .map((node) => node['Relation Name']);
      expect(scans).not.toContain('application');
      expect(scans).not.toContain('polygraph');
      expect(ms).toBeLessThan(50);
    });
});

describe('vacancy pool picker plan at PERF-01 volume [STORY-CAND-03-3, PERF-02]', () => {
  for (const role of ['HEAD_RECRUITER', 'RECRUITER'] as const)
    for (const q of [null, 'Олекс'])
      it(`${role} reads one pool page${q ? ' with a search' : ''} within budget`, async () => {
        const { ms, buffers } = await explain(() => pool(role, q));
        expect(ms).toBeLessThan(50);
        expect(buffers).toBeLessThan(POOL_BUFFER_CEILING);
        expect(ms).toBeLessThan(50);
      });
});

describe('vacancy history plan at PERF-01 volume [STORY-VAC-04-5, PERF-02]', () => {
  for (const role of ['HEAD_RECRUITER', 'RECRUITER'] as const)
    it(`${role} reads one page of the history of a vacancy with ${HOT_APPLICATIONS} applications within budget`, async () => {
      const { nodes, ms, buffers } = await explain(() => history(role));
      expect(buffers).toBeLessThan(HISTORY_BUFFER_CEILING);
      if (role === 'HEAD_RECRUITER')
        expect(
          nodes.find(
            (node) => node['Index Name'] === 'entity_event_vacancy_idx',
          )?.['Node Type'],
        ).toBe('Index Scan');
      expect(ms).toBeLessThan(50);
    });

  it('a recruiter who owns none of the applications reads the history without a set-wide visibility check', async () => {
    const { ms } = await explain(() => history('RECRUITER', 1));
    expect(ms).toBeLessThan(50);
  });
});

describe('vacancy application list plan at PERF-01 volume [STORY-VAC-04-3, PERF-02]', () => {
  for (const role of ['HEAD_RECRUITER', 'RECRUITER'] as const)
    for (const state of ['active', 'closed'] as const)
      it(`${role} reads one ${state} page of a vacancy with ${HOT_APPLICATIONS} applications within budget`, async () => {
        const { nodes, ms, buffers } = await explain(() => page(role, state));
        const walk = nodes.find(
          (node) => node['Index Name'] === 'application_vacancy_activity_idx',
        );
        expect(walk?.['Node Type']).toBe('Index Scan');
        expect(walk?.['Actual Rows']).toBe(26);
        const probationRead = nodes.filter(
          (node) =>
            node['Relation Name'] === 'probation' ||
            node['Index Name'] === 'probation_application_uq',
        );
        expect(probationRead.map((node) => node['Index Name'])).toContain(
          'probation_application_uq',
        );
        expect(probationRead.map((node) => node['Node Type'])).not.toContain(
          'Seq Scan',
        );
        const limit = nodes.find((node) => node['Node Type'] === 'Limit');
        expect(limit?.Plans?.map((node) => node['Node Type'])).not.toContain(
          'Sort',
        );
        expect(ms).toBeLessThan(50);
        expect(buffers).toBeLessThan(SHARED_BUFFER_CEILING[role][state]);
      });
});
