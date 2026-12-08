import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  candidateCardSchema,
  candidateHistoryPageSchema,
  candidateHistoryQuerySchema,
  candidateIdParamsSchema,
  type CandidateCard,
  type CandidateHistoryPage,
} from '../../lib/schemas/candidate-card';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import * as schema from '../../server/db/schema';
import { fixedClock } from '../../server/domain/clock';
import { createRouteFactory } from '../../server/http/define-route';
import { createApiRegistry } from '../../server/http/openapi';
import { describeError } from '../../server/observability/logger';
import {
  demoCandidateId,
  seedDemoCandidates,
} from '../../server/db/seed/candidates';
import { DEMO_VERTICALS, demoId, seedDemo } from '../../server/db/seed/index';
import { seedDemoVacancies } from '../../server/db/seed/vacancies';
import {
  getCandidateCard,
  getCandidateHistory,
} from '../../server/services/candidate-card';
import { FakeAuthServer, TEST_APP_URL } from '../support/auth-fakes';
import { startJwksFixture } from '../unit/auth/jwks-fixture';
import { connectTestDatabase } from './database';
import { createTemporaryDatabase } from './temporary-database';

const BASE = new Date(FIXED_CLOCK_ISO);
const G = DEMO_VERTICALS.gambling;
const userId = (email: string) => demoId(`user:${email}`);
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

const IHOR = cid('ihor-bondarenko');
const ROUTED = cid('routed-chain');
const TARAS_NEW = cid('taras-new');
const TRANSFERRED = cid('transferred');
const DELETED = cid('deleted');
const CRYPTO_POOL = cid('crypto-pool');

const SECRET_PHONE = '+380671234567';
const SECRET_MAIL = 'secret.person@example.com';
const SECRET_COMMENT = 'Секретний коментар про кандидата';
const SECRET_NAME = 'Незвичайнийпошукрядок';

let jwks: Awaited<ReturnType<typeof startJwksFixture>>;
let database: Awaited<ReturnType<typeof createTemporaryDatabase>>;
let provider: FakeAuthServer;
let rawAdmin: ReturnType<typeof connectTestDatabase>;
const logs: string[] = [];
const sessions = new Map<string, { authUserId: string; sessionId: string }>();

const appDb = () => drizzle(database.runtime, { schema });
const adminDb = () => drizzle(database.admin, { schema });

beforeAll(async () => {
  jwks = await startJwksFixture();
  database = await createTemporaryDatabase(async (admin) => {
    await admin`create schema auth`;
    await admin`revoke all on schema auth from public`;
    await admin`create table auth.sessions (
      id uuid primary key,
      user_id uuid not null,
      not_after timestamptz,
      created_at timestamptz not null default now()
    )`;
  });
  rawAdmin = connectTestDatabase(database.source.DATABASE_MIGRATION_URL);
  provider = new FakeAuthServer(jwks, rawAdmin, () => new Date(BASE));
  await seedDemo(database.source);
  await seedDemoVacancies(database.source);
  await seedDemoCandidates(database.source);
}, 120_000);
afterAll(async () => {
  await provider.cleanup();
  await rawAdmin.end();
  await Promise.all([jwks.stop(), database.drop()]);
});

async function identityOf(email: string, aal: 'aal1' | 'aal2') {
  const key = `${email}:${aal}`;
  const known = sessions.get(key);
  if (known) return { ...known, aal };
  const [user] = await adminDb()
    .select({ id: schema.appUser.id, authUserId: schema.appUser.authUserId })
    .from(schema.appUser)
    .where(eq(schema.appUser.id, userId(email)));
  const authUserId = user?.authUserId ?? randomUUID();
  if (!user?.authUserId)
    await adminDb()
      .update(schema.appUser)
      .set({ authUserId })
      .where(eq(schema.appUser.id, userId(email)));
  const { sessionId } = await provider.issueSession(authUserId, aal);
  await adminDb()
    .insert(schema.userSession)
    .values({
      sessionId,
      userId: userId(email),
      method: 'MAGIC_LINK',
      startedAt: BASE,
      lastSeenAt: BASE,
      mfaVerifiedAt: aal === 'aal2' ? BASE : null,
    });
  sessions.set(key, { authUserId, sessionId });
  return { authUserId, sessionId, aal };
}

async function api(email: string | null, aal: 'aal1' | 'aal2' = 'aal2') {
  const identity = email ? await identityOf(email, aal) : null;
  const defineRoute = createRouteFactory({
    db: () => appDb(),
    clock: fixedClock(BASE),
    appUrl: () => TEST_APP_URL,
    registry: createApiRegistry(),
    verifyIdentity: async () => identity,
    onComplete: ({ error, ...entry }) =>
      logs.push(
        JSON.stringify({
          ...entry,
          ...(error === undefined ? {} : { err: describeError(error) }),
        }),
      ),
  });
  const getCard = defineRoute(
    {
      method: 'GET',
      path: '/candidates/{candidateId}',
      operationId: 'getCandidate',
      permission: 'candidate.read',
      summary: 'Card',
      tags: ['Candidates'],
      params: candidateIdParamsSchema,
      response: candidateCardSchema,
      errors: [404],
    },
    (ctx, { params }) => getCandidateCard(ctx, params.candidateId),
  );
  const getHistory = defineRoute(
    {
      method: 'GET',
      path: '/candidates/{candidateId}/history',
      operationId: 'getCandidateHistory',
      permission: 'candidate.read',
      summary: 'History',
      tags: ['Candidates'],
      params: candidateIdParamsSchema,
      query: candidateHistoryQuerySchema,
      response: candidateHistoryPageSchema,
      errors: [404],
    },
    (ctx, { params, query }) =>
      getCandidateHistory(ctx, params.candidateId, query),
  );
  const request = (path: string) =>
    new Request(`${TEST_APP_URL}/api/v1${path}`, { method: 'GET' });
  return {
    card: (id: string, query = '') =>
      getCard(request(`/candidates/${id}${query}`), {
        params: Promise.resolve({ candidateId: id }),
      }),
    history: (id: string, query = '') =>
      getHistory(request(`/candidates/${id}/history${query}`), {
        params: Promise.resolve({ candidateId: id }),
      }),
  };
}

const stripId = async (response: Response) => {
  const body = (await response.json()) as Record<string, unknown>;
  delete body.requestId;
  return body;
};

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

const allowed: readonly (readonly [string, string])[] = [
  [ADMIN, IHOR],
  [ADMIN, ROUTED],
  [ADMIN, TRANSFERRED],
  [ADMIN, CRYPTO_POOL],
  [HEAD, IHOR],
  [HEAD, ROUTED],
  [REC1, IHOR],
  [REC1, ROUTED],
  [RECC, TRANSFERRED],
  [RECC, CRYPTO_POOL],
  [HR, IHOR],
  [HEAD_HR, IHOR],
  [VASYL, IHOR],
  [VASYL, ROUTED],
  [TARAS, ROUTED],
];
const denied: readonly (readonly [string, string])[] = [
  [HEAD, TRANSFERRED],
  [HEAD, CRYPTO_POOL],
  [REC1, TRANSFERRED],
  [REC1, CRYPTO_POOL],
  [REC2, ROUTED],
  [RECC, IHOR],
  [RECC, ROUTED],
  [HR, ROUTED],
  [HR, TARAS_NEW],
  [HEAD_HR, ROUTED],
  [VASYL, TARAS_NEW],
  [VASYL, TRANSFERRED],
  [TARAS, IHOR],
  [TL_CRYPTO, ROUTED],
  [TL_CRYPTO, TRANSFERRED],
  [FINANCE, IHOR],
  [FINANCE, ROUTED],
  [FINANCE, CRYPTO_POOL],
  [ADMIN, DELETED],
  [HEAD, DELETED],
  [REC1, DELETED],
];

describe('candidate card over HTTP: seeded personas with real sessions [CAND-04-2, CARD-10, VIS-01]', () => {
  it.each(allowed)(
    '%s opens %s: card and history answer 200 with private no-store',
    async (email, id) => {
      const routes = await api(email);
      for (const response of [
        await routes.card(id),
        await routes.history(id),
      ]) {
        expect(response.status).toBe(200);
        expect(response.headers.get('cache-control')).toBe('private, no-store');
      }
    },
    30_000,
  );

  it('answers every denied persona and candidate with one identical 404 body on both routes and every history filter', async () => {
    const reference = await stripId(
      await (await api(ADMIN)).card(randomUUID()),
    );
    expect(reference).toMatchObject({ code: 'NOT_FOUND', status: 404 });
    for (const [email, id] of denied) {
      const routes = await api(email);
      const responses = [
        await routes.card(id),
        ...(await Promise.all(
          ['all', 'stages', 'fields', 'files'].map((filter) =>
            routes.history(id, `?filter=${filter}`),
          ),
        )),
      ];
      for (const response of responses) {
        expect(response.status, `${email} ${id}`).toBe(404);
        expect(response.headers.get('cache-control')).toBe('private, no-store');
        expect(await stripId(response), `${email} ${id}`).toEqual(reference);
      }
    }
  }, 120_000);

  it('gives an unknown, a malformed, a merged-away and a purged id the same 404 as a denied one, even to Admin', async () => {
    const winner = await newCandidate();
    const merged = await newCandidate({ mergedIntoId: winner });
    const purged = await newCandidate({
      fullName: null,
      searchName: '',
      purgedAt: BASE,
      deletedAt: BASE,
      deletedBy: userId(HEAD),
    });
    const routes = await api(ADMIN);
    const reference = await stripId(await routes.card(randomUUID()));
    for (const id of [randomUUID(), 'not-a-uuid', merged, purged, DELETED]) {
      for (const response of [
        await routes.card(id),
        await routes.history(id),
        await routes.history(id, '?filter=files'),
      ]) {
        expect(response.status, id).toBe(404);
        expect(await stripId(response), id).toEqual(reference);
      }
    }
    expect((await routes.card(winner)).status).toBe(200);
  });

  it('answers 401 without a session and 401 MFA_REQUIRED for Admin on aal1, never a card', async () => {
    const anonymous = await api(null);
    for (const response of [
      await anonymous.card(IHOR),
      await anonymous.history(IHOR),
    ]) {
      expect(response.status).toBe(401);
      expect(await response.json()).toMatchObject({ code: 'UNAUTHENTICATED' });
    }
    const stepUp = await api(ADMIN, 'aal1');
    for (const response of [
      await stepUp.card(IHOR),
      await stepUp.history(IHOR),
    ]) {
      expect(response.status).toBe(401);
      const text = await response.text();
      expect(JSON.parse(text)).toMatchObject({ code: 'MFA_REQUIRED' });
      expect(text).not.toContain('Бондаренко');
    }
    const unknown = await stepUp.card(randomUUID());
    expect(unknown.status).toBe(401);
  });

  it('lets a mixed-role reader with no privileged grant keep the permitted access on aal1', async () => {
    const aal1 = await api(REC1, 'aal1');
    expect((await aal1.card(IHOR)).status).toBe(200);
    expect((await aal1.history(IHOR)).status).toBe(200);
    const hr = await api(HR, 'aal1');
    expect((await hr.card(IHOR)).status).toBe(200);
  });

  it('shows contacts to Admin, Head Recruiter, the owning Recruiter, HR and Head HR and omits the key for Team Leads', async () => {
    const read = async (email: string, id: string) =>
      (await (await (await api(email)).card(id)).json()) as CandidateCard;
    const owner = await read(REC1, IHOR);
    expect(owner.contacts).toEqual({
      email: expect.stringContaining('@example.com'),
      phone: expect.stringMatching(/^\+38000/),
      telegram: expect.stringMatching(/^@demo_cand_/),
    });
    for (const email of [ADMIN, HEAD, HR, HEAD_HR])
      expect((await read(email, IHOR)).contacts, email).toEqual(owner.contacts);
    for (const [email, id] of [
      [VASYL, IHOR],
      [VASYL, ROUTED],
      [TARAS, ROUTED],
    ] as const) {
      const response = await (await api(email)).card(id);
      const text = await response.text();
      expect(Object.keys(JSON.parse(text)), email).not.toContain('contacts');
      expect(text, email).not.toContain(owner.contacts!.phone!);
      expect(text, email).not.toContain(owner.contacts!.email!);
      expect(text, email).not.toContain(owner.contacts!.telegram!);
    }
  });

  it('keeps each Team Lead to their own application and hides the routed chain link and status', async () => {
    const read = async (email: string) =>
      (await (await (await api(email)).card(ROUTED)).json()) as CandidateCard;
    const vasyl = await read(VASYL);
    const taras = await read(TARAS);
    expect(vasyl.applications).toHaveLength(1);
    expect(taras.applications).toHaveLength(1);
    expect(vasyl.applications[0]!.id).not.toBe(taras.applications[0]!.id);
    expect(JSON.stringify(taras)).not.toContain(vasyl.applications[0]!.id);
    expect(JSON.stringify(vasyl)).not.toContain(taras.applications[0]!.id);
    for (const card of [vasyl, taras]) {
      expect(Object.keys(card)).not.toContain('status');
      expect(Object.keys(card)).not.toContain('formerEmployee');
    }
    const admin = (await (
      await (await api(ADMIN)).card(ROUTED)
    ).json()) as CandidateCard;
    expect(admin.applications).toHaveLength(2);
  });

  it('writes field names only into the history: no old or new value, no PII row, no comment reaches any reader', async () => {
    const id = await newCandidate({ fullName: SECRET_NAME });
    const [event] = await adminDb()
      .insert(schema.entityEvent)
      .values({
        occurredAt: BASE,
        actorKind: 'USER',
        actorId: userId(REC1),
        type: 'candidate.updated',
        verticalId: G,
        candidateId: id,
        subjectType: 'candidate',
        subjectId: id,
        payload: {
          v: 1,
          fields: ['phone', 'email'],
          old: SECRET_PHONE,
          new: SECRET_MAIL,
          comment: SECRET_COMMENT,
        },
      })
      .returning({ id: schema.entityEvent.id });
    await adminDb()
      .insert(schema.entityEventPii)
      .values({
        eventId: event!.id,
        data: { old: SECRET_PHONE, new: SECRET_MAIL, comment: SECRET_COMMENT },
      });
    for (const email of [ADMIN, HEAD, REC1]) {
      const response = await (await api(email)).history(id);
      expect(response.status, email).toBe(200);
      const text = await response.text();
      for (const secret of [SECRET_PHONE, SECRET_MAIL, SECRET_COMMENT])
        expect(text, `${email} ${secret}`).not.toContain(secret);
      const page = JSON.parse(text) as CandidateHistoryPage;
      const updated = page.items.find(
        (item) => item.type === 'candidate.updated',
      );
      expect(updated).toMatchObject({ data: { fields: ['phone', 'email'] } });
      expect(Object.keys((updated as { data: object }).data)).toEqual([
        'fields',
      ]);
    }
    expect(logs.join('\n')).not.toContain(SECRET_PHONE);
    expect(logs.join('\n')).not.toContain(SECRET_MAIL);
    expect(logs.join('\n')).not.toContain(SECRET_COMMENT);
  });

  it('answers 400 VALIDATION_FAILED with a query path, never the input, for a bad filter and a cursor not issued for this candidate and filter', async () => {
    const routes = await api(HEAD);
    const other = await newCandidate();
    const first = (await (
      await routes.history(IHOR)
    ).json()) as CandidateHistoryPage;
    expect(first.items.length).toBeGreaterThan(0);
    const forged = 'ZGVmaW5pdGVseS1ub3QtYS1jdXJzb3ItdG9rZW4';
    const cases: [string, string, string][] = [
      [`${IHOR}`, `?filter=${SECRET_NAME}`, 'query.filter'],
      [`${IHOR}`, '?filter=fields&filter=files', 'query.filter'],
      [`${IHOR}`, `?cursor=${forged}`, 'query.cursor'],
      [`${IHOR}`, `?cursor=${'a'.repeat(161)}`, 'query.cursor'],
      [
        `${IHOR}`,
        `?cursor=${encodeURIComponent(`${SECRET_NAME} x`)}`,
        'query.cursor',
      ],
    ];
    if (first.nextCursor) {
      cases.push([other, `?cursor=${first.nextCursor}`, 'query.cursor']);
      cases.push([
        IHOR,
        `?filter=files&cursor=${first.nextCursor}`,
        'query.cursor',
      ]);
    }
    for (const [id, query, path] of cases) {
      const response = await routes.history(id, query);
      const text = await response.text();
      expect(response.status, query).toBe(400);
      const body = JSON.parse(text) as {
        code: string;
        errors?: { path: string }[];
      };
      expect(body.code, query).toBe('VALIDATION_FAILED');
      expect(
        body.errors?.map((e) => e.path),
        query,
      ).toContain(path);
      expect(text, query).not.toContain(SECRET_NAME);
      expect(text, query).not.toContain(forged);
      expect(text, query).not.toContain('Бондаренко');
    }
    expect(logs.join('\n')).not.toContain(SECRET_NAME);
  });

  it('answers 404 before it opens a cursor, so a cursor cannot probe a candidate the caller may not open, and a malformed query is the same 400 for every caller', async () => {
    const reference = await stripId(await (await api(HR)).card(randomUUID()));
    const forged = 'ZGVmaW5pdGVseS1ub3QtYS1jdXJzb3ItdG9rZW4';
    for (const query of ['?cursor=garbage', `?cursor=${forged}`]) {
      for (const [email, id] of [
        [HR, ROUTED],
        [FINANCE, IHOR],
        [REC2, ROUTED],
      ] as const) {
        const response = await (await api(email)).history(id, query);
        expect(response.status, `${email} ${query}`).toBe(404);
        expect(await stripId(response), `${email} ${query}`).toEqual(reference);
      }
    }
    const malformed = `?cursor=${'a'.repeat(161)}`;
    const bodies = await Promise.all(
      [
        [HEAD, IHOR],
        [HR, ROUTED],
      ].map(async ([email, id]) => {
        const response = await (await api(email!)).history(id!, malformed);
        expect(response.status).toBe(400);
        return stripId(response);
      }),
    );
    expect(bodies[0]).toEqual(bodies[1]);
  });

  it('keeps names, contacts and ids out of every error body and log line', async () => {
    const bodies: string[] = [];
    for (const [email, id] of denied.slice(0, 8)) {
      const routes = await api(email);
      bodies.push(await (await routes.card(id)).text());
      bodies.push(await (await routes.history(id, '?cursor=x')).text());
    }
    const text = bodies.join('\n');
    for (const needle of [
      'Бондаренко',
      'example.com',
      '+380',
      '@demo_cand_',
      IHOR,
      ROUTED,
    ])
      expect(text).not.toContain(needle);
    for (const needle of ['Бондаренко', 'example.com', '+3800', '@demo_cand_'])
      expect(logs.join('\n')).not.toContain(needle);
  });

  it('returns a card that parses against the published schema for every allowed persona', async () => {
    for (const [email, id] of allowed) {
      const routes = await api(email);
      expect(
        candidateCardSchema.safeParse(await (await routes.card(id)).json())
          .success,
        `${email} ${id}`,
      ).toBe(true);
      expect(
        candidateHistoryPageSchema.safeParse(
          await (await routes.history(id)).json(),
        ).success,
        `${email} ${id}`,
      ).toBe(true);
    }
  }, 60_000);
});
