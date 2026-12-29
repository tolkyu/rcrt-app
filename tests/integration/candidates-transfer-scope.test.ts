import { randomUUID } from 'node:crypto';
import { isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { CANDIDATE_OPTIONS_MAX } from '../../lib/candidate-options';
import { candidateListScopes } from '../../server/authz/candidate-scope';
import { listCandidateVacancies } from '../../server/repositories/candidate';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import {
  candidateFilterOptionsSchema,
  candidateListQuerySchema,
  candidateSearchBodySchema,
  type CandidatePage,
} from '../../lib/schemas/candidate';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { fixedClock } from '../../server/domain/clock';
import { NotFoundError } from '../../server/http/errors';
import {
  getCandidateFilterOptions,
  listCandidatePage,
  searchCandidatePage,
} from '../../server/services/candidate';
import {
  getCandidateCard,
  getCandidateHistory,
} from '../../server/services/candidate-card';
import {
  DEMO_CANDIDATES,
  demoApplicationId,
  demoCandidateId,
  seedDemoCandidates,
} from '../../server/db/seed/candidates';
import {
  DEMO_USERS,
  DEMO_VERTICALS,
  demoId,
  seedDemo,
} from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import { rewound } from '../support/rewound';
import { allowHandMadeApplications } from '../support/hand-made-applications';
import { createTemporaryDatabase } from './temporary-database';

/** D144(3), D146: after a transfer, an application of the old vertical grants no read and shows on no card except Admin's. */
let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
const G = DEMO_VERTICALS.gambling;
const C = DEMO_VERTICALS.crypto;
const userId = (email: string) => demoId(`user:${email}`);
const keyOf = new Map(
  DEMO_CANDIDATES.map((c) => [demoCandidateId(c.key), c.key]),
);
const XT = demoCandidateId('transferred');
const G_APP = demoApplicationId('transferred', 0);
const K_APP = randomUUID();
const BASE = new Date(FIXED_CLOCK_ISO).getTime();
let windows = 0;

const both = (role: string) => [
  { role, verticalId: G },
  { role, verticalId: C },
];
const only = (role: string, verticalId: string) => [{ role, verticalId }];

function context(
  email: string,
  roles: readonly { role: string; verticalId: string | null }[],
): RequestContext {
  windows += 1;
  return {
    requestId: randomUUID(),
    ip: null,
    userAgent: null,
    mutationId: null,
    identity: {
      authUserId: randomUUID(),
      sessionId: randomUUID(),
      aal: 'aal2',
    },
    auth: buildAuthContext({
      userId: userId(email) as UserId,
      roles,
      aal: 'aal2',
      timezone: 'Europe/Kyiv',
    }),
    db: drizzle(db.runtime, { schema }),
    clock: fixedClock(new Date(BASE + windows * 60_000)),
  };
}
const admin = () =>
  context(
    'admin@demo',
    DEMO_USERS.find((u) => u.email === 'admin@demo')!.roles,
  );

const keys = (page: CandidatePage) =>
  page.items.map((item) => keyOf.get(item.id) ?? item.id).sort();
const list = (ctx: RequestContext, query: Record<string, unknown> = {}) =>
  listCandidatePage(ctx, candidateListQuerySchema.parse(query));
const find = (ctx: RequestContext, q: string) =>
  searchCandidatePage(ctx, candidateSearchBodySchema.parse({ q, filters: {} }));

let phone: string;
let freshOwner: string;
let lonelyVacancy: string;

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
  await allowHandMadeApplications(db.admin);
  const [row] =
    await db.admin`select phone_e164 from app.candidate where id = ${XT}`;
  phone = (row!.phone_e164 as string).replace(/\D/g, '');
  const [owner] =
    await db.admin`insert into app.app_user (email, full_name) values ('xt.owner@fixture.test', 'Власник Яценко') returning id`;
  freshOwner = owner!.id as string;
  await db.admin`update app.candidate set owner_id = ${freshOwner} where id = ${XT}`;
  const [lonely] = await db.admin`select v.id from app.vacancy v
    where v.vertical_id = ${G} and v.deleted_at is null
      and not exists (select 1 from app.application a where a.vacancy_id = v.id)
    order by v.id limit 1`;
  lonelyVacancy = lonely!.id as string;
  await db.admin`update app.application set vacancy_id = ${lonelyVacancy}, owner_id = ${userId('recruiter2.gambling@demo')} where id = ${G_APP}`;
}, 120_000);
afterAll(() => db.drop());

const callers = {
  HR: () => context('hr@demo', both('HR')),
  'Head HR': () => context('head.hr@demo', both('HEAD_HR')),
  'Team Lead': () => context('vasyl.tl@demo', both('TEAM_LEAD')),
  'Recruiter through an application only': () =>
    context('recruiter2.gambling@demo', both('RECRUITER')),
};
const singles = (name: keyof typeof callers) => {
  const mk = {
    HR: (v: string) => context('hr@demo', only('HR', v)),
    'Head HR': (v: string) => context('head.hr@demo', only('HEAD_HR', v)),
    'Team Lead': (v: string) => context('vasyl.tl@demo', only('TEAM_LEAD', v)),
    'Recruiter through an application only': (v: string) =>
      context('recruiter2.gambling@demo', only('RECRUITER', v)),
  }[name];
  return [mk(G), mk(C)] as const;
};
const names = Object.keys(callers) as (keyof typeof callers)[];

describe('a candidate transferred to Крипто is invisible through its old-vertical application [D144, D146, SEC-ADR-021 case 7]', () => {
  it.each(names)(
    '%s with both verticals: list, filters and search',
    async (name) => {
      const ctx = callers[name];
      expect(keys(await list(ctx()))).not.toContain('transferred');
      expect(keys(await list(ctx(), { verticalId: C }))).not.toContain(
        'transferred',
      );
      expect(
        keys(await list(ctx(), { stage: ['POLYGRAPH', 'REJECTED'] })),
      ).not.toContain('transferred');
      expect(keys(await find(ctx(), 'Яценко'))).toEqual([]);
      expect(keys(await find(ctx(), phone))).toEqual([]);
    },
  );

  it.each(names)(
    '%s with both verticals: card and history are 404',
    async (name) => {
      const ctx = callers[name];
      await expect(getCandidateCard(ctx(), XT)).rejects.toBeInstanceOf(
        NotFoundError,
      );
      await expect(
        getCandidateHistory(ctx(), XT, { filter: 'all' }),
      ).rejects.toBeInstanceOf(NotFoundError);
    },
  );

  it.each(names)(
    '%s with both verticals: filter options leave the candidate out',
    async (name) => {
      const options = await getCandidateFilterOptions(callers[name]());
      expect(options.owners.map((owner) => owner.id)).not.toContain(freshOwner);
      expect(options.vacancies.map((v) => v.id)).not.toContain(lonelyVacancy);
    },
  );

  it.each(names)(
    '%s with both verticals reads exactly what each single vertical reads, closed applications of the current vertical included',
    async (name) => {
      const [inG, inC] = singles(name);
      const union = [...keys(await list(inG)), ...keys(await list(inC))].sort();
      expect(union.length).toBeGreaterThan(0);
      expect(keys(await list(callers[name]()))).toEqual(union);
    },
  );

  it.each(names)(
    '%s with both verticals opens every readable card with the applications the matching single vertical shows',
    async (name) => {
      const [inG, inC] = singles(name);
      const [pageG, pageC] = [await list(inG), await list(inC)];
      const cards = async (ctx: RequestContext, page: CandidatePage) =>
        Promise.all(
          page.items.map(async (item): Promise<[string, string[]]> => [
            item.id,
            (await getCandidateCard(ctx, item.id)).applications.map(
              (a) => a.id,
            ),
          ]),
        );
      const expected = [
        ...(await cards(inG, pageG)),
        ...(await cards(inC, pageC)),
      ];
      expect(expected.length).toBeGreaterThan(0);
      const bothCtx = callers[name]();
      for (const [id, applications] of expected) {
        const card = await getCandidateCard(bothCtx, id);
        expect(card.applications.map((a) => a.id)).toEqual(applications);
      }
    },
  );

  it('Admin reads the card, history, list, search and options of the transferred candidate', async () => {
    const card = await getCandidateCard(admin(), XT);
    expect(card.applications.map((a) => a.id)).toEqual([G_APP]);
    const history = await getCandidateHistory(admin(), XT, { filter: 'all' });
    expect(history.items.some((i) => i.applicationId === G_APP)).toBe(true);
    expect(keys(await list(admin(), { verticalId: C }))).toContain(
      'transferred',
    );
    expect(keys(await find(admin(), phone))).toEqual(['transferred']);
    const options = await getCandidateFilterOptions(admin());
    expect(options.owners.map((owner) => owner.id)).toContain(freshOwner);
    expect(options.vacancies.map((v) => v.id)).toContain(lonelyVacancy);
  });
});

describe('the applications and events a card shows follow the candidate vertical [D146]', () => {
  const rec1 = userId('recruiter1.gambling@demo');
  const recC = userId('recruiter.crypto@demo');
  const leadC = userId('tl.crypto@demo');
  const view = {
    'Head Recruiter': () =>
      context('head.recruiter.gambling@demo', both('HEAD_RECRUITER')),
    Recruiter: () => context('recruiter1.gambling@demo', both('RECRUITER')),
    HR: callers.HR,
    'Head HR': callers['Head HR'],
    'Team Lead': () => context('tl.crypto@demo', both('TEAM_LEAD')),
  };

  beforeAll(async () => {
    await db.admin`update app.application set owner_id = ${rec1}, sourcer_id = ${rec1}, team_lead_id = ${leadC} where id = ${G_APP}`;
    await db.admin`insert into app.application (id, candidate_id, vacancy_id, vertical_id, position_id, team_lead_id, stage, max_stage_reached, owner_id, sourcer_id, source_type, tl_decision, tl_decided_at, submitted_at, stage_entered_at, last_activity_at, created_by)
      select ${K_APP}, ${XT}, vacancy_id, vertical_id, position_id, ${leadC}, stage, max_stage_reached, ${recC}, ${recC}, 'DIRECT', tl_decision, tl_decided_at, submitted_at, stage_entered_at, last_activity_at, created_by
      from app.application where id = ${demoApplicationId('crypto-trader-polygraph', 0)}`;
  });

  it.each(['Head Recruiter', 'HR', 'Head HR', 'Team Lead'] as const)(
    '%s with both verticals sees only the Крипто application on the card and in the history',
    async (name) => {
      const ctx = view[name];
      const card = await getCandidateCard(ctx(), XT);
      expect(card.applications.map((a) => a.id)).toEqual([K_APP]);
      const history = await getCandidateHistory(ctx(), XT, { filter: 'all' });
      expect(history.items.some((i) => i.applicationId === G_APP)).toBe(false);
      expect(
        history.items.some((i) => i.type === 'candidate.vertical_transferred'),
      ).toBe(true);
    },
  );

  it('the sourcer with both verticals regains the card but never the old application, and works no Крипто application [N-8]', async () => {
    const card = await getCandidateCard(view.Recruiter(), XT);
    expect(card.applications).toEqual([]);
    const history = await getCandidateHistory(view.Recruiter(), XT, {
      filter: 'all',
    });
    expect(history.items.some((i) => i.applicationId === G_APP)).toBe(false);
  });

  it('Admin sees both applications and the events of the old one', async () => {
    const card = await getCandidateCard(admin(), XT);
    expect(card.applications.map((a) => a.id).sort()).toEqual(
      [G_APP, K_APP].sort(),
    );
    const history = await getCandidateHistory(admin(), XT, { filter: 'all' });
    expect(history.items.some((i) => i.applicationId === G_APP)).toBe(true);
  });

  it('the stage filter of a both-vertical caller never matches the old application', async () => {
    for (const name of ['HR', 'Head HR', 'Team Lead'] as const) {
      const rejected = await list(view[name](), { stage: ['REJECTED'] });
      expect(keys(rejected), name).not.toContain('transferred');
      const active = await list(view[name](), { stage: ['POLYGRAPH'] });
      expect(keys(active), name).toContain('transferred');
    }
  });
});

it('vacancy filter materialization parity excludes prior-vertical applications whether active or closed', async () => {
  const rowsSchema = candidateFilterOptionsSchema.shape.vacancies.element
    .omit({ number: true })
    .extend({ publicNo: z.string() })
    .array();
  const compare = (ctx: RequestContext) =>
    drizzle(db.runtime, { schema }).transaction(
      async (tx) => {
        const scopes = candidateListScopes(ctx.auth);
        const previous = rowsSchema.parse(
          await tx.execute(sql`
      select ${schema.vacancy.id} as id, ${schema.vacancy.publicNo}::text as "publicNo", ${schema.vacancy.title} as title
      from ${schema.vacancy}
      where ${isNull(schema.vacancy.deletedAt)} and ${scopes.vacancy}
        and exists (
          select 1 from ${schema.application} join ${schema.candidate} on ${schema.candidate.id} = ${schema.application.candidateId}
          where ${schema.application.vacancyId} = ${schema.vacancy.id} and ${scopes.application} and ${scopes.candidate}
        )
      order by ${schema.vacancy.publicNo} desc limit ${CANDIDATE_OPTIONS_MAX}
    `),
        );
        const actual = await listCandidateVacancies(tx, scopes);
        expect(actual).toEqual(previous);
        return actual.map((row) => row.id);
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  const [previous] =
    await db.admin`select stage, closed_at, closed_reason_code, closed_from_stage, routed from app.application where id = ${G_APP}`;
  try {
    for (const stage of ['IN_WORK', 'WITHDRAWN']) {
      await rewound(
        db.admin,
        (tx) =>
          tx`update app.application set stage = ${stage}, closed_at = ${stage === 'WITHDRAWN' ? FIXED_CLOCK_ISO : null}, closed_reason_code = null, closed_from_stage = null, routed = false where id = ${G_APP}`,
      );
      expect(await compare(admin())).toContain(lonelyVacancy);
      for (const role of [
        'HEAD_RECRUITER',
        'HR',
        'HEAD_HR',
        'TEAM_LEAD',
        'RECRUITER',
      ]) {
        const ctx = context(
          role === 'TEAM_LEAD' ? 'tl.crypto@demo' : 'recruiter1.gambling@demo',
          both(role),
        );
        expect(await compare(ctx)).not.toContain(lonelyVacancy);
      }
    }
  } finally {
    await rewound(
      db.admin,
      (tx) =>
        tx`update app.application set stage = ${previous!.stage}, closed_at = ${previous!.closed_at}, closed_reason_code = ${previous!.closed_reason_code}, closed_from_stage = ${previous!.closed_from_stage}, routed = ${previous!.routed} where id = ${G_APP}`,
    );
  }
});
