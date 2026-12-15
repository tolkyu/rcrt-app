import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { candidateCardSchema } from '../../lib/schemas/candidate-card';
import { createCandidateSchema } from '../../lib/schemas/candidate-create';
import {
  possibleDuplicatesQuerySchema,
  possibleDuplicatesSchema,
} from '../../lib/schemas/candidate-possible-duplicate';
import * as schema from '../../server/db/schema';
import { DUPLICATE_HIDDEN_DAILY_LIMIT } from '../../server/security/rate-limit';
import { createRouteFactory } from '../../server/http/define-route';
import { createApiRegistry } from '../../server/http/openapi';
import { possibleDuplicateQuery } from '../../server/repositories/candidate-possible-duplicate';
import { createCandidate } from '../../server/services/candidate-create';
import { lookupPossibleDuplicates } from '../../server/services/candidate-possible-duplicate';
import { TEST_APP_URL } from '../support/auth-fakes';
import { createAuthFixture } from '../support/auth-fixture';
import { startJwksFixture } from '../unit/auth/jwks-fixture';

let jwks: Awaited<ReturnType<typeof startJwksFixture>>;
let fixture: ReturnType<typeof createAuthFixture>;
let privileged: ReturnType<typeof createAuthFixture>;
beforeAll(async () => {
  jwks = await startJwksFixture();
  fixture = createAuthFixture(jwks);
  privileged = createAuthFixture(jwks, 'migration');
});
afterAll(async () => {
  await Promise.all([jwks.stop(), fixture.close(), privileged.close()]);
});

type Args = Parameters<
  Parameters<ReturnType<typeof createAuthFixture>['run']>[0]
>[0];
type Identity = Args['identity'];
type Role =
  | 'ADMIN'
  | 'HEAD_RECRUITER'
  | 'RECRUITER'
  | 'HEAD_HR'
  | 'HR'
  | 'TEAM_LEAD'
  | 'FINANCE';
interface Found {
  id: string;
  fullName: string;
  currentTitle: string | null;
  currentCompany: string | null;
  matchedOn: string[];
}

const NAME = 'Олена Шевчук';
const PHONE = '+380671234567';
const SAME_SUFFIX_PHONE = '+380501234567';

function routes(args: Args, identity: Identity) {
  const defineRoute = createRouteFactory({
    db: () => args.ctx.db,
    clock: args.ctx.clock,
    appUrl: () => TEST_APP_URL,
    registry: createApiRegistry(),
    verifyIdentity: async () => identity,
  });
  const post = defineRoute(
    {
      method: 'POST',
      path: '/candidates',
      operationId: 'createCandidate',
      permission: 'candidate.read',
      requireGrant: 'candidate.create',
      idempotent: true,
      summary: 'Create',
      tags: ['Candidates'],
      body: createCandidateSchema,
      response: candidateCardSchema,
      successStatus: 201,
      errors: [403, 404, 409, 429],
    },
    (ctx, { body, idempotencyKey }) =>
      createCandidate(ctx, body, idempotencyKey),
  );
  const lookup = defineRoute(
    {
      method: 'POST',
      path: '/candidates/possible-duplicates',
      operationId: 'lookupPossibleDuplicates',
      permission: 'candidate.read',
      requireGrant: 'candidate.create',
      summary: 'Lookup',
      tags: ['Candidates'],
      body: possibleDuplicatesQuerySchema,
      response: possibleDuplicatesSchema,
      errors: [403, 404, 429],
    },
    (ctx, { body }) => lookupPossibleDuplicates(ctx, body),
  );
  const headers = {
    origin: TEST_APP_URL,
    'content-type': 'application/json',
    'x-csrf-protection': '1',
  };
  const send = (path: string, body: unknown, extra = {}) =>
    new Request(`${TEST_APP_URL}/api/v1${path}`, {
      method: 'POST',
      headers: { ...headers, ...extra },
      body: JSON.stringify(body),
    });
  return {
    create: (body: unknown) =>
      post(send('/candidates', body, { 'idempotency-key': randomUUID() }), {
        params: Promise.resolve({}),
      }),
    lookup: (body: unknown) =>
      lookup(send('/candidates/possible-duplicates', body), {
        params: Promise.resolve({}),
      }),
  };
}

async function addUser(
  args: Args,
  role: Role,
  verticalId: string | null,
  options: { aal?: 'aal1' | 'aal2' } = {},
) {
  const id = randomUUID();
  const authUserId = randomUUID();
  const session = await args.provider.issueSession(authUserId);
  const now = args.ctx.clock.now();
  await args.ctx.db.insert(schema.appUser).values({
    id,
    authUserId,
    email: `${id}@fixture.test`,
    fullName: `Користувач ${role}`,
    activatedAt: now,
  });
  await args.ctx.db
    .insert(schema.userRole)
    .values({ userId: id, role, verticalId });
  await args.ctx.db.insert(schema.userSession).values({
    userId: id,
    sessionId: session.sessionId,
    method: 'MAGIC_LINK',
    startedAt: now,
    lastSeenAt: now,
    ...(options.aal === 'aal2' ? { mfaVerifiedAt: now } : {}),
  });
  return {
    id,
    identity: {
      authUserId,
      sessionId: session.sessionId,
      aal: options.aal ?? 'aal1',
    } as Identity,
  };
}

async function seed(
  args: Args,
  identity: Identity,
  verticalId: string,
  extra: Record<string, unknown> = {},
) {
  const response = await routes(args, identity).create({
    verticalId,
    fullName: NAME,
    email: `${randomUUID().slice(0, 8)}.shevchuk@example.com`,
    phone: PHONE,
    currentTitle: 'Медіабаєр',
    currentCompany: 'AdWave',
    ...extra,
  });
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string };
}

async function lookup(args: Args, identity: Identity, body: unknown) {
  const response = await routes(args, identity).lookup(body);
  expect(response.status).toBe(200);
  return (await response.json()) as {
    items: Found[];
    exact: { match: 'VISIBLE' | 'HIDDEN'; candidateId?: string } | null;
  };
}

describe('POST /api/v1/candidates/possible-duplicates [STORY-CAND-02-2, CAND-02, D143, D32]', () => {
  it('lists a readable candidate with the same name and the same last 7 digits of the phone, without any contact field', async () => {
    await fixture.run(async (args) => {
      const stored = await seed(args, args.identity, args.user.verticalId);
      const result = await lookup(args, args.identity, {
        fullName: NAME,
        phone: SAME_SUFFIX_PHONE,
      });
      expect(result.items).toEqual([
        {
          id: stored.id,
          fullName: NAME,
          currentTitle: 'Медіабаєр',
          currentCompany: 'AdWave',
          matchedOn: ['PHONE'],
        },
      ]);
      expect(JSON.stringify(result)).not.toMatch(
        /example\.com|\+380|671234567/,
      );
    });
  });

  it('matches on the email local part and on a similar LinkedIn slug, and reports every signal that fired', async () => {
    await fixture.run(async (args) => {
      const stored = await seed(args, args.identity, args.user.verticalId, {
        email: 'olena.shevchuk@example.com',
        linkedinUrl: 'https://www.linkedin.com/in/olena-shevchuk',
      });
      const byEmail = await lookup(args, args.identity, {
        fullName: NAME,
        email: 'Olena.Shevchuk@other.org',
      });
      expect(byEmail.items.map((item) => item.matchedOn)).toEqual([['EMAIL']]);
      const bySlug = await lookup(args, args.identity, {
        fullName: NAME,
        linkedinUrl: 'https://www.linkedin.com/in/olena-shevchuk-ua',
      });
      expect(bySlug.items.map((item) => item.matchedOn)).toEqual([
        ['LINKEDIN'],
      ]);
      const all = await lookup(args, args.identity, {
        fullName: NAME,
        phone: SAME_SUFFIX_PHONE,
        email: 'olena.shevchuk@other.org',
        linkedinUrl: 'https://www.linkedin.com/in/olena-shevchuk-ua',
      });
      expect(all.items).toHaveLength(1);
      expect(all.items[0]).toMatchObject({
        id: stored.id,
        matchedOn: ['PHONE', 'EMAIL', 'LINKEDIN'],
      });
    });
  });

  it('needs both signals: a similar name without a partial key, and a partial key with a dissimilar name, answer nothing', async () => {
    await fixture.run(async (args) => {
      await seed(args, args.identity, args.user.verticalId);
      for (const body of [
        { fullName: NAME },
        { fullName: NAME, phone: '+380501112233' },
        { fullName: NAME, email: 'other@example.com' },
        { fullName: NAME, linkedinUrl: 'https://www.linkedin.com/in/zzz-qqq' },
        { fullName: 'Олена Коваль', phone: SAME_SUFFIX_PHONE },
        { fullName: 'Іван Мазур', phone: SAME_SUFFIX_PHONE },
      ])
        expect(
          (await lookup(args, args.identity, body)).items,
          JSON.stringify(body),
        ).toEqual([]);
    });
  });

  it('applies the 0.6 name threshold inclusively: «олена шева» is exactly 0.6 and matches, «олена шевченко» is 0.556 and does not', async () => {
    await fixture.run(async (args) => {
      const edge = await seed(args, args.identity, args.user.verticalId, {
        fullName: 'Олена Шева',
      });
      await seed(args, args.identity, args.user.verticalId, {
        fullName: 'Олена Шевченко',
        phone: '+380631234567',
      });
      const phone = { fullName: NAME, phone: SAME_SUFFIX_PHONE };
      const result = await lookup(args, args.identity, phone);
      expect(result.items.map((item) => item.id)).toEqual([edge.id]);
      const scores = await args.ctx.db.execute<{ name: string; score: number }>(
        sql`select full_name as name, similarity(search_name, 'олена шевчук') as score from app.candidate where full_name in ('Олена Шева', 'Олена Шевченко') order by 1`,
      );
      expect(scores.map((row) => [row.name, row.score >= 0.6])).toEqual([
        ['Олена Шева', true],
        ['Олена Шевченко', false],
      ]);
    });
  });

  it('leaves out a candidate with the same exact phone, email or LinkedIn key because create blocks it', async () => {
    await fixture.run(async (args) => {
      await seed(args, args.identity, args.user.verticalId, {
        email: 'olena@example.com',
        linkedinUrl: 'https://www.linkedin.com/in/olena-shevchuk',
      });
      for (const body of [
        { fullName: NAME, phone: PHONE },
        { fullName: NAME, email: 'Olena@Example.com' },
        {
          fullName: NAME,
          linkedinUrl: 'https://www.linkedin.com/in/Olena-Shevchuk',
        },
      ])
        expect((await lookup(args, args.identity, body)).items).toEqual([]);
    });
  });

  it('answers the exact duplicate first: a readable holder of an exact key comes back as exact with its id and no partial items', async () => {
    await fixture.run(async (args) => {
      const stored = await seed(args, args.identity, args.user.verticalId, {
        email: 'olena@example.com',
        telegram: '@olena_shevchuk',
      });
      for (const body of [
        { fullName: NAME, phone: PHONE },
        { fullName: NAME, email: 'Olena@Example.com' },
        { fullName: NAME, telegram: '@Olena_Shevchuk' },
        { fullName: NAME, phone: PHONE, email: 'other@example.com' },
      ]) {
        const result = await lookup(args, args.identity, body);
        expect(result).toEqual({
          items: [],
          exact: { match: 'VISIBLE', candidateId: stored.id },
        });
      }
    });
  });

  it('answers a hidden exact holder with the neutral HIDDEN shape and no id', async () => {
    await fixture.run(async (args) => {
      const vertical = args.user.verticalId;
      const rival = await addUser(args, 'RECRUITER', vertical);
      const rivals = await seed(args, rival.identity, vertical);
      const response = await routes(args, args.identity).lookup({
        fullName: NAME,
        phone: PHONE,
      });
      expect(response.status).toBe(200);
      const text = await response.text();
      expect(JSON.parse(text)).toEqual({
        items: [],
        exact: { match: 'HIDDEN' },
      });
      expect(text).not.toContain(rivals.id);
    });
  });

  it('reports no exact match for partial keys, for a lookup that excludes a candidate and for a name alone', async () => {
    await fixture.run(async (args) => {
      const stored = await seed(args, args.identity, args.user.verticalId);
      expect(
        (
          await lookup(args, args.identity, {
            fullName: NAME,
            phone: SAME_SUFFIX_PHONE,
          })
        ).exact,
      ).toBeNull();
      expect(
        (await lookup(args, args.identity, { fullName: NAME })).exact,
      ).toBeNull();
      expect(
        (
          await lookup(args, args.identity, {
            fullName: NAME,
            phone: PHONE,
            candidateId: stored.id,
          })
        ).exact,
      ).toBeNull();
    });
  });

  it('writes a denied audit row for an exact match and none for a partial one', async () => {
    await fixture.run(async (args) => {
      await seed(args, args.identity, args.user.verticalId);
      const count = async () =>
        (
          await args.ctx.db
            .select()
            .from(schema.auditLog)
            .where(
              and(
                eq(schema.auditLog.action, 'candidate.duplicate_blocked'),
                eq(schema.auditLog.actorId, args.user.id),
              ),
            )
        ).length;
      const before = await count();
      await lookup(args, args.identity, {
        fullName: NAME,
        phone: SAME_SUFFIX_PHONE,
      });
      expect(await count()).toBe(before);
      await lookup(args, args.identity, { fullName: NAME, phone: PHONE });
      expect(await count()).toBe(before + 1);
    });
  });

  it('counts a hidden exact probe against the daily cap, gives the slot back for a visible or absent one, and answers 429 at the cap', async () => {
    await fixture.run(async (args) => {
      const vertical = args.user.verticalId;
      const rival = await addUser(args, 'RECRUITER', vertical);
      await seed(args, rival.identity, vertical);
      await seed(args, args.identity, vertical, {
        phone: '+380931112233',
        email: 'own.probe@example.com',
      });
      const probe = (body: unknown) => routes(args, args.identity).lookup(body);
      const hidden = { fullName: NAME, phone: PHONE };
      const own = { fullName: 'Інша Людина', email: 'own.probe@example.com' };
      const absent = { fullName: 'Нікого Немає', phone: '+380509998877' };

      for (let round = 0; round < 5; round += 1) {
        expect((await probe(own)).status).toBe(200);
        expect((await probe(absent)).status).toBe(200);
      }
      for (let kept = 0; kept < DUPLICATE_HIDDEN_DAILY_LIMIT; kept += 1) {
        const response = await probe(hidden);
        expect(response.status).toBe(200);
        expect((await response.json()).exact).toEqual({ match: 'HIDDEN' });
      }
      const capped = await probe(hidden);
      expect(capped.status).toBe(429);
      expect(capped.headers.get('retry-after')).toBeTruthy();
      expect((await probe(absent)).status).toBe(429);
      const audits = await args.ctx.db
        .select()
        .from(schema.auditLog)
        .where(
          and(
            eq(schema.auditLog.action, 'candidate.duplicate_capped'),
            eq(schema.auditLog.actorId, args.user.id),
          ),
        );
      expect(audits).toHaveLength(1);
    });
  });

  it('never lists the candidate being edited, a soft-deleted or a merged-away one', async () => {
    await privileged.run(async (args) => {
      const vertical = args.user.verticalId;
      const edited = await seed(args, args.identity, vertical);
      const deleted = await seed(args, args.identity, vertical, {
        phone: '+380681234567',
      });
      const merged = await seed(args, args.identity, vertical, {
        phone: '+380731234567',
      });
      await args.ctx.db.execute(
        sql`update app.candidate set deleted_at = now(), deleted_by = sourcer_id, delete_reason = 'тест' where id = ${deleted.id}`,
      );
      await args.ctx.db.execute(
        sql`update app.candidate set merged_into_id = ${edited.id}, deleted_at = now(), deleted_by = sourcer_id, delete_reason = 'злито' where id = ${merged.id}`,
      );
      const draft = await lookup(args, args.identity, {
        fullName: NAME,
        phone: SAME_SUFFIX_PHONE,
      });
      expect(draft.items.map((item) => item.id)).toEqual([edited.id]);
      const editing = await lookup(args, args.identity, {
        fullName: NAME,
        phone: SAME_SUFFIX_PHONE,
        candidateId: edited.id,
      });
      expect(editing.items).toEqual([]);
    });
  });

  it('omits what the caller may not read, so «no match» and «hidden match» are the same answer: another Recruiter of the vertical and another vertical', async () => {
    await fixture.run(async (args) => {
      const vertical = args.user.verticalId;
      const rival = await addUser(args, 'RECRUITER', vertical);
      const otherVertical = randomUUID();
      await args.ctx.db
        .insert(schema.vertical)
        .values({ id: otherVertical, name: `Інша ${otherVertical}` });
      const foreign = await addUser(args, 'RECRUITER', otherVertical);
      const rivals = await seed(args, rival.identity, vertical);
      const abroad = await seed(args, foreign.identity, otherVertical, {
        phone: '+380631234567',
      });
      const body = { fullName: NAME, phone: SAME_SUFFIX_PHONE };
      const none = await routes(args, args.identity).lookup({
        fullName: 'Зовсім Інший',
        phone: '+380509999999',
      });
      const hidden = await routes(args, args.identity).lookup(body);
      expect(hidden.status).toBe(none.status);
      const hiddenText = await hidden.text();
      expect(hiddenText).toBe(await none.text());
      expect(hiddenText).toBe('{"items":[],"exact":null}');
      expect(hiddenText).not.toContain(rivals.id);
      expect(hiddenText).not.toContain(abroad.id);
      expect(hidden.headers.get('content-length')).toBe(
        none.headers.get('content-length'),
      );

      const head = await addUser(args, 'HEAD_RECRUITER', vertical);
      const seen = await lookup(args, head.identity, body);
      expect(seen.items.map((item) => item.id)).toEqual([rivals.id]);
      const admin = await addUser(args, 'ADMIN', null, { aal: 'aal2' });
      const all = await lookup(args, admin.identity, body);
      expect(new Set(all.items.map((item) => item.id))).toEqual(
        new Set([rivals.id, abroad.id]),
      );
    });
  });

  it('refuses roles without a create grant with 403, Finance with 404 and an Admin at aal1 with 401', async () => {
    await fixture.run(async (args) => {
      const vertical = args.user.verticalId;
      await seed(args, args.identity, vertical);
      const body = { fullName: NAME, phone: SAME_SUFFIX_PHONE };
      for (const role of ['HEAD_HR', 'HR', 'TEAM_LEAD'] as const) {
        const who = await addUser(args, role, vertical);
        expect(
          (await routes(args, who.identity).lookup(body)).status,
          role,
        ).toBe(403);
      }
      const finance = await addUser(args, 'FINANCE', null, { aal: 'aal2' });
      expect((await routes(args, finance.identity).lookup(body)).status).toBe(
        404,
      );
      const unverified = await addUser(args, 'ADMIN', null);
      expect(
        (await routes(args, unverified.identity).lookup(body)).status,
      ).toBe(401);
    });
  });

  it('validates the body: a missing or one-letter name, bad contacts, unknown keys and a bad id are 400', async () => {
    await fixture.run(async (args) => {
      const mine = routes(args, args.identity);
      for (const body of [
        {},
        { fullName: 'О' },
        { fullName: NAME, phone: '123' },
        { fullName: NAME, email: 'не пошта' },
        { fullName: NAME, verticalId: randomUUID() },
        { fullName: NAME, candidateId: 'не-ідентифікатор' },
      ])
        expect((await mine.lookup(body)).status, JSON.stringify(body)).toBe(
          400,
        );
    });
  });

  it('returns at most 5 matches, the closest name first', async () => {
    await fixture.run(async (args) => {
      const vertical = args.user.verticalId;
      const codes = ['50', '63', '66', '68', '73', '93', '95'];
      const ids: string[] = [];
      for (const [index, code] of codes.entries()) {
        const stored = await seed(args, args.identity, vertical, {
          phone: `+380${code}1234567`,
          fullName:
            index === 3 ? NAME : `${NAME} ${String.fromCharCode(1072 + index)}`,
        });
        ids.push(stored.id);
      }
      const result = await lookup(args, args.identity, {
        fullName: NAME,
        phone: '+380971234567',
      });
      expect(result.items).toHaveLength(5);
      expect(result.items[0]!.id).toBe(ids[3]);
    });
  });

  it('answers 429 RATE_LIMITED from the 61st lookup of a user in a minute', async () => {
    await fixture.run(async (args) => {
      const mine = routes(args, args.identity);
      const body = { fullName: NAME, phone: SAME_SUFFIX_PHONE };
      for (let index = 0; index < 60; index += 1)
        expect((await mine.lookup(body)).status).toBe(200);
      const capped = await mine.lookup(body);
      expect(capped.status).toBe(429);
      expect(await capped.json()).toMatchObject({ code: 'RATE_LIMITED' });
      const other = await addUser(args, 'RECRUITER', args.user.verticalId);
      expect((await routes(args, other.identity).lookup(body)).status).toBe(
        200,
      );
    });
  });

  it('leaves the trigram threshold of the surrounding transaction as it found it', async () => {
    await fixture.run(async (args) => {
      await args.ctx.db.execute(
        sql`select set_config('pg_trgm.similarity_threshold', '0.45', true)`,
      );
      await lookup(args, args.identity, {
        fullName: NAME,
        phone: SAME_SUFFIX_PHONE,
      });
      const [row] = await args.ctx.db.execute<{ value: string }>(
        sql`select current_setting('pg_trgm.similarity_threshold') as value`,
      );
      expect(Number(row?.value)).toBe(0.45);
    });
  });

  it('plans the name filter on the trigram index candidate_search_name_idx once the table is no longer tiny', async () => {
    await privileged.run(async (args) => {
      await args.ctx.db.execute(sql`
        insert into app.candidate (vertical_id, sourcer_id, owner_id, sourcer_since, last_activity_at, full_name, search_name, phone, phone_e164, email, email_normalized)
        select ${args.user.verticalId}::uuid, ${args.user.id}::uuid, ${args.user.id}::uuid, now(), now(), n, n,
          '+380' || lpad(i::text, 9, '0'), '+380' || lpad(i::text, 9, '0'), md5(i::text) || '@fixture.test', md5(i::text) || '@fixture.test'
        from (select i, 'user ' || md5(i::text) as n from generate_series(1, 30000) i) names
      `);
      await args.ctx.db.execute(sql`analyze app.candidate`);
      const query = possibleDuplicateQuery(
        args.ctx.db,
        {
          foldedName: 'олена шевчук',
          keys: {
            phoneE164: PHONE,
            emailNormalized: 'olena@example.com',
            linkedinNormalized: 'linkedin.com/in/olena-shevchuk',
          },
          excludeId: null,
          readable: sql`${schema.candidate.deletedAt} is null`,
          contacts: sql`true`,
        },
        'public',
      );
      await args.ctx.db.execute(
        sql`select set_config('pg_trgm.similarity_threshold', '0.6', true)`,
      );
      const plan = (
        await args.ctx.db.execute<{ 'QUERY PLAN': string }>(
          sql`explain ${query}`,
        )
      )
        .map((row) => row['QUERY PLAN'])
        .join(' | ');
      expect(plan).toContain('Bitmap Index Scan on candidate_search_name_idx');
      expect(plan).not.toContain('Seq Scan');
    });
  });

  it('lets the runtime role use the schema pg_trgm lives in, so the lookup works where the extension is not in public', async () => {
    await fixture.run(async (args) => {
      const [row] = await args.ctx.db.execute<{
        usable: boolean;
        creates: boolean;
      }>(sql`
        select has_schema_privilege('app_rw', n.oid, 'USAGE') as usable,
          has_schema_privilege('app_rw', n.oid, 'CREATE') as creates
        from pg_catalog.pg_extension e join pg_catalog.pg_namespace n on n.oid = e.extnamespace
        where e.extname = 'pg_trgm'
      `);
      expect(row?.usable).toBe(true);
      expect(row?.creates).toBe(false);
    });
  });
});
