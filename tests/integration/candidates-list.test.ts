import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import {
  candidateListQuerySchema,
  candidateSearchBodySchema,
  encodeCandidateCursor,
  type CandidatePage,
} from '../../lib/schemas/candidate';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { fixedClock } from '../../server/domain/clock';
import { NotFoundError, UnauthenticatedError } from '../../server/http/errors';
import {
  getCandidateFilterOptions,
  listCandidatePage,
  searchCandidatePage,
} from '../../server/services/candidate';
import {
  DEMO_CANDIDATES,
  demoCandidateId,
  seedDemoCandidates,
} from '../../server/db/seed/candidates';
import {
  DEMO_USERS,
  DEMO_VERTICALS,
  demoId,
  seedDemo,
} from '../../server/db/seed/index';
import {
  demoVacancyId,
  seedDemoVacancies,
} from '../../server/db/seed/vacancies';
import { createTemporaryDatabase } from './temporary-database';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
const appDb = () => drizzle(db.runtime, { schema });
const G = DEMO_VERTICALS.gambling;
const C = DEMO_VERTICALS.crypto;
const userId = (email: string) => demoId(`user:${email}`);
const keyOf = new Map(
  DEMO_CANDIDATES.map((c) => [demoCandidateId(c.key), c.key]),
);
const BASE = new Date(FIXED_CLOCK_ISO).getTime();
let windows = 0;

type Roles = readonly { role: string; verticalId: string | null }[];
/** Every context gets its own rate-limit minute and the same Kyiv day, so many searches never hit the 120/min cap. */
function context(
  email: string,
  options: { roles?: Roles; aal?: 'aal1' | 'aal2'; as?: string } = {},
): RequestContext {
  const aal = options.aal ?? 'aal2';
  const roles =
    options.roles ?? DEMO_USERS.find((u) => u.email === email)!.roles;
  windows += 1;
  return {
    requestId: randomUUID(),
    ip: null,
    userAgent: null,
    mutationId: null,
    identity: { authUserId: randomUUID(), sessionId: randomUUID(), aal },
    auth: buildAuthContext({
      userId: (options.as ?? userId(email)) as UserId,
      roles,
      aal,
      timezone: 'Europe/Kyiv',
    }),
    db: appDb(),
    clock: fixedClock(new Date(BASE + windows * 60_000)),
  };
}

const keys = (page: CandidatePage) =>
  page.items.map((item) => keyOf.get(item.id) ?? item.id).sort();
const sorted = (...list: string[]) => [...list].sort();
const list = (ctx: RequestContext, query: Record<string, unknown> = {}) =>
  listCandidatePage(ctx, candidateListQuerySchema.parse(query));
const search = (
  ctx: RequestContext,
  q: string,
  filters: Record<string, unknown> = {},
) => searchCandidatePage(ctx, candidateSearchBodySchema.parse({ q, filters }));

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
}, 120_000);
afterAll(() => db.drop());

const GAMBLING_ALL = [
  'ihor-bondarenko',
  'olha-kovalchuk',
  'denys-hryhorenko',
  'viktoriia-marchenko',
  'maksym-rudenko',
  'anna-kravets',
  'routed-chain',
  'rejected',
  'andrii-melnyk',
  'olena-shevchuk',
  'pool-kateryna',
  'pool-vladyslav',
  'head-sourced',
  'taras-polygraph',
  'taras-submitted',
  'taras-new',
  'vasyl-submitted',
  'vasyl-new-rec2',
  'former-employee',
  'affiliate-withdrawn',
  'creative-in-work',
];
const CRYPTO_ALL = [
  'crypto-trader-new',
  'crypto-trader-submitted',
  'crypto-trader-polygraph',
  'crypto-onchain-interview',
  'crypto-community-in-work',
  'crypto-pool',
  'crypto-rejected',
  'transferred',
];
const REACHED_POLYGRAPH = [
  'ihor-bondarenko',
  'olha-kovalchuk',
  'denys-hryhorenko',
  'viktoriia-marchenko',
  'maksym-rudenko',
  'taras-polygraph',
];

describe('candidate list: read scope per role [VIS-01, CAND-04, D52, D144]', () => {
  it('Admin reads every live candidate and never the soft-deleted one', async () => {
    const page = await list(context('admin@demo'));
    expect(keys(page)).toEqual(sorted(...GAMBLING_ALL, ...CRYPTO_ALL));
    expect(keys(page)).not.toContain('deleted');
  });

  it('Head Recruiter reads the whole own vertical; the candidate transferred to Крипто is gone [D144]', async () => {
    const page = await list(context('head.recruiter.gambling@demo'));
    expect(keys(page)).toEqual(sorted(...GAMBLING_ALL));
  });

  it('Recruiter reads what he sourced or owns or works through an application, in his vertical only', async () => {
    expect(keys(await list(context('recruiter1.gambling@demo')))).toEqual(
      sorted(
        'ihor-bondarenko',
        'olha-kovalchuk',
        'viktoriia-marchenko',
        'maksym-rudenko',
        'routed-chain',
        'rejected',
        'andrii-melnyk',
        'olena-shevchuk',
        'pool-kateryna',
        'taras-polygraph',
        'taras-submitted',
        'taras-new',
        'creative-in-work',
      ),
    );
    expect(keys(await list(context('recruiter2.gambling@demo')))).toEqual(
      sorted(
        'denys-hryhorenko',
        'anna-kravets',
        'pool-vladyslav',
        'vasyl-submitted',
        'vasyl-new-rec2',
        'former-employee',
        'affiliate-withdrawn',
      ),
    );
    expect(keys(await list(context('recruiter.crypto@demo')))).toEqual(
      sorted(...CRYPTO_ALL),
    );
  });

  it.each(['hr@demo', 'head.hr@demo'])(
    '%s reads only candidates with an application that reached Polygraph, ended ones included, in both verticals',
    async (email) => {
      expect(keys(await list(context(email)))).toEqual(
        sorted(...REACHED_POLYGRAPH, 'transferred', 'crypto-trader-polygraph'),
      );
    },
  );

  it('Team Lead reads only candidates submitted to his vacancies, also after the application ended', async () => {
    expect(keys(await list(context('vasyl.tl@demo')))).toEqual(
      sorted(
        'ihor-bondarenko',
        'olha-kovalchuk',
        'denys-hryhorenko',
        'viktoriia-marchenko',
        'maksym-rudenko',
        'anna-kravets',
        'routed-chain',
        'vasyl-submitted',
      ),
    );
    expect(keys(await list(context('taras.tl@demo')))).toEqual(
      sorted(
        'routed-chain',
        'head-sourced',
        'taras-polygraph',
        'taras-submitted',
        'affiliate-withdrawn',
      ),
    );
    expect(keys(await list(context('tl.crypto@demo')))).toEqual(
      sorted(
        'crypto-trader-submitted',
        'crypto-trader-polygraph',
        'crypto-onchain-interview',
        'crypto-rejected',
      ),
    );
  });

  it('Finance and a user without roles get 404 from every candidate read; Admin without TOTP gets 401 MFA_REQUIRED', async () => {
    for (const ctx of [
      context('finance@demo'),
      context('nobody@demo', { roles: [] }),
    ]) {
      await expect(list(ctx)).rejects.toBeInstanceOf(NotFoundError);
      await expect(search(ctx, 'Ігор')).rejects.toBeInstanceOf(NotFoundError);
      await expect(getCandidateFilterOptions(ctx)).rejects.toBeInstanceOf(
        NotFoundError,
      );
    }
    const refused = await list(context('admin@demo', { aal: 'aal1' })).catch(
      (error: unknown) => error,
    );
    expect(refused).toBeInstanceOf(UnauthenticatedError);
    expect(refused).toMatchObject({ code: 'MFA_REQUIRED' });
  });

  it('a Head Recruiter of another vertical never reads across verticals, also when he asks for it', async () => {
    const crypto = context('head.recruiter.gambling@demo', {
      roles: [{ role: 'HEAD_RECRUITER', verticalId: C }],
    });
    expect(keys(await list(crypto))).toEqual(sorted(...CRYPTO_ALL));
    expect(
      keys(await list(crypto, { verticalId: G })),
      'foreign vertical filter',
    ).toEqual([]);
    const gambling = context('head.recruiter.gambling@demo');
    expect(keys(await list(gambling, { verticalId: C }))).toEqual([]);
    expect(keys(await list(gambling, { verticalId: G })).length).toBe(
      GAMBLING_ALL.length,
    );
  });

  it('an HR with one vertical misses the other vertical and the transferred candidate whose Polygraph application is in the old vertical', async () => {
    const gambling = context('hr@demo', {
      roles: [{ role: 'HR', verticalId: G }],
    });
    expect(keys(await list(gambling))).toEqual(sorted(...REACHED_POLYGRAPH));
    const crypto = context('hr@demo', {
      roles: [{ role: 'HR', verticalId: C }],
    });
    expect(keys(await list(crypto))).toEqual(['crypto-trader-polygraph']);
  });

  it('mixed roles OR their scopes: Team Lead in Гемблінг plus Recruiter in Крипто', async () => {
    const mixed = context('vasyl.tl@demo', {
      roles: [
        { role: 'TEAM_LEAD', verticalId: G },
        { role: 'RECRUITER', verticalId: C },
      ],
    });
    // Vasyl owns and sourced nothing in Крипто, so the Recruiter arm adds no row
    expect(keys(await list(mixed)).length).toBe(8);
    const sourcer = context('recruiter1.gambling@demo', {
      roles: [
        { role: 'RECRUITER', verticalId: G },
        { role: 'RECRUITER', verticalId: C },
      ],
    });
    // The sourcer regains the transferred candidate once he holds a Recruiter role in the new vertical [N-8]
    expect(keys(await list(sourcer))).toContain('transferred');
    const plain = context('recruiter1.gambling@demo');
    expect(keys(await list(plain))).not.toContain('transferred');
  });

  it('a custom role reads by its own grant and no further', async () => {
    const custom = buildAuthContext(
      {
        userId: userId('recruiter2.gambling@demo') as UserId,
        roles: [{ role: 'custom:reader', verticalId: G }],
        aal: 'aal2',
        timezone: 'Europe/Kyiv',
      },
      {
        'custom:reader': [
          { permission: 'candidate.read', scope: { kind: 'VERTICAL' } },
          { permission: 'application.read', scope: { kind: 'VERTICAL' } },
        ],
      },
    );
    const ctx = { ...context('recruiter2.gambling@demo'), auth: custom };
    const page = await list(ctx);
    expect(keys(page)).toEqual(sorted(...GAMBLING_ALL));
    expect(page.items.every((item) => item.status !== undefined)).toBe(true);
    const phone =
      await db.admin`select phone_e164 from app.candidate where id = ${demoCandidateId('ihor-bondarenko')}`;
    const digits = (phone[0]!.phone_e164 as string).replace(/\D/g, '');
    expect(await search(ctx, digits)).toEqual({ items: [], nextCursor: null });
    expect(keys(await search(ctx, 'Бондаренко'))).toEqual(['ihor-bondarenko']);
  });
});

describe('candidate list: role-shaped rows [B-2, D52, D64, N-12]', () => {
  const byKey = (page: CandidatePage, key: string) =>
    page.items.find((item) => item.id === demoCandidateId(key))!;
  const ROW_KEYS = [
    'applications',
    'currentCompany',
    'currentTitle',
    'fullName',
    'id',
    'lastActivityAt',
    'owner',
    'publicNo',
    'sourceChannel',
    'tags',
  ];

  it('omits the status key for Team Lead, HR and Head HR and sends it for Admin, Head Recruiter and the owning Recruiter', async () => {
    for (const email of ['vasyl.tl@demo', 'hr@demo', 'head.hr@demo']) {
      const page = await list(context(email));
      for (const item of page.items)
        expect(Object.keys(item).sort(), email).toEqual(ROW_KEYS);
      expect(JSON.stringify(page), email).not.toContain('status');
      expect(JSON.stringify(page), email).not.toContain('POOL');
    }
    for (const email of [
      'admin@demo',
      'head.recruiter.gambling@demo',
      'recruiter2.gambling@demo',
    ]) {
      const page = await list(context(email));
      for (const item of page.items)
        expect(Object.keys(item).sort(), email).toEqual(
          [...ROW_KEYS, 'status'].sort(),
        );
    }
  });

  it('shows «Резерв» only for candidates with no active application, over all applications', async () => {
    const page = await list(context('admin@demo'));
    const pool = page.items
      .filter((item) => item.status === 'POOL')
      .map((item) => keyOf.get(item.id));
    expect(pool.sort()).toEqual(
      sorted(
        'pool-kateryna',
        'pool-vladyslav',
        'crypto-pool',
        'olha-kovalchuk',
        'denys-hryhorenko',
        'rejected',
        'transferred',
        'affiliate-withdrawn',
        'crypto-rejected',
      ),
    );
  });

  it('carries no contact data, summary or salary in any list row', async () => {
    const [row] =
      await db.admin`select email, phone_e164, telegram_normalized, linkedin_url from app.candidate where id = ${demoCandidateId('ihor-bondarenko')}`;
    const text = JSON.stringify(await list(context('admin@demo')));
    for (const value of [
      row!.email,
      row!.phone_e164,
      row!.telegram_normalized,
      row!.linkedin_url,
    ])
      expect(text).not.toContain(value as string);
    expect(text).not.toMatch(/@example\.com|demo_cand|linkedin\.com|\+38000/);
  });

  it('lists only the active applications the viewer may open, with the probation marker from the stage date [D64]', async () => {
    const vasyl = await list(context('vasyl.tl@demo'));
    const [vacancy] =
      await db.admin`select probation_days, public_no::text as no from app.vacancy where id = ${demoVacancyId('vasyl-facebook-senior')}`;
    const ihor = byKey(vasyl, 'ihor-bondarenko');
    expect(ihor.applications).toEqual([
      expect.objectContaining({
        stage: 'PROBATION',
        vacancy: {
          id: demoVacancyId('vasyl-facebook-senior'),
          number: `V-${String(vacancy!.no).padStart(4, '0')}`,
          title: expect.any(String),
        },
        probation: {
          day: 35,
          length: vacancy!.probation_days,
          daysLeft: (vacancy!.probation_days as number) - 35,
        },
      }),
    ]);
    // ended applications are no chips, a chip never shows a probation marker for another stage
    expect(byKey(vasyl, 'olha-kovalchuk').applications).toEqual([]);
    expect(
      byKey(vasyl, 'viktoriia-marchenko').applications[0],
    ).not.toHaveProperty('probation');
  });

  it('a routed candidate shows each Team Lead only his own application, and the activity of the applications he may open', async () => {
    const vasyl = byKey(await list(context('vasyl.tl@demo')), 'routed-chain');
    const taras = byKey(await list(context('taras.tl@demo')), 'routed-chain');
    expect(vasyl.applications).toEqual([]);
    expect(taras.applications).toHaveLength(1);
    expect(taras.applications[0]!.vacancy.id).toBe(
      demoVacancyId('taras-facebook'),
    );
    const [vasylApp] =
      await db.admin`select to_char(a.last_activity_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at from app.application a
      where a.candidate_id = ${demoCandidateId('routed-chain')} and a.vacancy_id = ${demoVacancyId('vasyl-facebook-senior')}`;
    const [candidate] =
      await db.admin`select to_char(last_activity_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at from app.candidate where id = ${demoCandidateId('routed-chain')}`;
    expect(vasyl.lastActivityAt).toBe(vasylApp!.at);
    expect(vasyl.lastActivityAt).not.toBe(candidate!.at);
    const admin = byKey(await list(context('admin@demo')), 'routed-chain');
    expect(admin.lastActivityAt).toBe(candidate!.at);
  });

  it('orders by last activity, newest first, with the id as tie-breaker', async () => {
    const page = await list(context('admin@demo'));
    const rows =
      await db.admin`select id from app.candidate where deleted_at is null order by last_activity_at desc, id desc`;
    expect(page.items.map((item) => item.id)).toEqual(
      rows.map((row) => row.id),
    );
  });
});

describe('candidate list: filters stay inside the scope [CAND-04, D147]', () => {
  it('combines stage, owner, source and tags as an intersection', async () => {
    const admin = context('admin@demo');
    expect(keys(await list(admin, { stage: 'TL_INTERVIEW' }))).toEqual(
      sorted('anna-kravets', 'head-sourced', 'crypto-onchain-interview'),
    );
    expect(keys(await list(admin, { source: 'REFERRAL' }))).toEqual(
      sorted(
        'viktoriia-marchenko',
        'pool-kateryna',
        'head-sourced',
        'former-employee',
        'crypto-onchain-interview',
      ),
    );
    expect(keys(await list(admin, { tags: ['TikTok', 'SQL'] }))).toEqual(
      sorted('pool-vladyslav', 'crypto-onchain-interview'),
    );
    expect(keys(await list(admin, { stage: 'NEW', tags: 'Facebook' }))).toEqual(
      sorted('olena-shevchuk', 'taras-new', 'vasyl-new-rec2'),
    );
    expect(
      keys(await list(admin, { ownerId: userId('recruiter2.gambling@demo') })),
    ).toHaveLength(7);
  });

  it('the stage and vacancy filters see only applications the viewer may open', async () => {
    const vasyl = context('vasyl.tl@demo');
    expect(keys(await list(vasyl, { stage: 'POLYGRAPH' }))).toEqual([
      'viktoriia-marchenko',
    ]);
    expect(keys(await list(vasyl, { stage: 'IN_WORK' }))).toEqual([]);
    expect(
      keys(await list(vasyl, { vacancyId: demoVacancyId('taras-facebook') })),
    ).toEqual([]);
    expect(
      keys(
        await list(vasyl, {
          vacancyId: demoVacancyId('vasyl-facebook-senior'),
        }),
      ),
    ).toHaveLength(8);
    expect(
      keys(
        await list(context('admin@demo'), {
          vacancyId: demoVacancyId('vasyl-facebook-senior'),
        }),
      ),
    ).toHaveLength(12);
    expect(
      keys(await list(context('admin@demo'), { vacancyId: randomUUID() })),
    ).toEqual([]);
  });

  it('a Recruiter learns nothing about another recruiter through owner or tag filters', async () => {
    const rec1 = context('recruiter1.gambling@demo');
    expect(
      keys(await list(rec1, { ownerId: userId('recruiter2.gambling@demo') })),
    ).toEqual([]);
    expect(keys(await list(rec1, { tags: 'TikTok' }))).toEqual([]);
    expect(keys(await list(rec1, { tags: 'Резерв' }))).toEqual([
      'pool-kateryna',
    ]);
  });

  it('«Лише резерв» lists candidates without an active application for full-scope viewers and is refused for the others', async () => {
    expect(
      keys(await list(context('recruiter2.gambling@demo'), { poolOnly: true })),
    ).toEqual(
      sorted('pool-vladyslav', 'denys-hryhorenko', 'affiliate-withdrawn'),
    );
    expect(
      keys(await list(context('admin@demo'), { poolOnly: 'true' })),
    ).toHaveLength(9);
    for (const email of ['vasyl.tl@demo', 'hr@demo', 'head.hr@demo']) {
      await expect(
        list(context(email), { poolOnly: true }),
        email,
      ).rejects.toMatchObject({
        name: 'ValidationError',
        errors: [{ path: 'poolOnly', code: 'not_available' }],
      });
    }
  });
});

describe('candidate search: name and contacts [D20, D143, B-6]', () => {
  const contact = async (key: string) => {
    const [row] =
      await db.admin`select email_normalized, phone_e164, telegram_normalized from app.candidate where id = ${demoCandidateId(key)}`;
    return {
      email: row!.email_normalized as string,
      digits: (row!.phone_e164 as string).replace(/\D/g, ''),
      telegram: row!.telegram_normalized as string,
    };
  };

  it('every role finds a visible candidate by name, folded, in any letter case', async () => {
    for (const email of [
      'admin@demo',
      'head.recruiter.gambling@demo',
      'recruiter1.gambling@demo',
      'hr@demo',
      'vasyl.tl@demo',
    ])
      expect(
        keys(await search(context(email), 'ІГОР бондаренко')),
        email,
      ).toEqual(['ihor-bondarenko']);
  });

  it('a Team Lead typing a phone, an email or a handle gets no match, though the candidate is visible to him by name', async () => {
    const ihor = await contact('ihor-bondarenko');
    const vasyl = context('vasyl.tl@demo');
    expect(await search(vasyl, ihor.digits)).toEqual({
      items: [],
      nextCursor: null,
    });
    expect(await search(vasyl, `+${ihor.digits}`)).toEqual({
      items: [],
      nextCursor: null,
    });
    expect(keys(await search(vasyl, ihor.email))).toEqual([]);
    expect(keys(await search(vasyl, `@${ihor.telegram}`))).toEqual([]);
  });

  it('roles with the contacts grant match phone, email and Telegram inside their own scope only', async () => {
    const ihor = await contact('ihor-bondarenko');
    const andrii = await contact('andrii-melnyk');
    for (const email of [
      'admin@demo',
      'head.recruiter.gambling@demo',
      'recruiter1.gambling@demo',
      'hr@demo',
    ]) {
      const ctx = () => context(email);
      expect(keys(await search(ctx(), ihor.digits)), email).toEqual([
        'ihor-bondarenko',
      ]);
      expect(keys(await search(ctx(), ihor.email)), email).toEqual([
        'ihor-bondarenko',
      ]);
      expect(keys(await search(ctx(), `@${ihor.telegram}`)), email).toEqual([
        'ihor-bondarenko',
      ]);
    }
    // IN_WORK is outside HR's scope, and outside another recruiter's
    expect(keys(await search(context('hr@demo'), andrii.digits))).toEqual([]);
    expect(
      keys(await search(context('recruiter2.gambling@demo'), andrii.digits)),
    ).toEqual([]);
    expect(
      keys(await search(context('recruiter2.gambling@demo'), andrii.email)),
    ).toEqual([]);
  });

  it('a mixed caller matches contacts only on rows inside his contacts scope', async () => {
    const ihor = await contact('ihor-bondarenko');
    const mixed = () =>
      context('vasyl.tl@demo', {
        roles: [
          { role: 'TEAM_LEAD', verticalId: G },
          { role: 'RECRUITER', verticalId: G },
        ],
      });
    expect(keys(await list(mixed())).length).toBeGreaterThanOrEqual(8);
    expect(keys(await search(mixed(), ihor.digits))).toEqual([]);
    expect(keys(await search(mixed(), 'Бондаренко'))).toEqual([
      'ihor-bondarenko',
    ]);
  });

  it('search filters intersect with the scope', async () => {
    const ctx = () => context('recruiter1.gambling@demo');
    expect(
      keys(await search(ctx(), 'Ольга', { stage: 'PROBATION_PASSED' })),
    ).toEqual(['olha-kovalchuk']);
    expect(keys(await search(ctx(), 'Ольга', { stage: 'PROBATION' }))).toEqual(
      [],
    );
    expect(keys(await search(ctx(), 'Ковальчук', { tags: 'Сеніор' }))).toEqual([
      'olha-kovalchuk',
    ]);
    expect(keys(await search(ctx(), 'Ґудзь'))).toEqual([]);
    expect(keys(await search(context('admin@demo'), 'Ґудзь'))).toEqual([
      'vasyl-submitted',
    ]);
  });

  it.each([
    ['', 'SEARCH_QUERY_TOO_SHORT'],
    ['Іг', 'SEARCH_QUERY_TOO_SHORT'],
    ['@ab', 'SEARCH_QUERY_TOO_SHORT'],
    ['1234', 'SEARCH_QUERY_TOO_SHORT'],
    ['+38 (0', 'SEARCH_QUERY_TOO_SHORT'],
  ])('refuses %j for every role with the exact code', async (q, code) => {
    for (const email of ['admin@demo', 'vasyl.tl@demo', 'hr@demo'])
      await expect(search(context(email), q)).rejects.toMatchObject({
        name: 'ValidationError',
        code,
        errors: [{ path: 'body.q', code: 'too_short' }],
      });
  });

  it('matches LIKE wildcards literally and never returns a row for them', async () => {
    const admin = () => context('admin@demo');
    expect(keys(await search(admin(), '%%%'))).toEqual([]);
    expect(keys(await search(admin(), '___'))).toEqual([]);
    expect(keys(await search(admin(), '\\\\\\'))).toEqual([]);
  });

  it('counts every search against the per-user limit of 120 a minute, then answers 429', async () => {
    const ctx = context('hr@demo');
    for (let i = 0; i < 120; i += 1) await search(ctx, 'Ігор');
    await expect(search(ctx, 'Ігор')).rejects.toMatchObject({
      status: 429,
      code: 'RATE_LIMITED',
    });
  }, 120_000);
});

describe('candidate filter options [VIS-02]', () => {
  it('lists only verticals, owners and vacancies inside the scope', async () => {
    const vasyl = await getCandidateFilterOptions(context('vasyl.tl@demo'));
    expect(vasyl.verticals.map((v) => v.id)).toEqual([G]);
    expect(vasyl.owners.map((o) => o.id).sort()).toEqual(
      sorted(
        userId('recruiter1.gambling@demo'),
        userId('recruiter2.gambling@demo'),
      ),
    );
    expect(vasyl.vacancies.map((v) => v.id)).toEqual([
      demoVacancyId('vasyl-facebook-senior'),
    ]);

    const rec1 = await getCandidateFilterOptions(
      context('recruiter1.gambling@demo'),
    );
    expect(rec1.owners.map((o) => o.id)).toEqual([
      userId('recruiter1.gambling@demo'),
    ]);

    const head = await getCandidateFilterOptions(
      context('head.recruiter.gambling@demo'),
    );
    expect(head.verticals.map((v) => v.id)).toEqual([G]);
    expect(head.owners.map((o) => o.id)).not.toContain(
      userId('recruiter.crypto@demo'),
    );
    expect(head.vacancies.map((v) => v.id)).not.toContain(
      demoVacancyId('crypto-trader-open'),
    );

    const admin = await getCandidateFilterOptions(context('admin@demo'));
    expect(admin.verticals.map((v) => v.id).sort()).toEqual(sorted(G, C));
    expect(admin.owners.map((o) => o.id)).toContain(
      userId('recruiter.crypto@demo'),
    );
  });
});

describe('candidate list: paging and cursors [CAND-04]', () => {
  let extra: string;
  const TIED = new Date('2026-11-14T09:00:00.000Z');

  beforeAll(async () => {
    const [created] =
      await db.admin`insert into app.vertical (name) values ('Пагінація') returning id`;
    extra = created!.id as string;
    await db.admin`insert into app.candidate (vertical_id, full_name, search_name, sourcer_id, owner_id, sourcer_since, last_activity_at, source_channel)
      select ${extra}, 'Кандидат ' || n, 'кандидат ' || n, ${userId('recruiter1.gambling@demo')}, ${userId('recruiter1.gambling@demo')}, ${TIED},
        case when n <= 120 then ${TIED}::timestamptz else ${TIED}::timestamptz + (n - 120) * interval '1 second' end, 'OTHER'
      from generate_series(1, 125) as n`;
  });

  const head = () =>
    context('head.recruiter.gambling@demo', {
      roles: [{ role: 'HEAD_RECRUITER', verticalId: extra }],
    });

  it('walks 125 rows, 120 of them with the same last activity, with no duplicate and no gap', async () => {
    const expected =
      await db.admin`select id from app.candidate where vertical_id = ${extra} order by last_activity_at desc, id desc`;
    const seen: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = await list(head(), cursor ? { cursor } : {});
      seen.push(...page.items.map((item) => item.id));
      cursor = page.nextCursor ?? undefined;
      pages += 1;
    } while (cursor);
    expect(pages).toBe(3);
    expect(seen).toEqual(expected.map((row) => row.id));
    expect(new Set(seen).size).toBe(125);
  });

  it('pages a search the same way and returns the exact page sizes', async () => {
    const first = await search(head(), 'кандидат');
    expect(first.items).toHaveLength(50);
    expect(first.nextCursor).not.toBeNull();
    const second = await searchCandidatePage(head(), {
      q: 'кандидат',
      filters: {},
      cursor: first.nextCursor!,
    });
    expect(second.items).toHaveLength(50);
    expect(
      second.items.some((item) =>
        first.items.some((other) => other.id === item.id),
      ),
    ).toBe(false);
  });

  it('a tampered cursor only repositions inside the scope', async () => {
    const forged = (id: string, at: string) =>
      encodeCandidateCursor({ lastActivityAt: new Date(at), id });
    const recruiter = context('recruiter1.gambling@demo');
    const ownScope = keys(await list(recruiter));
    for (const cursor of [
      forged(demoCandidateId('crypto-pool'), '2030-01-01T00:00:00.000Z'),
      forged(demoCandidateId('recruiter-unknown'), '2026-11-14T00:00:00.000Z'),
      forged(randomUUID(), '1999-01-01T00:00:00.000Z'),
    ]) {
      const page = await list(context('recruiter1.gambling@demo'), { cursor });
      expect(
        keys(page).every((key) => ownScope.includes(key)),
        cursor,
      ).toBe(true);
    }
    const past = await list(context('recruiter1.gambling@demo'), {
      cursor: forged(randomUUID(), '1999-01-01T00:00:00.000Z'),
    });
    expect(past.items).toEqual([]);
    expect(past.nextCursor).toBeNull();
  });
});

describe('a Recruiter who reads a candidate only through an application [B-2, D52]', () => {
  const T0 = '2026-11-12T09:00:00.000Z';
  const T1 = '2026-11-15T09:00:00.000Z';
  let id: string;

  beforeAll(async () => {
    const [row] =
      await db.admin`insert into app.candidate (vertical_id, full_name, search_name, sourcer_id, owner_id, sourcer_since, last_activity_at, source_channel)
      values (${G}, 'Зв’язаний Кандидат', 'зв''язаний кандидат', ${userId('recruiter1.gambling@demo')}, ${userId('recruiter1.gambling@demo')}, ${T0}, ${T1}, 'OTHER') returning id`;
    id = row!.id as string;
    await db.admin`insert into app.application (candidate_id, vacancy_id, vertical_id, position_id, team_lead_id, stage, max_stage_reached, owner_id, sourcer_id, source_type, stage_entered_at, last_activity_at)
      select ${id}, v.id, v.vertical_id, v.position_id, v.team_lead_id, 'NEW', 1, ${userId('recruiter2.gambling@demo')}, ${userId('recruiter1.gambling@demo')}, 'DIRECT', ${T0}, ${T0}
      from app.vacancy v where v.id = ${demoVacancyId('taras-facebook')}`;
  });

  const item = async (email: string) =>
    (await list(context(email))).items.find((row) => row.id === id);

  it('gets the row without a status and with the activity of the application he works', async () => {
    const viaApplication = await item('recruiter2.gambling@demo');
    expect(viaApplication).toBeDefined();
    expect(viaApplication).not.toHaveProperty('status');
    expect(viaApplication!.lastActivityAt).toBe(T0);
    expect(viaApplication!.applications).toHaveLength(1);
  });

  it('the sourcer and the Head Recruiter still get the status and the candidate activity', async () => {
    for (const email of [
      'recruiter1.gambling@demo',
      'head.recruiter.gambling@demo',
      'admin@demo',
    ]) {
      const row = await item(email);
      expect(row, email).toMatchObject({
        status: 'ACTIVE',
        lastActivityAt: T1,
      });
    }
  });

  it('is invisible to the Team Lead until it is submitted, and to HR', async () => {
    expect(await item('taras.tl@demo')).toBeUndefined();
    expect(await item('hr@demo')).toBeUndefined();
  });
});
