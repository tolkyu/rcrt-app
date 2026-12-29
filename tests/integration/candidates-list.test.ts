import { randomUUID } from 'node:crypto';
import { isNull, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { z } from 'zod';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import { CANDIDATE_OPTIONS_MAX } from '../../lib/candidate-options';
import {
  candidateListScopes,
  type CandidateListScopes,
} from '../../server/authz/candidate-scope';
import * as schema from '../../server/db/schema';
import { listCandidateVacancies } from '../../server/repositories/candidate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  candidateFilterOptionsSchema,
  candidateListQuerySchema,
  candidateSearchBodySchema,
  type CandidatePage,
} from '../../lib/schemas/candidate';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import { rateLimitSecret } from '../../server/config/runtime';
import { NotFoundError, UnauthenticatedError } from '../../server/http/errors';
import { sealCandidateCursor } from '../../server/security/candidate-cursor';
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
import { DEMO_VERTICALS, demoId, seedDemo } from '../../server/db/seed/index';
import {
  demoVacancyId,
  seedDemoVacancies,
} from '../../server/db/seed/vacancies';
import {
  candidateContextFactory,
  type ContextOptions,
} from './candidate-context';
import { allowHandMadeApplications } from '../support/hand-made-applications';
import { createTemporaryDatabase } from './temporary-database';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
const G = DEMO_VERTICALS.gambling;
const C = DEMO_VERTICALS.crypto;
const userId = (email: string) => demoId(`user:${email}`);
const keyOf = new Map(
  DEMO_CANDIDATES.map((c) => [demoCandidateId(c.key), c.key]),
);
const context = candidateContextFactory(() => db.runtime);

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
  await allowHandMadeApplications(db.admin);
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
    '%s reads only candidates with an application that reached Polygraph in their current vertical, ended ones included; the transferred one is gone [D144, D146]',
    async (email) => {
      expect(keys(await list(context(email)))).toEqual(
        sorted(...REACHED_POLYGRAPH, 'crypto-trader-polygraph'),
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

  it('shows «Резерв» only for candidates with no active application and no passed probation, over all applications [D160]', async () => {
    const page = await list(context('admin@demo'));
    const pool = page.items
      .filter((item) => item.status === 'POOL')
      .map((item) => keyOf.get(item.id));
    expect(pool.sort()).toEqual(
      sorted(
        'pool-kateryna',
        'pool-vladyslav',
        'crypto-pool',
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
          phase: 'RUNNING',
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

  it('«Лише резерв» lists candidates without an active application or a passed probation for full-scope viewers and is refused for the others', async () => {
    expect(
      keys(await list(context('recruiter2.gambling@demo'), { poolOnly: true })),
    ).toEqual(
      sorted('pool-vladyslav', 'denys-hryhorenko', 'affiliate-withdrawn'),
    );
    expect(
      keys(await list(context('admin@demo'), { poolOnly: 'true' })),
    ).toHaveLength(8);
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

  it('a cursor only repositions inside the scope, whatever position it names', async () => {
    const forged = (id: string, at: string) =>
      sealCandidateCursor(
        { lastActivityAt: new Date(at), id },
        rateLimitSecret(),
      );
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

describe('candidate list: stage and vacancy filters hold on one application [B, SEC-ADR-021]', () => {
  let id: string;
  const AT = '2026-11-14T09:00:00.000Z';
  const rec1 = userId('recruiter1.gambling@demo');

  beforeAll(async () => {
    const [row] =
      await db.admin`insert into app.candidate (vertical_id, full_name, search_name, sourcer_id, owner_id, sourcer_since, last_activity_at, source_channel)
      values (${G}, 'Дві Вакансії', 'дві вакансії', ${rec1}, ${rec1}, ${AT}, ${AT}, 'OTHER') returning id`;
    id = row!.id as string;
    for (const [vacancy, stage, reached] of [
      ['vasyl-facebook-senior', 'NEW', 1],
      ['vasyl-tiktok-on-hold', 'OFFER', 6],
    ] as const)
      await db.admin`insert into app.application (candidate_id, vacancy_id, vertical_id, position_id, team_lead_id, stage, max_stage_reached, owner_id, sourcer_id, source_type, stage_entered_at, last_activity_at)
        select ${id}, v.id, v.vertical_id, v.position_id, v.team_lead_id, ${stage}, ${reached}, ${rec1}, ${rec1}, 'DIRECT', ${AT}, ${AT}
        from app.vacancy v where v.id = ${demoVacancyId(vacancy)}`;
  });

  const ids = async (filters: Record<string, unknown>) =>
    (await list(context('admin@demo'), filters)).items.map((row) => row.id);
  const V = demoVacancyId('vasyl-facebook-senior');
  const W = demoVacancyId('vasyl-tiktok-on-hold');

  it('does not match vacancy V at NEW and vacancy W at OFFER for vacancyId=V and stage=OFFER', async () => {
    expect(await ids({ vacancyId: V, stage: 'OFFER' })).not.toContain(id);
    expect(await ids({ vacancyId: W, stage: 'NEW' })).not.toContain(id);
  });

  it('matches when one application holds both, and each filter alone still finds the candidate', async () => {
    expect(await ids({ vacancyId: V, stage: 'NEW' })).toContain(id);
    expect(await ids({ vacancyId: W, stage: 'OFFER' })).toContain(id);
    expect(await ids({ vacancyId: V })).toContain(id);
    expect(await ids({ stage: 'OFFER' })).toContain(id);
  });

  it('applies the same rule to the search body', async () => {
    const admin = () => context('admin@demo');
    expect(
      await search(admin(), 'Дві Вакансії', { vacancyId: V, stage: 'OFFER' }),
    ).toEqual({ items: [], nextCursor: null });
    expect(
      (await search(admin(), 'Дві Вакансії', { vacancyId: W, stage: 'OFFER' }))
        .items,
    ).toHaveLength(1);
  });
});

describe('candidate reads: deleted, inactive and transferred candidates [G]', () => {
  const AT = '2026-11-14T09:00:00.000Z';
  const PHONE = '+38000990001';
  const DIGITS = '38000990001';
  const rec1 = userId('recruiter1.gambling@demo');
  let area: string;
  let live: string;
  let ghost: string;

  beforeAll(async () => {
    const [created] =
      await db.admin`insert into app.vertical (name) values ('Межові випадки') returning id`;
    area = created!.id as string;
    const [liveOwner] =
      await db.admin`insert into app.app_user (email, full_name, is_active, deactivated_at) values ('inactive.owner@fixture.test', 'Колишній власник', false, ${AT}) returning id`;
    const [ghostOwner] =
      await db.admin`insert into app.app_user (email, full_name) values ('ghost.owner@fixture.test', 'Власник видаленого') returning id`;
    live = liveOwner!.id as string;
    ghost = ghostOwner!.id as string;
    await db.admin`insert into app.candidate (vertical_id, full_name, search_name, sourcer_id, owner_id, sourcer_since, last_activity_at, source_channel)
      values (${area}, 'Живий Кандидат', 'живий кандидат', ${rec1}, ${live}, ${AT}, ${AT}, 'OTHER')`;
    await db.admin`insert into app.candidate (vertical_id, full_name, search_name, phone, phone_e164, search_contacts, sourcer_id, owner_id, sourcer_since, last_activity_at, source_channel, deleted_at, deleted_by, delete_reason)
      values (${area}, 'Видалений Кандидат', 'видалений кандидат', ${PHONE}, ${PHONE}, ${DIGITS}, ${rec1}, ${ghost}, ${AT}, ${AT}, 'OTHER', ${AT}, ${userId('head.recruiter.gambling@demo')}, 'Запит на видалення')`;
  });

  const head = () =>
    context('head.recruiter.gambling@demo', {
      roles: [{ role: 'HEAD_RECRUITER', verticalId: area }],
    });
  const admin = () => context('admin@demo');
  const nothing = { items: [], nextCursor: null };
  const phoneOf = async (key: string) => {
    const [row] =
      await db.admin`select phone_e164 from app.candidate where id = ${demoCandidateId(key)}`;
    return (row!.phone_e164 as string).replace(/\D/g, '');
  };

  it('a soft-deleted candidate is not found by phone or by name', async () => {
    const [row] =
      await db.admin`select phone_e164, deleted_at from app.candidate where full_name = 'Видалений Кандидат'`;
    expect(row!.phone_e164).toBe(PHONE);
    expect(row!.deleted_at).not.toBeNull();
    for (const ctx of [head, admin]) {
      expect(await search(ctx(), DIGITS)).toEqual(nothing);
      expect(await search(ctx(), 'Видалений')).toEqual(nothing);
    }
  });

  it('a soft-deleted candidate adds no owner to the options; the inactive owner of a live one stays, marked inactive', async () => {
    for (const ctx of [head, admin]) {
      const { owners } = await getCandidateFilterOptions(ctx());
      expect(owners.map((owner) => owner.id)).not.toContain(ghost);
      expect(owners.find((owner) => owner.id === live)).toEqual({
        id: live,
        fullName: 'Колишній власник',
        isActive: false,
      });
    }
  });

  it('a Team Lead of Крипто who is also a Recruiter of Гемблінг reads each arm and no more', async () => {
    const tl = userId('tl.crypto@demo');
    const [own] =
      await db.admin`insert into app.candidate (vertical_id, full_name, search_name, phone, phone_e164, search_contacts, sourcer_id, owner_id, sourcer_since, last_activity_at, source_channel)
      values (${G}, 'Власний Тімлідів', 'власний тімлідів', '+38000990002', '+38000990002', '38000990002', ${tl}, ${tl}, ${AT}, ${AT}, 'OTHER') returning id`;
    const ownId = own!.id as string;
    const teamLead = { role: 'TEAM_LEAD', verticalId: C };
    const mixed = () =>
      context('tl.crypto@demo', {
        roles: [teamLead, { role: 'RECRUITER', verticalId: G }],
      });
    const tlOnly = keys(
      await list(context('tl.crypto@demo', { roles: [teamLead] })),
    );
    expect(tlOnly.length).toBeGreaterThan(0);
    expect(keys(await list(mixed()))).toEqual(sorted(...tlOnly, ownId));
    expect(keys(await search(mixed(), '38000990002'))).toEqual([ownId]);
    // the Team Lead arm has no contacts grant and the Recruiter arm reaches no other row
    expect(
      keys(await search(mixed(), await phoneOf('ihor-bondarenko'))),
    ).toEqual([]);
    expect(
      keys(await search(mixed(), await phoneOf('crypto-trader-submitted'))),
    ).toEqual([]);
    expect(keys(await search(mixed(), 'Бондаренко'))).toEqual([]);
  });

  it('the candidate transferred to Крипто is read in the new vertical only, by list, name and phone [D144]', async () => {
    const digits = await phoneOf('transferred');
    const sees = async (ctx: () => RequestContext) => [
      keys(await list(ctx(), { verticalId: C })).includes('transferred') ||
        keys(await list(ctx())).includes('transferred'),
      keys(await search(ctx(), 'Яценко')).includes('transferred'),
      keys(await search(ctx(), digits)).includes('transferred'),
    ];
    for (const email of [
      'head.recruiter.gambling@demo',
      'vasyl.tl@demo',
      'recruiter1.gambling@demo',
    ])
      expect(await sees(() => context(email)), email).toEqual([
        false,
        false,
        false,
      ]);
    expect(await sees(() => context('recruiter.crypto@demo'))).toEqual([
      true,
      true,
      true,
    ]);
    expect(await sees(admin)).toEqual([true, true, true]);
    expect(keys(await list(admin(), { verticalId: G }))).not.toContain(
      'transferred',
    );
    expect(keys(await list(admin(), { verticalId: C }))).toContain(
      'transferred',
    );
    const { owners } = await getCandidateFilterOptions(
      context('head.recruiter.gambling@demo'),
    );
    expect(owners.map((owner) => owner.id)).not.toContain(
      userId('recruiter.crypto@demo'),
    );
  });
});

describe('vacancy filter materialization parity', () => {
  let fixture: Awaited<ReturnType<typeof createTemporaryDatabase>>;
  const viewer = candidateContextFactory(() => fixture.runtime);
  const orm = () => drizzle(fixture.runtime, { schema });
  const optionsSchema = candidateFilterOptionsSchema.shape.vacancies.element
    .omit({ number: true })
    .extend({ publicNo: z.string().regex(/^[1-9]\d{0,18}$/) })
    .array();
  const oldQuery = (scopes: CandidateListScopes) => sql`
    select ${schema.vacancy.id} as id, ${schema.vacancy.publicNo}::text as "publicNo", ${schema.vacancy.title} as title
    from ${schema.vacancy}
    where ${isNull(schema.vacancy.deletedAt)} and ${scopes.vacancy}
      and exists (
        select 1 from ${schema.application} join ${schema.candidate} on ${schema.candidate.id} = ${schema.application.candidateId}
        where ${schema.application.vacancyId} = ${schema.vacancy.id} and ${scopes.application} and ${scopes.candidate}
      )
    order by ${schema.vacancy.publicNo} desc
    limit ${CANDIDATE_OPTIONS_MAX}
  `;
  const parity = (ctx: RequestContext) =>
    orm().transaction(
      async (tx) => {
        const scopes = candidateListScopes(ctx.auth);
        const previous = optionsSchema.parse(
          await tx.execute(oldQuery(scopes)),
        );
        const current = await listCandidateVacancies(tx, scopes);
        expect(current).toEqual(previous);
        return current.map((item) => item.id);
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  beforeAll(async () => {
    fixture = await createTemporaryDatabase();
    await seedDemo(fixture.source);
    await seedDemoVacancies(fixture.source);
    await seedDemoCandidates(fixture.source);
    await allowHandMadeApplications(fixture.admin);
  }, 120_000);
  afterAll(() => fixture.drop());
  const viewers = [
    { label: 'Admin', email: 'admin@demo', options: {} },
    {
      label: 'Head Recruiter gambling',
      email: 'head.recruiter.gambling@demo',
      options: {},
    },
    {
      label: 'Head Recruiter crypto',
      email: 'head.recruiter.gambling@demo',
      options: { roles: [{ role: 'HEAD_RECRUITER', verticalId: C }] },
    },
    {
      label: 'Recruiter owner',
      email: 'recruiter1.gambling@demo',
      options: {},
    },
    {
      label: 'Recruiter other',
      email: 'recruiter2.gambling@demo',
      options: {},
    },
    { label: 'Recruiter crypto', email: 'recruiter.crypto@demo', options: {} },
    { label: 'HR', email: 'hr@demo', options: {} },
    { label: 'Head HR', email: 'head.hr@demo', options: {} },
    { label: 'Team Lead own', email: 'vasyl.tl@demo', options: {} },
    { label: 'Team Lead other', email: 'taras.tl@demo', options: {} },
    { label: 'Team Lead crypto', email: 'tl.crypto@demo', options: {} },
    { label: 'Finance', email: 'finance@demo', options: {} },
    {
      label: 'No grant',
      email: 'recruiter1.gambling@demo',
      options: { roles: [] },
    },
    { label: 'Admin aal1', email: 'admin@demo', options: { aal: 'aal1' } },
    {
      label: 'Recruiter and TL',
      email: 'recruiter1.gambling@demo',
      options: {
        roles: [
          { role: 'RECRUITER', verticalId: G },
          { role: 'TEAM_LEAD', verticalId: C },
        ],
      },
    },
    {
      label: 'Head Recruiter and Recruiter',
      email: 'head.recruiter.gambling@demo',
      options: {
        roles: [
          { role: 'HEAD_RECRUITER', verticalId: G },
          { role: 'RECRUITER', verticalId: C },
        ],
      },
    },
    {
      label: 'Head Recruiter both',
      email: 'head.recruiter.gambling@demo',
      options: {
        roles: [
          { role: 'HEAD_RECRUITER', verticalId: G },
          { role: 'HEAD_RECRUITER', verticalId: C },
        ],
      },
    },
  ] satisfies { label: string; email: string; options: ContextOptions }[];
  it.each(viewers)(
    '$label keeps complete ordered option parity',
    async ({ email, options, label }) => {
      const ctx = viewer(email, options);
      const ids = await parity(ctx);
      if (
        label === 'Finance' ||
        label === 'No grant' ||
        label === 'Admin aal1'
      ) {
        expect(ids).toEqual([]);
        await expect(getCandidateFilterOptions(ctx)).rejects.toMatchObject({
          status: label === 'Admin aal1' ? 401 : 404,
          code: label === 'Admin aal1' ? 'MFA_REQUIRED' : 'NOT_FOUND',
        });
      } else expect(ids.length).toBeGreaterThan(0);
    },
  );
  it('an explicitly empty resolved vertical grant yields no option', async () => {
    const ctx = viewer('head.recruiter.gambling@demo');
    const grants = new Map(ctx.auth.grants);
    for (const permission of [
      'candidate.read',
      'application.read',
      'vacancy.read',
    ] as const)
      grants.set(permission, [
        { scope: { kind: 'VERTICAL' }, verticalIds: [] },
      ]);
    expect(await parity({ ...ctx, auth: { ...ctx.auth, grants } })).toEqual([]);
  });
  const rec1 = userId('recruiter1.gambling@demo');
  const rec2 = userId('recruiter2.gambling@demo');
  const adminId = userId('admin@demo');
  const candidateRow = async (owner = rec1, sourcer = owner) => {
    const id = randomUUID();
    await fixture.admin`insert into app.candidate (id, vertical_id, full_name, search_name, owner_id, sourcer_id, sourcer_since, source_channel, last_activity_at) values (${id}, ${G}, 'Scoped option candidate', 'scoped option candidate', ${owner}, ${sourcer}, ${FIXED_CLOCK_ISO}, 'DJINNI', ${FIXED_CLOCK_ISO})`;
    return id;
  };
  const vacancyRow = async (
    status: 'OPEN' | 'DRAFT' | 'CANCELLED' = 'OPEN',
    author = rec1,
    opened = status === 'OPEN',
  ) => {
    const id = randomUUID();
    await fixture.admin`insert into app.vacancy (id, vertical_id, position_id, title, team_lead_id, status, opened_at, closed_at, cancelled_at, created_by) select ${id}, vertical_id, position_id, 'Scoped option vacancy', team_lead_id, ${status}, ${opened ? FIXED_CLOCK_ISO : null}, ${status === 'CANCELLED' ? FIXED_CLOCK_ISO : null}, ${status === 'CANCELLED' ? FIXED_CLOCK_ISO : null}, ${author} from app.vacancy where id = ${demoVacancyId('vasyl-facebook-senior')}`;
    return id;
  };
  const applicationRow = async (
    candidateId: string,
    vacancyId: string,
    owner = rec1,
    sourcer = owner,
    reached = 1,
  ) => {
    const id = randomUUID();
    await fixture.admin`insert into app.application (id, candidate_id, vacancy_id, vertical_id, position_id, team_lead_id, stage, max_stage_reached, owner_id, sourcer_id, source_type, stage_entered_at, closed_at, last_activity_at) select ${id}, ${candidateId}, id, vertical_id, position_id, team_lead_id, 'WITHDRAWN', ${reached}, ${owner}, ${sourcer}, 'DIRECT', ${FIXED_CLOCK_ISO}, ${FIXED_CLOCK_ISO}, ${FIXED_CLOCK_ISO} from app.vacancy where id = ${vacancyId}`;
    return id;
  };
  it('requires candidate, application and vacancy visibility through assignment, ownership and sourcing transitions', async () => {
    const candidateId = await candidateRow(rec2);
    const vacancyId = await vacancyRow('OPEN', rec2);
    await fixture.admin`insert into app.vacancy_recruiter (vacancy_id, user_id, assigned_by) values (${vacancyId}, ${rec1}, ${adminId})`;
    const read = () => parity(viewer('recruiter1.gambling@demo'));
    expect(await read()).not.toContain(vacancyId);
    const appId = await applicationRow(candidateId, vacancyId, rec2);
    expect(await read()).not.toContain(vacancyId);
    await fixture.admin`update app.candidate set owner_id = ${rec1}, sourcer_id = ${rec1} where id = ${candidateId}`;
    expect(await read()).not.toContain(vacancyId);
    await fixture.admin`update app.application set owner_id = ${rec1} where id = ${appId}`;
    expect(await read()).toContain(vacancyId);
    await fixture.admin`delete from app.vacancy_recruiter where vacancy_id = ${vacancyId}`;
    expect(await read()).toContain(vacancyId);
    await fixture.admin`insert into app.vacancy_recruiter (vacancy_id, user_id, assigned_by) values (${vacancyId}, ${rec2}, ${adminId})`;
    await fixture.admin`update app.application set owner_id = ${rec2}, sourcer_id = ${rec1} where id = ${appId}`;
    expect(await read()).not.toContain(vacancyId);
    await fixture.admin`delete from app.vacancy_recruiter where vacancy_id = ${vacancyId}`;
    expect(await read()).toContain(vacancyId);
    await fixture.admin`update app.application set deleted_at = ${FIXED_CLOCK_ISO}, deleted_by = ${adminId}, delete_reason = 'fixture cleanup' where id = ${appId}`;
    expect(await read()).not.toContain(vacancyId);
  });
  it('removes options independently for candidate deletion, merge, purge, application deletion and vacancy deletion', async () => {
    const candidateId = await candidateRow();
    const otherCandidate = await candidateRow();
    const vacancyId = await vacancyRow();
    const appId = await applicationRow(candidateId, vacancyId);
    const read = () => parity(viewer('head.recruiter.gambling@demo'));
    expect(await read()).toContain(vacancyId);
    await fixture.admin`update app.candidate set deleted_at = ${FIXED_CLOCK_ISO}, deleted_by = ${adminId}, delete_reason = 'fixture cleanup' where id = ${candidateId}`;
    expect(await read()).not.toContain(vacancyId);
    await fixture.admin`update app.candidate set deleted_at = null, deleted_by = null, delete_reason = null, merged_into_id = ${otherCandidate} where id = ${candidateId}`;
    expect(await read()).not.toContain(vacancyId);
    await fixture.admin`update app.candidate set merged_into_id = null, purged_at = ${FIXED_CLOCK_ISO}, full_name = null, search_name = '', search_contacts = '' where id = ${candidateId}`;
    expect(await read()).not.toContain(vacancyId);
    await fixture.admin`update app.candidate set purged_at = null, full_name = 'Scoped option candidate', search_name = 'scoped option candidate' where id = ${candidateId}`;
    expect(await read()).toContain(vacancyId);
    await fixture.admin`update app.application set deleted_at = ${FIXED_CLOCK_ISO}, deleted_by = ${adminId}, delete_reason = 'fixture cleanup' where id = ${appId}`;
    expect(await read()).not.toContain(vacancyId);
    await fixture.admin`update app.application set deleted_at = null, deleted_by = null, delete_reason = null where id = ${appId}`;
    await fixture.admin`update app.vacancy set deleted_at = ${FIXED_CLOCK_ISO}, deleted_by = ${adminId}, delete_reason = 'fixture cleanup' where id = ${vacancyId}`;
    expect(await read()).not.toContain(vacancyId);
  });
  it('preserves private author-only drafts and never-opened cancellations versus opened cancellations', async () => {
    const candidateId = await candidateRow(rec1, rec2);
    const draft = await vacancyRow('DRAFT');
    const cancelledDraft = await vacancyRow('CANCELLED');
    const openedCancelled = await vacancyRow('CANCELLED', rec1, true);
    for (const id of [draft, cancelledDraft, openedCancelled]) {
      await applicationRow(candidateId, id, rec1, rec2);
      await fixture.admin`insert into app.vacancy_recruiter (vacancy_id, user_id, assigned_by) values (${id}, ${rec2}, ${adminId})`;
    }
    const owner = viewer('recruiter1.gambling@demo');
    expect(await parity(owner)).toEqual(
      expect.arrayContaining([draft, cancelledDraft, openedCancelled]),
    );
    for (const id of [draft, cancelledDraft])
      expect(await parity(viewer('recruiter2.gambling@demo'))).not.toContain(
        id,
      );
    expect(await parity(viewer('recruiter2.gambling@demo'))).toContain(
      openedCancelled,
    );
    const grants = new Map(owner.auth.grants);
    grants.delete('vacancy.create');
    const noAuthor = { ...owner, auth: { ...owner.auth, grants } };
    expect(await parity(noAuthor)).not.toContain(draft);
    expect(await parity(noAuthor)).not.toContain(cancelledDraft);
  });
  it('uses reached-stage and matching Team Lead visibility even for closed applications', async () => {
    const candidateId = await candidateRow();
    const vacancyId = await vacancyRow();
    const appId = await applicationRow(candidateId, vacancyId);
    expect(await parity(viewer('hr@demo'))).not.toContain(vacancyId);
    expect(await parity(viewer('vasyl.tl@demo'))).not.toContain(vacancyId);
    await fixture.admin`update app.application set max_stage_reached = 5 where id = ${appId}`;
    expect(await parity(viewer('hr@demo'))).toContain(vacancyId);
    expect(await parity(viewer('head.hr@demo'))).toContain(vacancyId);
    expect(await parity(viewer('vasyl.tl@demo'))).toContain(vacancyId);
    await fixture.admin`update app.application set team_lead_id = ${userId('taras.tl@demo')} where id = ${appId}`;
    expect(await parity(viewer('vasyl.tl@demo'))).not.toContain(vacancyId);
    expect(await parity(viewer('taras.tl@demo'))).not.toContain(vacancyId);
    await fixture.admin`update app.vacancy set team_lead_id = ${userId('taras.tl@demo')} where id = ${vacancyId}`;
    expect(await parity(viewer('taras.tl@demo'))).toContain(vacancyId);
  });
  it('deduplicates qualifying applications and applies the500limit after complete visibility and ordering', async () => {
    const candidateId = await candidateRow();
    const ids: string[] = [];
    for (let n = 0; n < CANDIDATE_OPTIONS_MAX + 1; n += 1) {
      const id = await vacancyRow();
      ids.push(id);
      await applicationRow(candidateId, id);
    }
    await applicationRow(candidateId, ids[ids.length - 1]!);
    const hidden = await vacancyRow('DRAFT', rec2);
    await applicationRow(candidateId, hidden);
    const actual = await parity(viewer('head.recruiter.gambling@demo'));
    expect(actual).toEqual(ids.slice(-CANDIDATE_OPTIONS_MAX).reverse());
    expect(actual).not.toContain(hidden);
    expect(new Set(actual).size).toBe(CANDIDATE_OPTIONS_MAX);
  }, 120_000);
});
