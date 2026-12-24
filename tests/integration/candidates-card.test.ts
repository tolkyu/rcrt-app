import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import type { CandidateHistoryPage } from '../../lib/schemas/candidate-card';
import {
  candidateListQuerySchema,
  candidateSearchBodySchema,
} from '../../lib/schemas/candidate';
import {
  candidatePoolVisibleWhere,
  seesCandidatePool,
} from '../../server/authz/candidate-scope';
import type { RoleDefinitions } from '../../server/authz/context';
import { logger } from '../../server/observability/logger';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { fixedClock } from '../../server/domain/clock';
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../server/http/errors';
import { rateLimitSecret } from '../../server/config/runtime';
import { sealHistoryCursor } from '../../server/security/candidate-cursor';
import {
  listCandidatePage,
  searchCandidatePage,
} from '../../server/services/candidate';
import {
  getCandidateCard,
  getCandidateHistory,
} from '../../server/services/candidate-card';
import { listRejectionReasons } from '../../server/services/rejection-reasons';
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
import {
  demoVacancyId,
  seedDemoVacancies,
} from '../../server/db/seed/vacancies';
import { createTemporaryDatabase } from './temporary-database';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
const appDb = () => drizzle(db.runtime, { schema });
const adminDb = () => drizzle(db.admin, { schema });
const G = DEMO_VERTICALS.gambling;
const C = DEMO_VERTICALS.crypto;
const userId = (email: string) => demoId(`user:${email}`);
const BASE = new Date(FIXED_CLOCK_ISO);
const cid = demoCandidateId;

const ADMIN = 'admin@demo';
const HEAD = 'head.recruiter.gambling@demo';
const REC1 = 'recruiter1.gambling@demo';
const REC2 = 'recruiter2.gambling@demo';
const RECC = 'recruiter.crypto@demo';
const HEAD_HR = 'head.hr@demo';
const HR = 'hr@demo';
const VASYL = 'vasyl.tl@demo';
const TARAS = 'taras.tl@demo';
const TL_CRYPTO = 'tl.crypto@demo';
const FINANCE = 'finance@demo';
const READERS = [
  ADMIN,
  HEAD,
  REC1,
  REC2,
  RECC,
  HEAD_HR,
  HR,
  VASYL,
  TARAS,
  TL_CRYPTO,
] as const;

type Roles = readonly { role: string; verticalId: string | null }[];
function context(
  email: string,
  options: { roles?: Roles; as?: string; aal?: 'aal1' | 'aal2' } = {},
): RequestContext {
  const aal = options.aal ?? 'aal2';
  const roles =
    options.roles ?? DEMO_USERS.find((u) => u.email === email)!.roles;
  return {
    requestId: randomUUID(),
    ip: null,
    userAgent: null,
    mutationId: null,
    identity: {
      authUserId: randomUUID(),
      sessionId: randomUUID(),
      aal,
    },
    auth: buildAuthContext({
      userId: (options.as ?? userId(email)) as UserId,
      roles,
      aal,
      timezone: 'Europe/Kyiv',
    }),
    db: appDb(),
    clock: fixedClock(BASE),
  };
}

const card = (email: string, id: string, roles?: Roles) =>
  getCandidateCard(context(email, roles ? { roles } : {}), id);
const history = (
  email: string,
  id: string,
  query: {
    filter?: 'all' | 'stages' | 'fields' | 'files';
    cursor?: string;
  } = {},
  roles?: Roles,
) =>
  getCandidateHistory(context(email, roles ? { roles } : {}), id, {
    filter: query.filter ?? 'all',
    ...(query.cursor ? { cursor: query.cursor } : {}),
  });
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as unknown;
const keysOf = (value: object) => Object.keys(value).sort();

async function newCandidate(
  over: Partial<typeof schema.candidate.$inferInsert> = {},
) {
  const name = `Фікстура ${randomUUID()}`;
  const [row] = await adminDb()
    .insert(schema.candidate)
    .values({
      verticalId: G,
      fullName: name,
      searchName: name.toLowerCase(),
      sourcerId: userId(REC1),
      ownerId: userId(REC1),
      sourcerSince: BASE,
      lastActivityAt: BASE,
      sourceChannel: 'OTHER',
      ...over,
    })
    .returning({ id: schema.candidate.id });
  return row!.id;
}

async function newEvent(
  candidateId: string,
  type: string,
  at: Date,
  over: Partial<typeof schema.entityEvent.$inferInsert> = {},
  pii?: Record<string, unknown>,
) {
  const [row] = await adminDb()
    .insert(schema.entityEvent)
    .values({
      occurredAt: at,
      actorKind: 'USER',
      actorId: userId(REC1),
      type,
      verticalId: G,
      candidateId,
      subjectType: 'candidate',
      subjectId: candidateId,
      payload: { v: 1 },
      ...over,
    })
    .returning({ id: schema.entityEvent.id });
  if (pii)
    await adminDb()
      .insert(schema.entityEventPii)
      .values({ eventId: row!.id, data: pii });
  return row!.id;
}

async function newApplication(
  candidateId: string,
  over: Partial<typeof schema.application.$inferInsert> = {},
) {
  const vacancyId = demoVacancyId('vasyl-facebook-senior');
  const [vacancy] = await adminDb()
    .select()
    .from(schema.vacancy)
    .where(eq(schema.vacancy.id, vacancyId));
  const [row] = await adminDb()
    .insert(schema.application)
    .values({
      candidateId,
      vacancyId,
      verticalId: vacancy!.verticalId,
      positionId: vacancy!.positionId,
      teamLeadId: vacancy!.teamLeadId,
      stage: 'NEW',
      maxStageReached: 1,
      ownerId: userId(REC1),
      sourcerId: userId(REC1),
      sourceType: 'DIRECT',
      stageEnteredAt: BASE,
      lastActivityAt: BASE,
      ...over,
    })
    .returning({ id: schema.application.id });
  return row!.id;
}

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
  await seedDemoVacancies(db.source);
  await seedDemoCandidates(db.source);
}, 120_000);
afterAll(() => db.drop());

const BASE_KEYS = [
  'applications',
  'canEdit',
  'canTransfer',
  'canSetFormerEmployee',
  'canClearFormerEmployee',
  'canMerge',
  'photoFileId',
  'canDelete',
  'canAddToVacancy',
  'verticalId',
  'currentCompany',
  'currentTitle',
  'expectedSalary',
  'fullName',
  'id',
  'lastActivityAt',
  'linkedinUrl',
  'location',
  'owner',
  'portfolioUrls',
  'publicNo',
  'sourceChannel',
  'tags',
  'version',
];
const WITH = (...extra: string[]) => [...BASE_KEYS, ...extra].sort();
const IHOR = cid('ihor-bondarenko');
const ROUTED = cid('routed-chain');
const TRANSFERRED = cid('transferred');
const DELETED = cid('deleted');

async function refused(run: () => Promise<unknown>) {
  const error = await run().then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(NotFoundError);
  return error as NotFoundError;
}

describe('candidate card: read scope per role [VIS-01, CAND-04, D52, D144]', () => {
  it.each(READERS)(
    '%s opens exactly the candidates the list shows, and the history agrees',
    async (email) => {
      const listed = new Set(
        (
          await listCandidatePage(
            context(email),
            candidateListQuerySchema.parse({}),
          )
        ).items.map((item) => item.id),
      );
      expect(listed.size).toBeGreaterThan(0);
      for (const c of DEMO_CANDIDATES) {
        const id = cid(c.key);
        if (listed.has(id)) {
          expect((await card(email, id)).id, c.key).toBe(id);
          expect(
            (await history(email, id)).items.length,
            c.key,
          ).toBeGreaterThanOrEqual(0);
        } else {
          await refused(() => card(email, id));
          for (const filter of ['all', 'stages', 'fields', 'files'] as const)
            await refused(() => history(email, id, { filter }));
        }
      }
    },
    60_000,
  );

  it('Finance, a user without roles, an unknown id, a malformed id and the soft-deleted candidate are all the same 404', async () => {
    const errors = await Promise.all([
      refused(() => card(FINANCE, IHOR)),
      refused(() => card(ADMIN, randomUUID())),
      refused(() => card(ADMIN, 'not-a-uuid')),
      refused(() => card(ADMIN, DELETED)),
      refused(() => card(HEAD, DELETED)),
      refused(() => card(REC1, DELETED)),
      refused(() => card('nobody@demo', IHOR, [])),
      refused(() => history(FINANCE, IHOR)),
      refused(() => history(ADMIN, randomUUID())),
      refused(() => history(ADMIN, 'not-a-uuid')),
      refused(() => history(ADMIN, DELETED)),
    ]);
    for (const error of errors) {
      expect(error.message).toBe(errors[0]!.message);
      expect(error.status).toBe(404);
    }
  });

  it('a purged stub and a merged-away candidate are 404 for everyone', async () => {
    const winner = await newCandidate();
    const loser = await newCandidate({ mergedIntoId: winner });
    const purged = await newCandidate({
      fullName: null,
      searchName: '',
      purgedAt: BASE,
      deletedAt: BASE,
      deletedBy: userId(HEAD),
    });
    for (const email of [ADMIN, HEAD, REC1]) {
      await refused(() => card(email, loser));
      await refused(() => history(email, loser));
      await refused(() => card(email, purged));
      await refused(() => history(email, purged));
    }
  });

  it('a candidate transferred to Крипто: only Admin and the new vertical open the card, old-vertical roles get 404 [D144, D146]', async () => {
    await refused(() => card(HEAD, TRANSFERRED));
    await refused(() => card(REC1, TRANSFERRED));
    await refused(() => card(VASYL, TRANSFERRED));
    await refused(() => history(VASYL, TRANSFERRED));
    await refused(() => history(HEAD, TRANSFERRED));
    const admin = await card(ADMIN, TRANSFERRED);
    expect(admin.applications).toHaveLength(1);
    expect(admin.status).toBe('POOL');
    const crypto = await card(RECC, TRANSFERRED);
    expect(crypto.applications).toEqual([]);
    expect(crypto.status).toBe('POOL');
    expect(crypto.contacts).toBeDefined();
    await refused(() => card(TL_CRYPTO, TRANSFERRED));
  });

  it('a sourcer who also holds Recruiter in the new vertical regains access [N-8]', async () => {
    const roles = [
      { role: 'RECRUITER', verticalId: G },
      { role: 'RECRUITER', verticalId: C },
    ];
    expect((await card(REC1, TRANSFERRED, roles)).id).toBe(TRANSFERRED);
  });
});

describe('candidate card: «Додати до вакансії» flag [STORY-CAND-03-1, CAND-03]', () => {
  it('is set for Admin, Head Recruiter and Recruiter of the candidate vertical and clear for HR, Head HR and Team Lead', async () => {
    for (const email of [ADMIN, HEAD, REC1]) {
      const result = await card(email, IHOR);
      expect([email, result.canAddToVacancy, result.verticalId]).toEqual([
        email,
        true,
        G,
      ]);
    }
    for (const email of [HEAD_HR, HR, VASYL])
      expect([email, (await card(email, IHOR)).canAddToVacancy]).toEqual([
        email,
        false,
      ]);
  });
});

describe('candidate card: former-employee and merge flags [CAND-05, CAND-02, D66, D143]', () => {
  const flags = async (email: string, id: string) => {
    const result = await card(email, id);
    return [
      result.canSetFormerEmployee,
      result.canClearFormerEmployee,
      result.canMerge,
    ];
  };

  it.each([
    [ADMIN, [true, false, true]],
    [HEAD, [true, false, true]],
    [REC1, [true, false, false]],
    [HR, [false, false, false]],
    [HEAD_HR, [false, false, false]],
    [VASYL, [false, false, false]],
  ])('%s gets set, clear and merge flags on Ігор', async (email, expected) => {
    expect(await flags(email, IHOR)).toEqual(expected);
  });

  it('a set flag may be cleared by an Admin only, and never by an Admin who benefits [DG-19]', async () => {
    const other = await newCandidate({
      formerEmployee: true,
      formerEmployeeLeftOn: '2026-10-01',
    });
    expect((await flags(ADMIN, other))[1]).toBe(true);
    for (const email of [HEAD, REC1])
      expect((await flags(email, other))[1]).toBe(false);
    const read = await card(HEAD, other);
    expect(read.formerEmployeeLeftOn).toBe('2026-10-01');
    const own = await newCandidate({
      formerEmployee: true,
      formerEmployeeLeftOn: '2026-10-01',
      sourcerId: userId(ADMIN),
    });
    expect((await flags(ADMIN, own))[1]).toBe(false);
  });
});

describe('candidate card: the DTO per role [B-2, D139, N-12, N-13]', () => {
  it('Team Lead Vasyl opens Ігор at probation day 35 of 90: LinkedIn, salary, one application, no contacts, no status [XP]', async () => {
    const result = await card(VASYL, IHOR);
    const raw = json(result) as Record<string, unknown>;
    expect(keysOf(raw)).toEqual(WITH());
    expect(result.linkedinUrl).toMatch(/^https:\/\/linkedin\.com\/in\//);
    expect(result.expectedSalary).toEqual({
      amountMinor: '300000',
      currency: 'USD',
    });
    expect(result.applications).toHaveLength(1);
    expect(result.applications[0]).toMatchObject({
      id: demoApplicationId('ihor-bondarenko', 0),
      stage: 'PROBATION',
      reachedStage: 'PROBATION',
      closedAt: null,
      probation: { day: 35, length: 90, daysLeft: 55 },
    });
    const text = JSON.stringify(raw);
    for (const forbidden of [
      'demo.candidate.',
      '@example.com',
      '+38000',
      'demo_cand_',
      '"contacts"',
      '"email"',
      '"phone"',
      '"telegram"',
    ])
      expect(text, forbidden).not.toContain(forbidden);
  });

  it.each([
    [
      ADMIN,
      WITH(
        'contacts',
        'status',
        'formerEmployee',
        'formerEmployeeLeftOn',
        'createdAt',
      ),
    ],
    [
      HEAD,
      WITH(
        'contacts',
        'status',
        'formerEmployee',
        'formerEmployeeLeftOn',
        'createdAt',
      ),
    ],
    [
      REC1,
      WITH('contacts', 'status', 'formerEmployee', 'formerEmployeeLeftOn'),
    ],
    [HR, WITH('contacts')],
    [HEAD_HR, WITH('contacts')],
    [VASYL, WITH()],
  ])('%s sees the key set of its scope on Ігор', async (email, expected) => {
    expect(keysOf(json(await card(email, IHOR)) as object)).toEqual(expected);
  });

  it.each([
    [ADMIN, true],
    [HEAD, true],
    [REC1, true],
    [HR, false],
    [HEAD_HR, false],
    [VASYL, false],
  ])(
    '%s gets canEdit=%s on Ігор, the PATCH scope [D159]',
    async (email, expected) => {
      expect((await card(email, IHOR)).canEdit).toBe(expected);
    },
  );

  it('shows contacts to HR and the owner with their values, and never to Team Lead', async () => {
    const owner = await card(REC1, IHOR);
    expect(owner.contacts).toEqual({
      email: expect.stringContaining('@example.com'),
      phone: expect.stringMatching(/^\+38000/),
      telegram: expect.stringMatching(/^@demo_cand_/),
    });
    expect((await card(HR, IHOR)).contacts).toEqual(owner.contacts);
    expect((await card(VASYL, IHOR)).contacts).toBeUndefined();
    expect(
      (await card(TARAS, cid('taras-polygraph'))).contacts,
    ).toBeUndefined();
  });

  it('shows the salary expectation to every reader, and a null one as null [D139]', async () => {
    for (const email of [VASYL, HR, REC1, HEAD])
      expect((await card(email, IHOR)).expectedSalary?.amountMinor).toBe(
        '300000',
      );
    expect(
      (await card(HEAD, cid('denys-hryhorenko'))).expectedSalary,
    ).toBeNull();
  });

  it('a Recruiter who reads through an application only gets contacts but no status, no flag and the application activity [B-2]', async () => {
    const candidateId = await newCandidate({
      sourcerId: userId(REC2),
      ownerId: userId(REC2),
      lastActivityAt: new Date('2026-11-20T10:00:00.000Z'),
      formerEmployee: true,
    });
    await newApplication(candidateId, {
      ownerId: userId(REC1),
      sourcerId: userId(REC2),
      lastActivityAt: new Date('2026-11-10T10:00:00.000Z'),
    });
    const viaApplication = await card(REC1, candidateId);
    expect(keysOf(json(viaApplication) as object)).toEqual(WITH('contacts'));
    expect(viaApplication.lastActivityAt).toBe('2026-11-10T10:00:00.000Z');
    const own = await card(REC2, candidateId);
    expect(own.status).toBe('ACTIVE');
    expect(own.formerEmployee).toBe(true);
    expect(own.lastActivityAt).toBe('2026-11-20T10:00:00.000Z');
    expect(viaApplication.canEdit).toBe(false);
  });

  it('the former-employee flag goes to Admin, Head Recruiter and the own Recruiter only [N-13]', async () => {
    const id = cid('maksym-rudenko');
    await adminDb()
      .update(schema.candidate)
      .set({ formerEmployee: true })
      .where(eq(schema.candidate.id, id));
    try {
      expect((await card(ADMIN, id)).formerEmployee).toBe(true);
      expect((await card(HEAD, id)).formerEmployee).toBe(true);
      expect((await card(REC1, id)).formerEmployee).toBe(true);
      for (const email of [HR, HEAD_HR, VASYL])
        expect(
          keysOf(json(await card(email, id)) as object),
          email,
        ).not.toContain('formerEmployee');
    } finally {
      await adminDb()
        .update(schema.candidate)
        .set({ formerEmployee: false })
        .where(eq(schema.candidate.id, id));
    }
  });

  it('a mixed role keeps each grant in its own vertical: Recruiter in Гемблінг, Team Lead in Крипто [XN]', async () => {
    const roles = [
      { role: 'RECRUITER', verticalId: G },
      { role: 'TEAM_LEAD', verticalId: C },
    ];
    const own = await card(REC1, IHOR, roles);
    expect(own.contacts).toBeDefined();
    expect(own.status).toBe('ACTIVE');
    const asLead = await getCandidateCard(
      context(TL_CRYPTO, { roles }),
      cid('crypto-trader-submitted'),
    );
    expect(keysOf(json(asLead) as object)).toEqual(WITH());
    await refused(() => card(RECC, cid('crypto-trader-submitted'), roles));
  });

  it('shows an inactive owner with the flag set [D142]', async () => {
    const owner = await newCandidate({ ownerId: userId(REC2) });
    await adminDb()
      .update(schema.appUser)
      .set({ isActive: false, deactivatedAt: BASE })
      .where(eq(schema.appUser.id, userId(REC2)));
    try {
      expect((await card(HEAD, owner)).owner).toMatchObject({
        id: userId(REC2),
        isActive: false,
      });
    } finally {
      await adminDb()
        .update(schema.appUser)
        .set({ isActive: true, deactivatedAt: null })
        .where(eq(schema.appUser.id, userId(REC2)));
    }
  });
});

describe('candidate card: applications and the routed chain [D52, D53, N-12]', () => {
  const VASYL_APP = demoApplicationId('routed-chain', 0);
  const TARAS_APP = demoApplicationId('routed-chain', 1);

  it('Vasyl sees only his ended application, Taras only his, neither sees a link to the other [XR]', async () => {
    const vasyl = await card(VASYL, ROUTED);
    expect(vasyl.applications.map((a) => a.id)).toEqual([VASYL_APP]);
    expect(vasyl.applications[0]).toMatchObject({
      stage: 'REJECTED',
      reachedStage: 'SUBMITTED_TO_TL',
    });
    expect(vasyl.applications[0]!.closedAt).not.toBeNull();
    expect(vasyl.status).toBeUndefined();
    expect(vasyl.contacts).toBeUndefined();
    const taras = await card(TARAS, ROUTED);
    expect(taras.applications.map((a) => a.id)).toEqual([TARAS_APP]);
    expect(taras.applications[0]).not.toHaveProperty('routedFromApplicationId');
    expect(JSON.stringify(taras)).not.toContain(VASYL_APP);
    expect(taras.status).toBeUndefined();
    expect(taras.contacts).toBeUndefined();
  });

  it('the owning Recruiter, Head Recruiter and Admin see both and the link', async () => {
    for (const email of [REC1, HEAD, ADMIN]) {
      const result = await card(email, ROUTED);
      expect(result.applications.map((a) => a.id).sort(), email).toEqual(
        [VASYL_APP, TARAS_APP].sort(),
      );
      expect(
        result.applications.find((a) => a.id === TARAS_APP),
        email,
      ).toMatchObject({ routedFromApplicationId: VASYL_APP });
      expect(result.status).toBe('ACTIVE');
    }
  });

  it('open applications come first, then the newest stage change', async () => {
    const result = await card(ADMIN, ROUTED);
    expect(result.applications.map((a) => a.id)).toEqual([
      TARAS_APP,
      VASYL_APP,
    ]);
  });

  it('REC2, the other vertical and HR get 404 on a candidate they have no application on', async () => {
    await refused(() => card(REC2, ROUTED));
    await refused(() => card(RECC, ROUTED));
    await refused(() => card(HR, ROUTED));
    await refused(() => card(TL_CRYPTO, ROUTED));
  });

  it('Taras does not open a candidate who is only on Vasyl’s vacancy, and HR does not open one below Polygraph', async () => {
    await refused(() => card(TARAS, IHOR));
    await refused(() => card(HR, cid('taras-new')));
    await refused(() => card(VASYL, cid('taras-new')));
  });
});

describe('candidate history: scope and redaction [B-1, D53, D139, ADR-003]', () => {
  const VASYL_APP = demoApplicationId('routed-chain', 0);
  const TARAS_APP = demoApplicationId('routed-chain', 1);

  it('Vasyl sees no event of Taras’s application and Taras none of Vasyl’s [XR]', async () => {
    const vasyl = await history(VASYL, ROUTED);
    expect(vasyl.items.length).toBeGreaterThan(0);
    expect(new Set(vasyl.items.map((item) => item.applicationId))).toEqual(
      new Set([VASYL_APP]),
    );
    const taras = await history(TARAS, ROUTED);
    expect(new Set(taras.items.map((item) => item.applicationId))).toEqual(
      new Set([TARAS_APP]),
    );
    expect(JSON.stringify(taras)).not.toContain(VASYL_APP);
    const head = await history(HEAD, ROUTED);
    expect(new Set(head.items.map((item) => item.applicationId))).toEqual(
      new Set([VASYL_APP, TARAS_APP]),
    );
  });

  it('every event of a role belongs to a visible application or to the candidate', async () => {
    for (const email of [VASYL, TARAS, HR, REC1]) {
      const visible = new Set(
        (await card(email, ROUTED).catch(() => null))?.applications.map(
          (a) => a.id,
        ) ?? [],
      );
      const result = await history(email, ROUTED).catch(() => null);
      if (!result) continue;
      for (const item of result.items)
        expect(
          item.applicationId === null || visible.has(item.applicationId),
          email,
        ).toBe(true);
    }
  });

  it('an event on an application the reader may not open never appears, whatever its type or filter', async () => {
    const id = await newCandidate();
    const hidden = await newApplication(id, {
      teamLeadId: userId(TARAS),
      vacancyId: demoVacancyId('taras-facebook'),
    });
    await newEvent(id, 'application.created', BASE, {
      applicationId: hidden,
      subjectType: 'application',
      subjectId: hidden,
      payload: { v: 1, sourceType: 'DIRECT' },
    });
    for (const filter of ['all', 'stages'] as const) {
      expect((await history(HEAD, id, { filter })).items).toHaveLength(1);
      expect(
        (await history(VASYL, id, { filter }).catch(() => null))?.items ?? [],
      ).toEqual([]);
    }
  });

  it('shows an event by a deactivated actor with his name and the inactive flag, and a system event without an actor', async () => {
    const id = await newCandidate();
    const away = userId(REC2);
    await adminDb()
      .update(schema.appUser)
      .set({ isActive: false, deactivatedAt: BASE })
      .where(eq(schema.appUser.id, away));
    try {
      await newEvent(id, 'candidate.updated', new Date(BASE.getTime() - 1000), {
        actorId: away,
        payload: { v: 1, fields: ['location'] },
      });
      await newEvent(id, 'candidate.created', new Date(BASE.getTime() - 2000), {
        actorKind: 'SYSTEM',
        actorId: null,
      });
      const items = (await history(HEAD, id)).items;
      expect(items.map((item) => item.type)).toEqual([
        'candidate.updated',
        'candidate.created',
      ]);
      expect(items[0]!.actor).toMatchObject({ id: away, isActive: false });
      expect(items[0]!.actor?.fullName).toBeTruthy();
      expect(items[1]!.actor).toBeNull();
    } finally {
      await adminDb()
        .update(schema.appUser)
        .set({ isActive: true, deactivatedAt: null })
        .where(eq(schema.appUser.id, away));
    }
  });

  it('profile changes show field names only: no payload value, no entity_event_pii, no extra key reaches the response [D139]', async () => {
    const id = await newCandidate();
    const secretPhone = '+380671234567';
    const secretMail = 'secret.person@example.com';
    const secretComment = 'Секретний коментар про кандидата';
    await newEvent(
      id,
      'candidate.updated',
      BASE,
      {
        payload: {
          v: 1,
          fields: ['phone', 'email'],
          old: secretPhone,
          new: secretMail,
          comment: secretComment,
        },
      },
      { old: secretPhone, new: secretMail },
    );
    await newEvent(
      id,
      'application.stage_changed',
      new Date(BASE.getTime() - 1000),
      {
        payload: {
          v: 1,
          from: 'NEW',
          to: 'REJECTED',
          reasonCode: 'SALARY_MISMATCH',
          comment: secretComment,
        },
        subjectType: 'application',
        applicationId: await newApplication(id, {
          stage: 'REJECTED',
          closedAt: BASE,
          closedReasonCode: 'SALARY_MISMATCH',
        }),
      },
      { comment: secretComment },
    );
    for (const email of [ADMIN, HEAD, REC1, VASYL]) {
      const result = await history(email, id).catch(() => null);
      if (!result) continue;
      const text = JSON.stringify(result);
      for (const secret of [secretPhone, secretMail, secretComment])
        expect(text, `${email} ${secret}`).not.toContain(secret);
      const updated = result.items.find((i) => i.type === 'candidate.updated');
      expect(updated).toMatchObject({ data: { fields: ['phone', 'email'] } });
      expect(keysOf((updated as { data: object }).data)).toEqual(['fields']);
    }
  });

  it('hides non-GENERAL events and every type outside the allowlist', async () => {
    const id = await newCandidate();
    await newEvent(id, 'candidate.updated', BASE, {
      payload: { v: 1, fields: ['location'] },
    });
    await newEvent(id, 'candidate.updated', new Date(BASE.getTime() - 1), {
      payload: { v: 1, fields: ['salary'] },
      sensitivity: 'SALARY',
    });
    for (const type of [
      'comment.added',
      'interview.scheduled',
      'offer.sent',
      'bonus.adjusted',
      'polygraph.assigned',
      'vacancy.updated',
    ])
      await newEvent(id, type, new Date(BASE.getTime() - 2));
    const result = await history(ADMIN, id);
    expect(result.items.map((i) => i.type)).toEqual(['candidate.updated']);
  });

  it('flag events reach only readers who see the flag [N-13]', async () => {
    const id = await newCandidate({ formerEmployee: true });
    await newEvent(id, 'candidate.flag_set', BASE, {
      payload: { v: 1, flag: 'FORMER_EMPLOYEE' },
    });
    await newApplication(id, {
      stage: 'POLYGRAPH',
      maxStageReached: 5,
    });
    await adminDb()
      .update(schema.application)
      .set({ tlDecision: 'ACCEPTED' })
      .where(eq(schema.application.candidateId, id));
    for (const email of [ADMIN, HEAD, REC1])
      expect(
        (await history(email, id, { filter: 'fields' })).items.map(
          (i) => i.type,
        ),
        email,
      ).toEqual(['candidate.flag_set']);
    for (const email of [HR, VASYL])
      expect(await history(email, id, { filter: 'fields' }), email).toEqual({
        items: [],
        nextCursor: null,
      });
  });

  it('the new vertical sees the transfer, not the old vertical’s application events; Admin sees both [D146]', async () => {
    const crypto = await history(RECC, TRANSFERRED);
    expect(crypto.items.map((i) => i.type)).toEqual([
      'candidate.vertical_transferred',
    ]);
    expect(crypto.items[0]).not.toHaveProperty('data');
    const admin = await history(ADMIN, TRANSFERRED);
    expect(admin.items.map((i) => i.type)).toContain(
      'candidate.vertical_transferred',
    );
    expect(admin.items.map((i) => i.type)).toContain(
      'application.stage_changed',
    );
  });

  it('the winner shows the events of a merged-away candidate; the loser itself is 404', async () => {
    const winner = await newCandidate();
    const loser = await newCandidate({ mergedIntoId: winner });
    await newEvent(winner, 'candidate.updated', BASE, {
      payload: { v: 1, fields: ['location'] },
    });
    await newEvent(loser, 'candidate.created', new Date(BASE.getTime() - 5000));
    expect((await history(ADMIN, winner)).items.map((i) => i.type)).toEqual([
      'candidate.updated',
      'candidate.created',
    ]);
    await refused(() => history(ADMIN, loser));
  });

  it('the stage and file filters pick their own types', async () => {
    const id = await newCandidate();
    const app = await newApplication(id);
    const at = (n: number) => new Date(BASE.getTime() - n);
    await newEvent(id, 'application.created', at(1), {
      applicationId: app,
      payload: { v: 1, sourceType: 'DIRECT' },
    });
    await newEvent(id, 'candidate.updated', at(2), {
      payload: { v: 1, fields: ['tags'] },
    });
    await newEvent(id, 'candidate.file_uploaded', at(3), {
      payload: { v: 1, kind: 'CV', version: 1 },
    });
    await newEvent(id, 'candidate.photo_set', at(4));
    const types = async (filter: 'all' | 'stages' | 'fields' | 'files') =>
      (await history(ADMIN, id, { filter })).items.map((i) => i.type);
    expect(await types('all')).toEqual([
      'application.created',
      'candidate.updated',
      'candidate.file_uploaded',
      'candidate.photo_set',
    ]);
    expect(await types('stages')).toEqual(['application.created']);
    expect(await types('fields')).toEqual(['candidate.updated']);
    expect(await types('files')).toEqual([
      'candidate.file_uploaded',
      'candidate.photo_set',
    ]);
  });
});

describe('candidate history: paging, cursor and ties [SEC-ADR-021 A]', () => {
  let id: string;
  let expectedOrder: string[];
  beforeAll(async () => {
    id = await newCandidate();
    const tie = new Date('2026-11-10T10:00:00.000Z');
    for (let n = 0; n < 40; n += 1)
      await newEvent(id, 'candidate.updated', tie, {
        payload: { v: 1, fields: ['tags'] },
      });
    for (let n = 0; n < 35; n += 1)
      await newEvent(
        id,
        'candidate.updated',
        new Date(tie.getTime() - (n + 1) * 1000),
        {
          payload: { v: 1, fields: ['location'] },
        },
      );
    const rows = await adminDb()
      .select({ id: schema.entityEvent.id })
      .from(schema.entityEvent)
      .where(eq(schema.entityEvent.candidateId, id))
      .orderBy(
        sql`${schema.entityEvent.occurredAt} desc`,
        sql`${schema.entityEvent.id} desc`,
      );
    expectedOrder = rows.map((row) => row.id.toString());
  });

  async function all(email: string, filter: 'all' | 'fields' = 'all') {
    const ids: string[] = [];
    const sizes: number[] = [];
    let cursor: string | undefined;
    do {
      const page: CandidateHistoryPage = await history(email, id, {
        filter,
        ...(cursor ? { cursor } : {}),
      });
      sizes.push(page.items.length);
      ids.push(...page.items.map((item) => item.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    return { ids, sizes };
  }

  it('pages 30, 30, 15 newest first with no duplicate and no gap, ties by event id', async () => {
    const { ids, sizes } = await all(HEAD);
    expect(sizes).toEqual([30, 30, 15]);
    expect(ids).toEqual(expectedOrder);
  });

  it('a page of exactly 30 has no next cursor', async () => {
    const small = await newCandidate();
    for (let n = 0; n < 30; n += 1)
      await newEvent(small, 'candidate.updated', new Date(BASE.getTime() - n), {
        payload: { v: 1, fields: ['tags'] },
      });
    const page = await history(HEAD, small);
    expect(page.items).toHaveLength(30);
    expect(page.nextCursor).toBeNull();
  });

  it('seals the position: the cursor holds neither time nor event id', async () => {
    const first = await history(HEAD, id);
    expect(first.nextCursor).toMatch(/^[A-Za-z0-9_-]{59}$/);
    const raw = Buffer.from(first.nextCursor!, 'base64url');
    const lastId = BigInt(first.items.at(-1)!.id);
    const plain = Buffer.alloc(8);
    plain.writeBigInt64BE(lastId);
    expect(raw.includes(plain)).toBe(false);
  });

  it('refuses a cursor from another filter, another candidate, a forged or a tampered one with 400 and no echo', async () => {
    const first = await history(HEAD, id);
    const cursor = first.nextCursor!;
    const other = await newCandidate();
    await newEvent(other, 'candidate.updated', BASE, {
      payload: { v: 1, fields: ['tags'] },
    });
    const flipped = `${cursor.slice(0, 10)}${cursor[10] === 'A' ? 'B' : 'A'}${cursor.slice(11)}`;
    const foreign = sealHistoryCursor(
      { occurredAt: BASE, eventId: 5n },
      `${id}:all`,
      `${rateLimitSecret()}-rotated`,
    );
    const attempts: [string, () => Promise<unknown>, string][] = [
      ['filter', () => history(HEAD, id, { filter: 'fields', cursor }), cursor],
      ['candidate', () => history(HEAD, other, { cursor }), cursor],
      ['tampered', () => history(HEAD, id, { cursor: flipped }), flipped],
      [
        'forged',
        () => history(HEAD, id, { cursor: 'ZGVmaW5pdGVseS1ub3QtYS1jdXJzb3I' }),
        'ZGVmaW5pdGVs',
      ],
      ['secret', () => history(HEAD, id, { cursor: foreign }), foreign],
    ];
    for (const [label, run, echoed] of attempts) {
      const error = await run().then(
        () => null,
        (caught: unknown) => caught,
      );
      expect(error, label).toBeInstanceOf(ValidationError);
      expect(
        JSON.stringify((error as ValidationError).errors),
        label,
      ).not.toContain(echoed);
      expect(
        JSON.stringify((error as ValidationError).errors),
        label,
      ).toContain('query.cursor');
    }
  });

  it('orders ties by event id also when two merged candidates share the instant', async () => {
    const winner = await newCandidate();
    const loser = await newCandidate({ mergedIntoId: winner });
    const tie = new Date('2026-11-12T10:00:00.000Z');
    for (let n = 0; n < 45; n += 1)
      await newEvent(n % 2 === 0 ? winner : loser, 'candidate.updated', tie, {
        payload: { v: 1, fields: ['tags'] },
      });
    const expected = (
      await adminDb()
        .select({ id: schema.entityEvent.id })
        .from(schema.entityEvent)
        .where(inArray(schema.entityEvent.candidateId, [winner, loser]))
        .orderBy(desc(schema.entityEvent.id))
    ).map((row) => row.id.toString());
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page: CandidateHistoryPage = await history(HEAD, winner, {
        ...(cursor ? { cursor } : {}),
      });
      seen.push(...page.items.map((item) => item.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(seen).toEqual(expected);
  });

  it('answers 404 before it looks at the cursor, so a cursor cannot probe an invisible candidate', async () => {
    await refused(() => history(REC2, id, { cursor: 'garbage' }));
    await refused(() => history(FINANCE, id, { cursor: 'garbage' }));
    await refused(() => history(ADMIN, randomUUID(), { cursor: 'garbage' }));
  });

  it('a cursor issued to one role replays inside the scope of the next caller, never wider', async () => {
    const cursor = (await history(ADMIN, id)).nextCursor!;
    const replay = await history(HEAD, id, { cursor });
    expect(replay.items.map((i) => i.id)).toEqual(expectedOrder.slice(30, 60));
    await refused(() => history(REC2, id, { cursor }));
  });
});

const eventTypes = (page: CandidateHistoryPage) =>
  page.items.map((item) => item.type);

async function transferredToCrypto() {
  const at = (minutes: number) => new Date(BASE.getTime() + minutes * 60_000);
  const id = await newCandidate();
  const loser = await newCandidate({ mergedIntoId: id });
  await newEvent(id, 'candidate.created', at(-60));
  await newEvent(id, 'candidate.updated', at(-50), {
    payload: { v: 1, fields: ['location'] },
  });
  await newEvent(id, 'candidate.file_uploaded', at(-40), {
    payload: { v: 1, kind: 'CV' },
  });
  await newEvent(loser, 'candidate.created', at(-70));
  await newEvent(id, 'candidate.merged', at(-30));
  await adminDb()
    .update(schema.candidate)
    .set({ verticalId: C, ownerId: userId(RECC) })
    .where(eq(schema.candidate.id, id));
  await newEvent(id, 'candidate.vertical_transferred', at(-20), {
    verticalId: C,
    actorId: userId(HEAD),
    payload: { v: 1 },
  });
  return { id, at };
}

async function cryptoApplication(candidateId: string, reached: number) {
  const vacancyId = demoVacancyId('crypto-trader-open');
  const [vacancy] = await adminDb()
    .select()
    .from(schema.vacancy)
    .where(eq(schema.vacancy.id, vacancyId));
  const [row] = await adminDb()
    .insert(schema.application)
    .values({
      candidateId,
      vacancyId,
      verticalId: C,
      positionId: vacancy!.positionId,
      teamLeadId: vacancy!.teamLeadId,
      stage: 'REJECTED',
      maxStageReached: reached,
      ownerId: userId(RECC),
      sourcerId: userId(RECC),
      sourceType: 'DIRECT',
      stageEnteredAt: BASE,
      lastActivityAt: BASE,
      closedAt: BASE,
      closedReasonCode: 'SALARY_MISMATCH',
    })
    .returning({ id: schema.application.id });
  return row!.id;
}

describe('candidate history: events of the old vertical after a transfer [L-2, D146]', () => {
  const HEAD_CRYPTO = [{ role: 'HEAD_RECRUITER', verticalId: C }];

  it('Admin sees every event; the new vertical sees only the transfer, whatever the filter', async () => {
    const { id } = await transferredToCrypto();
    await cryptoApplication(id, 5);
    expect(eventTypes(await history(ADMIN, id)).sort()).toEqual([
      'candidate.created',
      'candidate.created',
      'candidate.file_uploaded',
      'candidate.merged',
      'candidate.updated',
      'candidate.vertical_transferred',
    ]);
    const readers = [
      history(RECC, id),
      history(HEAD, id, {}, HEAD_CRYPTO),
      history(HR, id),
      history(HEAD_HR, id),
    ];
    for (const page of await Promise.all(readers))
      expect(eventTypes(page)).toEqual(['candidate.vertical_transferred']);
    for (const filter of ['stages', 'fields', 'files'] as const)
      expect((await history(RECC, id, { filter })).items).toEqual([]);
  });

  it('the new vertical sees its own later events next to the transfer, and none of the old actors', async () => {
    const { id, at } = await transferredToCrypto();
    await newEvent(id, 'candidate.updated', at(10), {
      verticalId: C,
      actorId: userId(RECC),
      payload: { v: 1, fields: ['currentTitle'] },
    });
    const page = await history(RECC, id);
    expect(eventTypes(page)).toEqual([
      'candidate.updated',
      'candidate.vertical_transferred',
    ]);
    expect(page.items.map((item) => item.actor?.id)).toEqual([
      userId(RECC),
      userId(HEAD),
    ]);
  });
});

describe('candidate history: an application event without an application id [L-1]', () => {
  it('is hidden from every reader, Admin and pool readers included', async () => {
    const id = await newCandidate();
    await newApplication(id, {
      stage: 'SUBMITTED_TO_TL',
      maxStageReached: 3,
    });
    await newEvent(id, 'candidate.updated', BASE, {
      payload: { v: 1, fields: ['location'] },
    });
    await newEvent(id, 'application.stage_changed', BASE, {
      applicationId: null,
      payload: { v: 1, from: 'NEW', to: 'IN_WORK' },
    });
    await newEvent(id, 'application.owner_reassigned', BASE, {
      applicationId: null,
    });
    for (const email of [ADMIN, HEAD, REC1, VASYL])
      expect(eventTypes(await history(email, id)), email).toEqual([
        'candidate.updated',
      ]);
  });
});

describe('candidate history: part 3.2 rows [VIS-01, VIS-02, ADR-025]', () => {
  const seed = async (maxStageReached: number) => {
    const id = await newCandidate();
    const applicationId = await newApplication(id, {
      stage: maxStageReached === 5 ? 'POLYGRAPH' : 'TL_INTERVIEW',
      maxStageReached,
    });
    await newEvent(id, 'candidate.updated', BASE, {
      payload: { v: 1, fields: ['location'] },
    });
    await newEvent(id, 'interview.no_show', BASE, {
      applicationId,
      payload: { v: 1, who: 'CANDIDATE' },
    });
    await newEvent(id, 'candidate_email.failed', BASE, { applicationId });
    return id;
  };
  const types = async (email: string, id: string) =>
    eventTypes(await history(email, id)).sort();
  const all = [
    'candidate.updated',
    'candidate_email.failed',
    'interview.no_show',
  ];

  it('hides a candidate_email row without an application from every reader', async () => {
    const id = await newCandidate();
    await newApplication(id, { stage: 'TL_INTERVIEW', maxStageReached: 4 });
    await newEvent(id, 'candidate.updated', BASE, {
      payload: { v: 1, fields: ['location'] },
    });
    await newEvent(id, 'candidate_email.sent_manually', BASE, {
      applicationId: null,
    });
    for (const email of [ADMIN, HEAD, REC1, VASYL])
      expect(await types(email, id), email).toEqual(['candidate.updated']);
  });

  it('reports a link-only change as no time change, and lists only closed reschedule answers', async () => {
    const id = await newCandidate();
    const applicationId = await newApplication(id, {
      stage: 'TL_INTERVIEW',
      maxStageReached: 4,
    });
    const change = async (minute: number, scheduledAt: string) =>
      newEvent(id, 'interview.updated', new Date(+BASE + minute * 60_000), {
        applicationId,
        payload: {
          v: 1,
          previousAt: '2026-11-20T10:00:00.000Z',
          scheduledAt,
          linkChanged: true,
          durationMinutes: null,
        },
      });
    await change(2, '2026-11-20T10:00:00Z');
    await change(1, '2026-11-21T10:00:00.000Z');
    for (const outcome of ['CONFIRMED', 'COUNTERED', 'CLOSED_BY_RESULT'])
      await newEvent(id, 'interview.reschedule_answered', BASE, {
        applicationId,
        payload: { v: 1, outcome },
      });
    const { items } = await history(HEAD, id);
    expect(
      items.map((item) => [
        item.type,
        item.type === 'interview.updated'
          ? item.data?.timeChanged
          : item.type === 'interview.reschedule_answered'
            ? item.data?.outcome
            : null,
      ]),
    ).toEqual([
      ['interview.updated', false],
      ['interview.updated', true],
      ['interview.reschedule_answered', 'CLOSED_BY_RESULT'],
      ['interview.reschedule_answered', 'COUNTERED'],
    ]);
  });

  it('shows HR the application rows only from «Поліграф»', async () => {
    const before = await seed(4);
    await expect(history(HR, before)).rejects.toBeInstanceOf(NotFoundError);
    expect(await types(HR, await seed(5))).toEqual(all);
  });

  it('shows another recruiter the candidate rows only, or nothing', async () => {
    const id = await seed(4);
    expect(await types(REC1, id)).toEqual(all);
    const other = await history(REC2, id).catch((error: unknown) => error);
    if (other instanceof NotFoundError) return;
    expect(JSON.stringify(other)).not.toContain('candidate_email');
    expect(JSON.stringify(other)).not.toContain('interview.no_show');
  });
});

describe('candidate history: a malformed payload [L-3]', () => {
  afterEach(() => vi.restoreAllMocks());

  it('keeps the event without data, keeps the other events and logs only the type and id', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const id = await newCandidate();
    const secret = 'Секретне значення';
    const before = (ms: number) => new Date(BASE.getTime() - ms);
    const broken = await newEvent(id, 'candidate.updated', BASE, {
      payload: { v: 1, fields: secret },
    });
    await newEvent(id, 'application.stage_changed', before(1), {
      applicationId: await newApplication(id),
      payload: { v: 1, from: 'NEW', to: 'IN_WORK', reasonCode: null },
    });
    await newEvent(id, 'candidate.file_uploaded', before(2), {
      payload: { v: 1, kind: 'cv' },
    });
    await newEvent(id, 'candidate.created', before(3));
    const page = await history(HEAD, id);
    expect(eventTypes(page)).toEqual([
      'candidate.updated',
      'application.stage_changed',
      'candidate.file_uploaded',
      'candidate.created',
    ]);
    for (const item of page.items) expect(item).not.toHaveProperty('data');
    expect(warn).toHaveBeenCalledTimes(3);
    expect(warn.mock.calls[0]![0]).toEqual({
      eventId: broken.toString(),
      type: 'candidate.updated',
    });
    expect(JSON.stringify(warn.mock.calls)).not.toContain(secret);
  });
});

describe('candidate card: pre-review cases by direct assertion', () => {
  const ROUTED_VASYL_APP = demoApplicationId('routed-chain', 0);
  const XA = cid('andrii-melnyk');

  it('[7] HR and Head HR of Крипто get 404 on the transferred candidate, card and history', async () => {
    for (const [email, role] of [
      [HR, 'HR'],
      [HEAD_HR, 'HEAD_HR'],
    ] as const) {
      const roles = [{ role, verticalId: C }];
      await refused(() => card(email, TRANSFERRED, roles));
      await refused(() => history(email, TRANSFERRED, {}, roles));
    }
  });

  it('[22] Team Lead Vasyl sees the activity of his visible application, not the candidate’s', async () => {
    const [own] = await adminDb()
      .select({ at: schema.application.lastActivityAt })
      .from(schema.application)
      .where(eq(schema.application.id, ROUTED_VASYL_APP));
    const [whole] = await adminDb()
      .select({ at: schema.candidate.lastActivityAt })
      .from(schema.candidate)
      .where(eq(schema.candidate.id, ROUTED));
    expect(own!.at.getTime()).not.toBe(whole!.at.getTime());
    expect((await card(VASYL, ROUTED)).lastActivityAt).toBe(
      own!.at.toISOString(),
    );
  });

  it('[24] HR and Head HR get 404 on the routed candidate who never passed Polygraph', async () => {
    for (const email of [HR, HEAD_HR]) {
      await refused(() => card(email, ROUTED));
      await refused(() => history(email, ROUTED));
    }
  });

  it('[28] HR and Head HR open the probation candidate: contacts, the application and its probation day, no status', async () => {
    for (const email of [HR, HEAD_HR]) {
      const result = await card(email, IHOR);
      expect(result.contacts).toBeDefined();
      expect(result).not.toHaveProperty('status');
      expect(result.applications).toHaveLength(1);
      expect(result.applications[0]).toMatchObject({
        stage: 'PROBATION',
        probation: { day: 35, length: 90, daysLeft: 55 },
      });
    }
  });

  it('[36] HR gets 404 on a candidate below Polygraph and finds him neither by card nor by phone', async () => {
    await refused(() => card(HR, XA));
    const [row] = await adminDb()
      .select({ phone: schema.candidate.phoneE164 })
      .from(schema.candidate)
      .where(eq(schema.candidate.id, XA));
    const digits = row!.phone!.replace(/\D/g, '');
    const found = await searchCandidatePage(
      context(HR),
      candidateSearchBodySchema.parse({ q: digits }),
    );
    expect(found.items).toEqual([]);
  });

  it('[37] Team Lead Vasyl gets 404 on a candidate who was never submitted and does not list him', async () => {
    await refused(() => card(VASYL, XA));
    await refused(() => history(VASYL, XA));
    const listed = await listCandidatePage(
      context(VASYL),
      candidateListQuerySchema.parse({}),
    );
    expect(listed.items.map((item) => item.id)).not.toContain(XA);
  });

  it('[64] a Team Lead who also sourced the candidate gets neither status nor contacts', async () => {
    const id = await newCandidate({
      sourcerId: userId(VASYL),
      ownerId: userId(VASYL),
    });
    await newApplication(id, {
      stage: 'SUBMITTED_TO_TL',
      maxStageReached: 3,
      ownerId: userId(REC1),
      sourcerId: userId(VASYL),
    });
    const result = await card(VASYL, id);
    expect(result).not.toHaveProperty('status');
    expect(result).not.toHaveProperty('contacts');
    expect(result.applications).toHaveLength(1);
  });
});

describe('candidate card services: the permission guard [SEC-ADR-021 F]', () => {
  it('answers 401 MFA_REQUIRED to an Admin on aal1, on both services', async () => {
    const stepUp = { code: 'MFA_REQUIRED', status: 401 };
    await expect(
      getCandidateCard(context(ADMIN, { aal: 'aal1' }), IHOR),
    ).rejects.toMatchObject(stepUp);
    await expect(
      getCandidateHistory(context(ADMIN, { aal: 'aal1' }), IHOR, {
        filter: 'all',
      }),
    ).rejects.toMatchObject(stepUp);
  });

  it('answers 404 without any grant, on both services, even for a candidate that exists', async () => {
    const none = context('nobody@demo', { roles: [] });
    await refused(() => getCandidateCard(none, IHOR));
    await refused(() => getCandidateHistory(none, IHOR, { filter: 'all' }));
  });
});

describe('seesCandidatePool equals its SQL twin [R-5]', () => {
  const ME = userId(REC1);
  const OTHER = userId(REC2);
  const customs: RoleDefinitions = {
    'custom:vertical': [
      { permission: 'candidate.read', scope: { kind: 'VERTICAL' } },
    ],
    'custom:own': [{ permission: 'candidate.read', scope: { kind: 'OWN' } }],
    'custom:from_stage': [
      {
        permission: 'candidate.read',
        scope: { kind: 'VERTICAL_FROM_STAGE', stage: 'POLYGRAPH' },
      },
    ],
    'custom:submitted': [
      { permission: 'candidate.read', scope: { kind: 'SUBMITTED_TO_ME' } },
    ],
    'custom:global': [
      { permission: 'candidate.read', scope: { kind: 'GLOBAL' } },
    ],
  };
  const pool: { role: string; verticalId: string | null }[] = [
    { role: 'ADMIN', verticalId: null },
    { role: 'FINANCE', verticalId: null },
    { role: 'custom:global', verticalId: null },
    ...[
      'HEAD_RECRUITER',
      'RECRUITER',
      'HEAD_HR',
      'HR',
      'TEAM_LEAD',
      'custom:vertical',
      'custom:own',
      'custom:from_stage',
      'custom:submitted',
    ].flatMap((role) => [
      { role, verticalId: G },
      { role, verticalId: C },
    ]),
  ];
  const combinations = [
    [],
    ...pool.map((a) => [a]),
    ...pool.flatMap((a, i) => pool.slice(i + 1).map((b) => [a, b])),
  ];

  it('agrees on every role, vertical, owner, sourcer and MFA combination', async () => {
    const rows = [];
    for (const verticalId of [G, C])
      for (const [sourcerId, ownerId] of [
        [ME, OTHER],
        [OTHER, ME],
        [OTHER, OTHER],
        [ME, ME],
      ] as const)
        rows.push({
          id: await newCandidate({ verticalId, sourcerId, ownerId }),
          verticalId,
          sourcerId,
          ownerId,
        });
    const ids = rows.map((row) => row.id);
    let compared = 0;
    for (const aal of ['aal1', 'aal2'] as const)
      for (const roles of combinations) {
        const auth = buildAuthContext(
          { userId: ME as UserId, roles, aal, timezone: 'Europe/Kyiv' },
          customs,
        );
        const inSql = new Set(
          (
            await appDb()
              .select({ id: schema.candidate.id })
              .from(schema.candidate)
              .where(
                and(
                  inArray(schema.candidate.id, ids),
                  candidatePoolVisibleWhere(auth),
                ),
              )
          ).map((row) => row.id),
        );
        for (const row of rows) {
          expect(
            seesCandidatePool(auth, row),
            `${aal} ${JSON.stringify(roles)} ${row.verticalId} ${row.sourcerId} ${row.ownerId}`,
          ).toBe(inSql.has(row.id));
          compared += 1;
        }
      }
    expect(compared).toBe(combinations.length * 2 * rows.length);
  }, 120_000);
});

const closeFlags = async (email: string, id: string) =>
  (await card(email, id)).applications.map((application) => [
    application.stage,
    application.canReject,
    application.canWithdraw,
  ]);

describe('candidate card: close flags [STORY-CAND-03-4, D142, D158]', () => {
  const OLENA = cid('olena-shevchuk');

  it.each([ADMIN, HEAD, REC1])(
    'sets both flags and the version at NEW for %s',
    async (email) => {
      expect(await closeFlags(email, OLENA)).toEqual([['NEW', true, true]]);
      expect((await card(email, OLENA)).applications[0]!.version).toBe(1);
    },
  );

  it.each([HEAD_HR, HR, TARAS, RECC, FINANCE])(
    'answers 404 for %s, who may not open the candidate',
    async (email) => {
      await expect(card(email, OLENA)).rejects.toBeInstanceOf(NotFoundError);
    },
  );

  it.each(['IN_WORK', 'SUBMITTED_TO_TL'] as const)(
    'sets both flags at %s for an Admin [PIPE-02]',
    async (stage) => {
      const [row] = await adminDb()
        .select({ candidateId: schema.application.candidateId })
        .from(schema.application)
        .innerJoin(
          schema.candidate,
          eq(schema.candidate.id, schema.application.candidateId),
        )
        .where(
          and(
            eq(schema.application.stage, stage),
            isNull(schema.application.deletedAt),
            isNull(schema.candidate.deletedAt),
          ),
        )
        .limit(1);
      const flags = await closeFlags(ADMIN, row!.candidateId);
      expect(flags.find(([value]) => value === stage)).toEqual([
        stage,
        true,
        true,
      ]);
    },
  );

  it('clears both flags for a Recruiter who reads as the sourcer and does not own the application [ADR-021 B-5]', async () => {
    const id = await newCandidate({ ownerId: userId(REC2) });
    await adminDb()
      .insert(schema.application)
      .values({
        candidateId: id,
        vacancyId: demoVacancyId('vasyl-facebook-senior'),
        verticalId: G,
        ownerId: userId(REC2),
        sourcerId: userId(REC1),
        sourceType: 'DIRECT',
        stage: 'NEW',
        stageEnteredAt: BASE,
        lastActivityAt: BASE,
      });
    expect(await closeFlags(REC1, id)).toEqual([['NEW', false, false]]);
    expect(await closeFlags(REC2, id)).toEqual([['NEW', true, true]]);
  });

  it.each([ADMIN, HEAD, REC1, HR, HEAD_HR, VASYL])(
    'clears both flags past NEW for %s',
    async (email) => {
      expect(await closeFlags(email, IHOR)).toEqual([
        ['PROBATION', false, false],
      ]);
    },
  );
});

describe('rejection reasons of the reject form [STORY-CAND-03-4, Q-69, Q-118]', () => {
  it.each([ADMIN, HEAD, REC1, REC2, RECC])(
    'lists the active offered reasons for %s',
    async (email) => {
      const { items } = await listRejectionReasons(context(email));
      expect(items.map((item) => item.code)).toContain('OTHER');
      expect(items.map((item) => item.code)).not.toContain('VACANCY_DELETED');
      expect(items.find((item) => item.code === 'OTHER')!.requiresComment).toBe(
        true,
      );
    },
  );

  it.each([HEAD_HR, HR, VASYL, TARAS, TL_CRYPTO])(
    'refuses %s with 403',
    async (email) => {
      await expect(listRejectionReasons(context(email))).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    },
  );

  it('answers Finance 404', async () => {
    await expect(listRejectionReasons(context(FINANCE))).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });
});
