import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CANDIDATE_OPTIONS_MAX } from '../../lib/candidate-options';
import {
  candidateFilterOptionsSchema,
  candidateListQuerySchema,
  candidatePageSchema,
  candidateSearchBodySchema,
  type CandidateFilterOptions,
  type CandidatePage,
} from '../../lib/schemas/candidate';
import { rateLimitSecret } from '../../server/config/runtime';
import * as schema from '../../server/db/schema';
import { createRouteFactory } from '../../server/http/define-route';
import { createApiRegistry } from '../../server/http/openapi';
import { describeError } from '../../server/observability/logger';
import { sealCandidateCursor } from '../../server/security/candidate-cursor';
import {
  getCandidateFilterOptions,
  listCandidatePage,
  searchCandidatePage,
} from '../../server/services/candidate';
import { z } from 'zod';
import { TEST_APP_URL } from '../support/auth-fakes';
import { createAuthFixture } from '../support/auth-fixture';
import { startJwksFixture } from '../unit/auth/jwks-fixture';

let jwks: Awaited<ReturnType<typeof startJwksFixture>>;
let fixture: ReturnType<typeof createAuthFixture>;
beforeAll(async () => {
  jwks = await startJwksFixture();
  fixture = createAuthFixture(jwks, 'migration');
});
afterAll(async () => {
  await Promise.all([jwks.stop(), fixture.close()]);
});

type Args = Parameters<
  Parameters<ReturnType<typeof createAuthFixture>['run']>[0]
>[0];
type Identity = Args['identity'] | null;

const SECRET_NAME = 'Незвичайнийпошукрядок';
const SHORT_TEXT = 'Ґє';
const AT = '2026-11-14T09:00:00.000Z';

/** The same specs as `app/api/v1/candidates/**`, built on the fixture's transaction so CSRF, auth, Zod, service and response schema all run. */
function routes(args: Args, identity: Identity) {
  const logs: string[] = [];
  const defineRoute = createRouteFactory({
    db: () => args.ctx.db,
    clock: args.ctx.clock,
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
  const list = defineRoute(
    {
      method: 'GET',
      path: '/candidates',
      operationId: 'listCandidates',
      permission: 'candidate.read',
      summary: 'List',
      tags: ['Candidates'],
      query: candidateListQuerySchema,
      response: candidatePageSchema,
      errors: [404],
    },
    (ctx, { query }) => listCandidatePage(ctx, query),
  );
  const find = defineRoute(
    {
      method: 'POST',
      path: '/candidates/search',
      operationId: 'searchCandidates',
      permission: 'candidate.read',
      summary: 'Search',
      tags: ['Candidates'],
      body: candidateSearchBodySchema,
      response: candidatePageSchema,
      errors: [404, 429],
    },
    (ctx, { body }) => searchCandidatePage(ctx, body),
  );
  const options = defineRoute(
    {
      method: 'GET',
      path: '/candidates/filter-options',
      operationId: 'getCandidateFilterOptions',
      permission: 'candidate.read',
      summary: 'Options',
      tags: ['Candidates'],
      response: candidateFilterOptionsSchema,
      errors: [404],
    },
    (ctx) => getCandidateFilterOptions(ctx),
  );
  const probe = defineRoute(
    {
      method: 'GET',
      path: '/candidates/{candidateId}',
      operationId: 'probeCandidate',
      params: z.object({ candidateId: z.uuid() }),
      summary: 'Unknown object',
      tags: ['Candidates'],
      response: z.object({}),
      errors: [404],
    },
    async () => ({}),
  );
  const request = (
    path: string,
    init: { method?: string; headers?: Record<string, string>; body?: string },
  ) =>
    new Request(`${TEST_APP_URL}/api/v1${path}`, {
      method: init.method ?? 'GET',
      headers: init.headers,
      ...(init.body === undefined ? {} : { body: init.body }),
    });
  const post = { origin: TEST_APP_URL, 'content-type': 'application/json' };
  const csrf = { ...post, 'x-csrf-protection': '1' };
  return {
    logs,
    list: (query = '') =>
      list(request(`/candidates${query}`, {}), { params: Promise.resolve({}) }),
    options: () =>
      options(request('/candidates/filter-options', {}), {
        params: Promise.resolve({}),
      }),
    unknown: () =>
      probe(request('/candidates/not-a-uuid', {}), {
        params: Promise.resolve({ candidateId: 'not-a-uuid' }),
      }),
    search: (
      body: unknown,
      headers: Record<string, string> = csrf,
      raw?: string,
    ) =>
      find(
        request('/candidates/search', {
          method: 'POST',
          headers,
          body: raw ?? JSON.stringify(body),
        }),
        { params: Promise.resolve({}) },
      ),
    csrf,
    post,
  };
}

async function candidates(args: Args, names: string[]) {
  for (const name of names)
    await args.ctx.db.insert(schema.candidate).values({
      verticalId: args.user.verticalId,
      fullName: name,
      searchName: name.toLowerCase(),
      sourcerId: args.user.id,
      ownerId: args.user.id,
      sourcerSince: new Date(AT),
      lastActivityAt: new Date(AT),
      sourceChannel: 'OTHER',
    });
}

const asFinance = async (args: Args) => {
  await args.ctx.db
    .delete(schema.userRole)
    .where(eq(schema.userRole.userId, args.user.id));
  await args.ctx.db
    .insert(schema.userRole)
    .values({ userId: args.user.id, role: 'FINANCE' });
};
const asHead = async (args: Args) => {
  await args.ctx.db
    .delete(schema.userRole)
    .where(eq(schema.userRole.userId, args.user.id));
  await args.ctx.db.insert(schema.userRole).values({
    userId: args.user.id,
    role: 'HEAD_RECRUITER',
    verticalId: args.user.verticalId,
  });
};
const stripId = async (response: Response) => {
  const body = (await response.json()) as Record<string, unknown>;
  delete body.requestId;
  return body;
};

describe('candidate routes over HTTP: transport and authentication [SEC-ADR-021 F]', () => {
  it('refuses a search without Origin or without the CSRF header, and answers 200 with both', async () => {
    await fixture.run(async (args) => {
      const api = routes(args, args.identity);
      const body = { q: 'Алла' };
      const withoutOrigin = await api.search(body, {
        'content-type': 'application/json',
        'x-csrf-protection': '1',
      });
      expect(withoutOrigin.status).toBe(403);
      expect(await withoutOrigin.json()).toMatchObject({
        code: 'CSRF_FORBIDDEN',
      });
      const withoutHeader = await api.search(body, api.post);
      expect(withoutHeader.status).toBe(403);
      expect(await withoutHeader.json()).toMatchObject({
        code: 'CSRF_FORBIDDEN',
      });
      expect((await api.search(body, api.csrf)).status).toBe(200);
    });
  });

  it('answers 401 without a session on every candidate route', async () => {
    await fixture.run(async (args) => {
      const api = routes(args, null);
      for (const response of [
        await api.list(),
        await api.options(),
        await api.search({ q: 'Алла' }),
      ]) {
        expect(response.status).toBe(401);
        expect(await response.json()).toMatchObject({
          code: 'UNAUTHENTICATED',
        });
      }
    });
  });

  it('gives Finance the same 404 body as an unknown object, with private no-store on 200 and 404', async () => {
    await fixture.run(async (args) => {
      await candidates(args, ['Алла']);
      const unknown = await routes(args, args.identity).unknown();
      expect(unknown.status).toBe(404);
      const expected = await stripId(unknown);
      expect(expected).toMatchObject({ code: 'NOT_FOUND' });

      const ok = routes(args, args.identity);
      for (const response of [
        await ok.list(),
        await ok.options(),
        await ok.search({ q: 'Алла' }),
      ]) {
        expect(response.status).toBe(200);
        expect(response.headers.get('cache-control')).toBe('private, no-store');
      }

      await asFinance(args);
      const finance = routes(args, args.identity);
      for (const response of [
        await finance.list(),
        await finance.options(),
        await finance.search({ q: 'Алла' }),
      ]) {
        expect(response.status).toBe(404);
        expect(response.headers.get('cache-control')).toBe('private, no-store');
        expect(await stripId(response)).toEqual(expected);
      }
    });
  });
});

describe('candidate routes over HTTP: input and output rules [SEC-ADR-021 F]', () => {
  it('refuses an unknown body key, a 101-character query and a NUL without echoing the input', async () => {
    await fixture.run(async (args) => {
      const api = routes(args, args.identity);
      const refused: [string, unknown, string, string][] = [
        ['unknown key', { q: 'Алла', [SECRET_NAME]: 1 }, SECRET_NAME, 'body'],
        [
          'unknown filter key',
          { q: 'Алла', filters: { [SECRET_NAME]: 1 } },
          SECRET_NAME,
          'body.filters',
        ],
        [
          '101 characters',
          { q: `${SECRET_NAME}${'а'.repeat(80)}` },
          SECRET_NAME,
          'body.q',
        ],
        ['NUL', { q: `${SECRET_NAME}\u0000` }, SECRET_NAME, 'body.q'],
      ];
      for (const [label, body, echo, path] of refused) {
        const response = await api.search(body);
        const text = await response.text();
        expect(response.status, label).toBe(400);
        expect(text, label).not.toContain(echo);
        expect(JSON.parse(text), label).toMatchObject({
          code: 'VALIDATION_FAILED',
          errors: [{ path }],
        });
      }
      expect(api.logs.join('\n')).not.toContain(SECRET_NAME);
    });
  });

  it('refuses a cursor it did not issue without echoing it, on both routes', async () => {
    await fixture.run(async (args) => {
      const api = routes(args, args.identity);
      const forged = 'ZGVmaW5pdGVseS1ub3QtYS1jdXJzb3ItdG9rZW4';
      const yearZero = sealCandidateCursor(
        {
          lastActivityAt: new Date('0000-06-01T00:00:00.000Z'),
          id: randomUUID(),
        },
        rateLimitSecret(),
      );
      const other = sealCandidateCursor(
        { lastActivityAt: new Date(AT), id: randomUUID() },
        `${rateLimitSecret()}-rotated`,
      );
      for (const cursor of [forged, yearZero, other, 'a b']) {
        const fromList = await api.list(
          `?cursor=${encodeURIComponent(cursor)}`,
        );
        const fromSearch = await api.search({ q: 'Алла', cursor });
        for (const response of [fromList, fromSearch]) {
          const text = await response.text();
          expect(response.status, cursor).toBe(400);
          expect(text).not.toContain(cursor);
          expect(JSON.parse(text)).toMatchObject({
            code: 'VALIDATION_FAILED',
            errors: [{ code: expect.any(String) }],
          });
        }
      }
    });
  });

  it('never logs the search text', async () => {
    await fixture.run(async (args) => {
      await candidates(args, [SECRET_NAME]);
      const api = routes(args, args.identity);
      const found = await api.search({ q: SECRET_NAME });
      expect(((await found.json()) as CandidatePage).items).toHaveLength(1);
      await api.search({ q: SHORT_TEXT });
      await api.search({ q: `${SECRET_NAME}\u0000` });
      await api.search({ q: SECRET_NAME, cursor: 'bad cursor' });
      expect(api.logs).toHaveLength(4);
      for (const entry of api.logs) {
        expect(entry).not.toContain(SECRET_NAME);
        expect(entry).not.toContain(SHORT_TEXT);
      }
    });
  });

  it('ignores `q` on the list route', async () => {
    await fixture.run(async (args) => {
      await candidates(args, ['Алла', 'Борис']);
      const api = routes(args, args.identity);
      const plain = (await (await api.list()).json()) as CandidatePage;
      const withQ = (await (await api.list('?q=Алла')).json()) as CandidatePage;
      expect(plain.items).toHaveLength(2);
      expect(withQ.items.map((item) => item.id)).toEqual(
        plain.items.map((item) => item.id),
      );
    });
  });

  it('answers the 121st search of a minute with 429 and Retry-After', async () => {
    await fixture.run(async (args) => {
      const api = routes(args, args.identity);
      for (let n = 0; n < 120; n += 1)
        expect((await api.search({ q: 'Алла' })).status).toBe(200);
      const limited = await api.search({ q: 'Алла' });
      expect(limited.status).toBe(429);
      expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
      expect(await limited.json()).toMatchObject({ code: 'RATE_LIMITED' });
    });
  });

  it('sends no total anywhere', async () => {
    await fixture.run(async (args) => {
      await candidates(args, ['Алла']);
      const api = routes(args, args.identity);
      for (const response of [
        await api.list(),
        await api.search({ q: 'Алла' }),
        await api.options(),
      ]) {
        const text = await response.text();
        expect(response.status).toBe(200);
        expect(text).not.toMatch(/"total"/i);
        expect(Object.keys(JSON.parse(text))).not.toContain('total');
      }
    });
  });
});

describe('candidate filter options: the caps [SEC-ADR-021 C]', () => {
  it('returns at most 500 owners and 500 vacancies in a fixed order, from the same statements', async () => {
    await fixture.run(async (args) => {
      await asHead(args);
      const db = args.ctx.db;
      const vertical = args.user.verticalId;
      const total = CANDIDATE_OPTIONS_MAX + 1;
      const [position] = await db
        .insert(schema.position)
        .values({
          verticalId: vertical,
          name: `Позиція ${randomUUID()}`,
          nameKey: randomUUID(),
          createdBy: args.user.id,
        })
        .returning({ id: schema.position.id });
      const tag = randomUUID();
      await db.execute(sql`
        insert into app.app_user (email, full_name)
        select 'cap-' || n || '-' || ${tag} || '@fixture.test', 'Власник ' || lpad(n::text, 4, '0')
        from generate_series(1, ${total}) n`);
      await db.execute(sql`
        insert into app.vacancy (vertical_id, position_id, title, recruiter_initiated, status, opened_at, created_by)
        select ${vertical}::uuid, ${position!.id}::uuid, 'Вакансія ' || lpad(n::text, 4, '0'), true, 'OPEN', ${AT}::timestamptz, ${args.user.id}::uuid
        from generate_series(1, ${total}) n`);
      await db.execute(sql`
        insert into app.candidate (vertical_id, full_name, search_name, sourcer_id, owner_id, sourcer_since, last_activity_at, source_channel)
        select ${vertical}::uuid, 'Кандидат ' || right(u.full_name, 4), 'кандидат ' || right(u.full_name, 4), ${args.user.id}::uuid, u.id, ${AT}::timestamptz, ${AT}::timestamptz, 'OTHER'
        from app.app_user u where u.email like ${`cap-%-${tag}@fixture.test`}`);
      await db.execute(sql`
        insert into app.application (candidate_id, vacancy_id, vertical_id, position_id, stage, max_stage_reached, owner_id, sourcer_id, source_type, stage_entered_at, last_activity_at)
        select c.id, v.id, c.vertical_id, v.position_id, 'NEW', 1, c.owner_id, c.sourcer_id, 'DIRECT', ${AT}::timestamptz, ${AT}::timestamptz
        from app.candidate c join app.vacancy v on v.vertical_id = c.vertical_id and right(v.title, 4) = right(c.full_name, 4)
        where c.vertical_id = ${vertical}::uuid`);

      const response = await routes(args, args.identity).options();
      expect(response.status).toBe(200);
      const options = (await response.json()) as CandidateFilterOptions;
      expect(options.owners).toHaveLength(CANDIDATE_OPTIONS_MAX);
      expect(options.vacancies).toHaveLength(CANDIDATE_OPTIONS_MAX);
      expect(options.owners.map((owner) => owner.fullName)).toEqual(
        Array.from(
          { length: CANDIDATE_OPTIONS_MAX },
          (_, i) => `Власник ${String(i + 1).padStart(4, '0')}`,
        ),
      );
      expect(options.vacancies.map((vacancy) => vacancy.title)).toEqual(
        Array.from(
          { length: CANDIDATE_OPTIONS_MAX },
          (_, i) => `Вакансія ${String(total - i).padStart(4, '0')}`,
        ),
      );
    });
  }, 120_000);
});
