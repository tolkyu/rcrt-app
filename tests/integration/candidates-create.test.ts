import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { candidateCardSchema } from '../../lib/schemas/candidate-card';
import { createCandidateSchema } from '../../lib/schemas/candidate-create';
import * as schema from '../../server/db/schema';
import { createRouteFactory } from '../../server/http/define-route';
import { createApiRegistry } from '../../server/http/openapi';
import { describeError } from '../../server/observability/logger';
import { createCandidate } from '../../server/services/candidate-create';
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
interface Created {
  id: string;
  publicNo: string;
  fullName: string;
  owner: { id: string };
  status?: string;
  contacts?: {
    email: string | null;
    phone: string | null;
    telegram: string | null;
  };
  linkedinUrl: string | null;
  tags: string[];
}

function failingRefund(db: Args['ctx']['db']): Args['ctx']['db'] {
  return new Proxy(db, {
    get(target, prop) {
      const value: unknown = Reflect.get(target, prop, target);
      if (prop === 'update')
        return (table: unknown) => {
          if (table === schema.rateLimitBucket)
            throw new Error('refund failed');
          return target.update(table as typeof schema.rateLimitBucket);
        };
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

function route(
  args: Args,
  identity: Identity,
  db: Args['ctx']['db'] = args.ctx.db,
) {
  const logs: string[] = [];
  const defineRoute = createRouteFactory({
    db: () => db,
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
  return {
    logs,
    create: (body: unknown, key: string | null = randomUUID()) =>
      post(
        new Request(`${TEST_APP_URL}/api/v1/candidates`, {
          method: 'POST',
          headers: {
            origin: TEST_APP_URL,
            'content-type': 'application/json',
            'x-csrf-protection': '1',
            ...(key === null ? {} : { 'idempotency-key': key }),
          },
          body: JSON.stringify(body),
        }),
        { params: Promise.resolve({}) },
      ),
  };
}

async function addUser(
  args: Args,
  role:
    | 'ADMIN'
    | 'HEAD_RECRUITER'
    | 'RECRUITER'
    | 'HEAD_HR'
    | 'HR'
    | 'TEAM_LEAD'
    | 'FINANCE',
  verticalId: string | null,
  options: { active?: boolean; aal?: 'aal1' | 'aal2' } = {},
) {
  const id = randomUUID();
  const authUserId = randomUUID();
  const session = await args.provider.issueSession(authUserId);
  const now = args.ctx.clock.now();
  const active = options.active ?? true;
  await args.ctx.db.insert(schema.appUser).values({
    id,
    authUserId,
    email: `${id}@fixture.test`,
    fullName: `Користувач ${role}`,
    activatedAt: now,
    isActive: active,
    deactivatedAt: active ? null : now,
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

async function otherVertical(args: Args) {
  const id = randomUUID();
  await args.ctx.db
    .insert(schema.vertical)
    .values({ id, name: `Інша вертикаль ${id}` });
  return id;
}

const story = (verticalId: string, extra: Record<string, unknown> = {}) => ({
  verticalId,
  fullName: 'Олена Шевчук',
  email: 'Olena.Shevchuk@Example.com ',
  phone: '067 123 45 67',
  telegram: 't.me/Olena_Sh',
  linkedinUrl: 'https://www.linkedin.com/in/olena-shevchuk/',
  sourceChannel: 'LINKEDIN',
  tags: ['Facebook', 'Арбітраж'],
  ...extra,
});

const DUPLICATE_KEYS = [
  { email: ' OLENA.SHEVCHUK@example.com' },
  { phone: '+38 (067) 123-45-67' },
  { telegram: '@olena_sh' },
  { linkedinUrl: 'https://ua.linkedin.com/in/Olena-Shevchuk?x=1' },
];

const rowOf = async (args: Args, id: string) =>
  (
    await args.ctx.db
      .select()
      .from(schema.candidate)
      .where(eq(schema.candidate.id, id))
  )[0];

describe('POST /api/v1/candidates over HTTP [STORY-CAND-01-1, CAND-01, D140, D51]', () => {
  it('creates the story candidate: sourcer = owner = creator, normalised keys, pool status, event and audit without PII in the event', async () => {
    await fixture.run(async (args) => {
      const mine = route(args, args.identity);
      const response = await mine.create(story(args.user.verticalId));
      expect(response.status).toBe(201);
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      const card = (await response.json()) as Created;
      expect(card).toMatchObject({
        fullName: 'Олена Шевчук',
        owner: { id: args.user.id },
        status: 'POOL',
        contacts: {
          email: 'Olena.Shevchuk@Example.com',
          phone: '+380671234567',
          telegram: '@Olena_Sh',
        },
        linkedinUrl: 'https://www.linkedin.com/in/olena-shevchuk',
        tags: ['Facebook', 'Арбітраж'],
      });

      const row = await rowOf(args, card.id);
      expect(row).toMatchObject({
        verticalId: args.user.verticalId,
        sourcerId: args.user.id,
        ownerId: args.user.id,
        createdBy: args.user.id,
        emailNormalized: 'olena.shevchuk@example.com',
        phoneE164: '+380671234567',
        telegramNormalized: 'olena_sh',
        linkedinNormalized: 'linkedin.com/in/olena-shevchuk',
        sourceChannel: 'LINKEDIN',
        version: 1,
        formerEmployee: false,
      });
      expect(row!.sourcerSince).toEqual(args.ctx.clock.now());
      expect(row!.lastActivityAt).toEqual(args.ctx.clock.now());
      expect(row!.searchName).toBe('олена шевчук');
      expect(row!.searchContacts).toContain('380671234567');

      const events = await args.ctx.db
        .select()
        .from(schema.entityEvent)
        .where(eq(schema.entityEvent.candidateId, card.id));
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        type: 'candidate.created',
        actorId: args.user.id,
        verticalId: args.user.verticalId,
        subjectType: 'candidate',
        subjectId: card.id,
        payload: {
          v: 1,
          verticalId: args.user.verticalId,
          sourceChannel: 'LINKEDIN',
          sourcerId: args.user.id,
        },
      });
      const eventText = JSON.stringify(events[0]!.payload);
      for (const secret of ['Олена', 'olena', 'Olena', '380671234567'])
        expect(eventText).not.toContain(secret);

      const audits = await args.ctx.db
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.candidateId, card.id));
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        action: 'candidate.created',
        entityType: 'candidate',
        entityId: card.id,
        actorId: args.user.id,
        after: { fullName: 'Олена Шевчук', phone: '+380671234567' },
      });
    });
  });

  it('replays by Idempotency-Key into one candidate, refuses a reused key with another body and a missing key', async () => {
    await fixture.run(async (args) => {
      const mine = route(args, args.identity);
      const body = story(args.user.verticalId);
      const key = randomUUID();
      const first = (await (await mine.create(body, key)).json()) as Created;
      const replay = await mine.create(body, key);
      expect(replay.status).toBe(201);
      expect(((await replay.json()) as Created).id).toBe(first.id);
      const rows = await args.ctx.db
        .select({ id: schema.candidate.id })
        .from(schema.candidate)
        .where(eq(schema.candidate.verticalId, args.user.verticalId));
      expect(rows).toHaveLength(1);

      const reused = await mine.create(
        { ...body, fullName: 'Інша Особа' },
        key,
      );
      expect(reused.status).toBe(409);
      expect(await reused.json()).toMatchObject({
        code: 'IDEMPOTENCY_KEY_REUSED',
      });

      for (const bad of [null, 'short']) {
        const refused = await mine.create(body, bad);
        expect(refused.status).toBe(400);
        expect(await refused.json()).toMatchObject({
          errors: [{ path: 'header.Idempotency-Key', code: 'invalid_key' }],
        });
      }
    });
  });

  it('answers an exact duplicate of the own candidate on any key with VISIBLE and creates nothing [D49, CAND-02]', async () => {
    await fixture.run(async (args) => {
      const mine = route(args, args.identity);
      const first = (await (
        await mine.create(story(args.user.verticalId))
      ).json()) as Created;
      for (const dup of DUPLICATE_KEYS) {
        const refused = await mine.create({
          verticalId: args.user.verticalId,
          fullName: 'Інша Особа',
          ...dup,
        });
        expect(refused.status, JSON.stringify(dup)).toBe(409);
        expect(await refused.json()).toMatchObject({
          code: 'DUPLICATE_CANDIDATE',
          details: { match: 'VISIBLE', candidateId: first.id },
        });
      }
      const rows = await args.ctx.db
        .select({ id: schema.candidate.id })
        .from(schema.candidate)
        .where(eq(schema.candidate.verticalId, args.user.verticalId));
      expect(rows).toHaveLength(1);
      const events = await args.ctx.db
        .select({ id: schema.entityEvent.id })
        .from(schema.entityEvent)
        .where(eq(schema.entityEvent.verticalId, args.user.verticalId));
      expect(events).toHaveLength(1);
    });
  });

  it('answers HIDDEN to a caller who cannot read the match and VISIBLE to one who can, the same on every key and in every vertical [CAND-02, D32, DG-11, SEC-TC-21]', async () => {
    await fixture.run(async (args) => {
      const vertical = args.user.verticalId;
      const first = (await (
        await route(args, args.identity).create(story(vertical))
      ).json()) as Created;
      const rival = await addUser(args, 'RECRUITER', vertical);
      const head = await addUser(args, 'HEAD_RECRUITER', vertical);
      const admin = await addUser(args, 'ADMIN', null, { aal: 'aal2' });
      const crypto = await otherVertical(args);
      const outsider = await addUser(args, 'RECRUITER', crypto);
      const outsiderHead = await addUser(args, 'HEAD_RECRUITER', crypto);
      const attempt = async (
        who: { identity: Identity },
        verticalId: string,
        dup: Record<string, unknown>,
      ) => {
        const response = await route(args, who.identity).create({
          verticalId,
          fullName: 'Інша Особа',
          ...dup,
        });
        expect(response.status, JSON.stringify(dup)).toBe(409);
        const { requestId, ...problem } = (await response.json()) as Record<
          string,
          unknown
        >;
        expect(requestId).toEqual(expect.any(String));
        return problem;
      };
      const hidden = {
        type: 'urn:hris:problem:duplicate-candidate',
        status: 409,
        code: 'DUPLICATE_CANDIDATE',
        details: { match: 'HIDDEN' },
      };
      for (const dup of DUPLICATE_KEYS) {
        expect(await attempt(rival, vertical, dup)).toEqual(hidden);
        expect(await attempt(outsider, crypto, dup)).toEqual(hidden);
        expect(await attempt(outsiderHead, crypto, dup)).toEqual(hidden);
        expect(await attempt(head, vertical, dup)).toEqual({
          ...hidden,
          details: { match: 'VISIBLE', candidateId: first.id },
        });
      }
      expect(
        await attempt(admin, vertical, {
          sourcerId: rival.id,
          email: 'olena.shevchuk@example.com',
        }),
      ).toEqual({
        ...hidden,
        details: { match: 'VISIBLE', candidateId: first.id },
      });

      const audits = await args.ctx.db
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.action, 'candidate.duplicate_blocked'));
      const kinds = (actorId: string) =>
        audits
          .filter((row) => row.actorId === actorId)
          .map((row) => (row.details as { match: string }).match);
      expect(audits).toHaveLength(17);
      expect(kinds(rival.id)).toEqual(Array(4).fill('HIDDEN'));
      expect(kinds(outsider.id)).toEqual(Array(4).fill('HIDDEN'));
      expect(kinds(outsiderHead.id)).toEqual(Array(4).fill('HIDDEN'));
      expect(kinds(head.id)).toEqual(Array(4).fill('VISIBLE'));
      expect(kinds(admin.id)).toEqual(['VISIBLE']);
      for (const row of audits) {
        expect(row).toMatchObject({
          result: 'DENIED',
          entityType: null,
          entityId: null,
          candidateId: null,
          before: null,
          after: null,
        });
        expect(Object.keys(row.details as object)).toEqual(['match']);
      }
      const candidates = await args.ctx.db
        .select({ id: schema.candidate.id })
        .from(schema.candidate)
        .where(inArray(schema.candidate.verticalId, [vertical, crypto]));
      expect(candidates).toHaveLength(1);
      const events = await args.ctx.db
        .select({ id: schema.entityEvent.id })
        .from(schema.entityEvent)
        .where(inArray(schema.entityEvent.verticalId, [vertical, crypto]));
      expect(events).toHaveLength(1);
    });
  });

  it('refuses the 21st hidden check with 429 before any lookup, audits the cap and starts over on the next Kyiv day [CAND-02, D140, SEC-TC-21]', async () => {
    await fixture.run(async (args) => {
      const vertical = args.user.verticalId;
      await route(args, args.identity).create(story(vertical));
      const rival = await addUser(args, 'RECRUITER', vertical);
      const mine = route(args, rival.identity);
      const probe = (extra: Record<string, unknown>) =>
        mine.create({ verticalId: vertical, fullName: 'Інша Особа', ...extra });
      for (let i = 0; i < 20; i++)
        expect(
          (await probe({ phone: '067 123 45 67' })).status,
          String(i),
        ).toBe(409);

      const capped = await probe({ email: 'nobody@example.com' });
      expect(capped.status).toBe(429);
      expect(capped.headers.get('retry-after')).toBe('50400');
      expect(await capped.json()).toMatchObject({ code: 'RATE_LIMITED' });
      expect((await probe({ phone: '067 123 45 67' })).status).toBe(429);
      expect((await probe({})).status).toBe(201);

      const audits = await args.ctx.db
        .select()
        .from(schema.auditLog)
        .where(
          and(
            eq(schema.auditLog.actorId, rival.id),
            inArray(schema.auditLog.action, [
              'candidate.duplicate_blocked',
              'candidate.duplicate_capped',
            ]),
          ),
        );
      expect(
        audits.filter((row) => row.action === 'candidate.duplicate_blocked'),
      ).toHaveLength(20);
      const capRows = audits.filter(
        (row) => row.action === 'candidate.duplicate_capped',
      );
      expect(capRows).toHaveLength(1);
      for (const row of capRows)
        expect(row).toMatchObject({
          result: 'DENIED',
          candidateId: null,
          details: { limit: 20 },
        });

      const nextDay = new Date('2026-11-16T22:30:00Z');
      args.at(nextDay);
      await args.ctx.db.update(schema.userSession).set({ lastSeenAt: nextDay });
      expect((await probe({ phone: '067 123 45 67' })).status).toBe(409);
    });
  });

  it('spends a slot of the hidden-match cap only on a HIDDEN answer, not on a VISIBLE one or a create without a match [CAND-02, D140]', async () => {
    await fixture.run(async (args) => {
      const vertical = args.user.verticalId;
      const crypto = await otherVertical(args);
      const outsider = await addUser(args, 'RECRUITER', crypto);
      await route(args, outsider.identity).create({
        verticalId: crypto,
        fullName: 'Прихована Особа',
        email: 'hidden.person@example.com',
      });
      const first = (await (
        await route(args, args.identity).create(story(vertical))
      ).json()) as Created;
      const head = await addUser(args, 'HEAD_RECRUITER', vertical);
      const mine = route(args, head.identity);
      for (let i = 0; i < 12; i++) {
        const visible = await mine.create({
          verticalId: vertical,
          fullName: 'Інша Особа',
          email: 'olena.shevchuk@example.com',
        });
        expect(await visible.json()).toMatchObject({
          details: { match: 'VISIBLE', candidateId: first.id },
        });
        expect(
          (
            await mine.create({
              verticalId: vertical,
              fullName: `Нова Особа ${i}`,
              email: `nova.${i}@example.com`,
            })
          ).status,
        ).toBe(201);
      }
      const later = new Date('2026-11-16T08:05:00Z');
      args.at(later);
      for (let i = 0; i < 20; i++) {
        const hidden = await mine.create({
          verticalId: vertical,
          fullName: 'Інша Особа',
          email: 'hidden.person@example.com',
        });
        expect(hidden.status, String(i)).toBe(409);
        expect(await hidden.json()).toMatchObject({
          details: { match: 'HIDDEN' },
        });
      }
      const capped = await mine.create({
        verticalId: vertical,
        fullName: 'Інша Особа',
        email: 'hidden.person@example.com',
      });
      expect(capped.status).toBe(429);
    });
  });

  it('replays a completed create at the cap without a slot and without a cap audit [CAND-02-1, D140]', async () => {
    await fixture.run(async (args) => {
      const vertical = args.user.verticalId;
      await route(args, args.identity).create(story(vertical));
      const rival = await addUser(args, 'RECRUITER', vertical);
      const mine = route(args, rival.identity);
      const body = {
        verticalId: vertical,
        fullName: 'Нова Особа',
        email: 'nova.person@example.com',
      };
      const key = randomUUID();
      const first = await mine.create(body, key);
      expect(first.status).toBe(201);
      const created = (await first.json()) as Created;
      for (let i = 0; i < 20; i++)
        expect(
          (
            await mine.create({
              verticalId: vertical,
              fullName: 'Інша Особа',
              phone: '067 123 45 67',
            })
          ).status,
          String(i),
        ).toBe(409);

      const replay = await mine.create(body, key);
      expect(replay.status).toBe(201);
      expect(((await replay.json()) as Created).id).toBe(created.id);
      const reused = await mine.create(
        { ...body, fullName: 'Інша Особа' },
        key,
      );
      expect(reused.status).toBe(409);
      expect(await reused.json()).toMatchObject({
        code: 'IDEMPOTENCY_KEY_REUSED',
      });

      const capRows = () =>
        args.ctx.db
          .select({ id: schema.auditLog.id })
          .from(schema.auditLog)
          .where(
            and(
              eq(schema.auditLog.actorId, rival.id),
              eq(schema.auditLog.action, 'candidate.duplicate_capped'),
            ),
          );
      expect(await capRows()).toHaveLength(0);
      const capped = await mine.create({
        ...body,
        email: 'someone.else@example.com',
      });
      expect(capped.status).toBe(429);
      expect(await capRows()).toHaveLength(1);
      const stored = await args.ctx.db
        .select({ id: schema.candidate.id })
        .from(schema.candidate)
        .where(eq(schema.candidate.createdBy, rival.id));
      expect(stored).toHaveLength(1);
    });
  });

  it('keeps the committed create and the duplicate answer with its audit when the slot refund fails [CAND-02-1]', async () => {
    await fixture.run(async (args) => {
      const vertical = args.user.verticalId;
      const mine = route(args, args.identity, failingRefund(args.ctx.db));
      const created = await mine.create(story(vertical));
      expect(created.status).toBe(201);
      const card = (await created.json()) as Created;

      const refused = await mine.create({
        verticalId: vertical,
        fullName: 'Інша Особа',
        phone: '067 123 45 67',
      });
      expect(refused.status).toBe(409);
      expect(await refused.json()).toMatchObject({
        code: 'DUPLICATE_CANDIDATE',
        details: { match: 'VISIBLE', candidateId: card.id },
      });

      const audits = await args.ctx.db
        .select({ action: schema.auditLog.action })
        .from(schema.auditLog)
        .where(
          and(
            eq(schema.auditLog.actorId, args.user.id),
            inArray(schema.auditLog.action, [
              'candidate.created',
              'candidate.duplicate_blocked',
            ]),
          ),
        );
      expect(audits.map((row) => row.action).sort()).toEqual([
        'candidate.created',
        'candidate.duplicate_blocked',
      ]);
    });
  });

  it('applies the sourcer rule: Recruiter and Head Recruiter are sourcer, an Admin must pick an eligible recruiter [D51, D140, D35]', async () => {
    await fixture.run(async (args) => {
      const vertical = args.user.verticalId;
      const head = await addUser(args, 'HEAD_RECRUITER', vertical);
      const admin = await addUser(args, 'ADMIN', null, { aal: 'aal2' });
      const asAdmin = route(args, admin.identity);

      const headCard = (await (
        await route(args, head.identity).create({
          verticalId: vertical,
          fullName: 'Кандидат Голови',
        })
      ).json()) as Created;
      expect((await rowOf(args, headCard.id))!.sourcerId).toBe(head.id);

      for (const sent of [
        { sourcerId: head.id },
        { sourcerId: args.user.id },
      ]) {
        const refused = await route(args, args.identity).create({
          verticalId: vertical,
          fullName: 'Кандидат Рекрутера',
          ...sent,
        });
        expect(refused.status).toBe(400);
        expect(await refused.json()).toMatchObject({
          errors: [{ path: 'body.sourcerId', code: 'not_allowed' }],
        });
      }

      const missing = await asAdmin.create({
        verticalId: vertical,
        fullName: 'Без рекрутера',
      });
      expect(missing.status).toBe(400);
      expect(await missing.json()).toMatchObject({
        errors: [{ path: 'body.sourcerId', code: 'required' }],
      });

      const picked = await asAdmin.create({
        verticalId: vertical,
        fullName: 'Від адміністратора',
        sourcerId: args.user.id,
      });
      expect(picked.status).toBe(201);
      const pickedRow = (await rowOf(
        args,
        ((await picked.json()) as Created).id,
      ))!;
      expect(pickedRow).toMatchObject({
        sourcerId: args.user.id,
        ownerId: args.user.id,
        createdBy: admin.id,
      });

      const pickedHead = await asAdmin.create({
        verticalId: vertical,
        fullName: 'Від адміністратора до голови',
        sourcerId: head.id,
      });
      expect(pickedHead.status).toBe(201);
      expect(
        await rowOf(args, ((await pickedHead.json()) as Created).id),
      ).toMatchObject({
        sourcerId: head.id,
        ownerId: head.id,
        createdBy: admin.id,
      });

      const dual = await addUser(args, 'ADMIN', null, { aal: 'aal2' });
      await args.ctx.db
        .insert(schema.userRole)
        .values({ userId: dual.id, role: 'RECRUITER', verticalId: vertical });
      const asDual = route(args, dual.identity);
      const self = await asDual.create({
        verticalId: vertical,
        fullName: 'Адмін сам собі',
        sourcerId: dual.id,
      });
      expect(self.status).toBe(400);
      expect(await self.json()).toMatchObject({
        errors: [{ path: 'body.sourcerId', code: 'not_eligible' }],
      });
      const other = await asDual.create({
        verticalId: vertical,
        fullName: 'Адмін іншому',
        sourcerId: head.id,
      });
      expect(other.status).toBe(201);

      const lead = await addUser(args, 'TEAM_LEAD', vertical);
      const hr = await addUser(args, 'HR', vertical);
      const gone = await addUser(args, 'RECRUITER', vertical, {
        active: false,
      });
      const foreign = await addUser(
        args,
        'RECRUITER',
        await otherVertical(args),
      );
      for (const sourcerId of [
        lead.id,
        hr.id,
        gone.id,
        foreign.id,
        admin.id,
        randomUUID(),
      ]) {
        const refused = await asAdmin.create({
          verticalId: vertical,
          fullName: 'Неприпустимий',
          sourcerId,
        });
        expect(refused.status, sourcerId).toBe(400);
        expect(await refused.json()).toMatchObject({
          errors: [{ path: 'body.sourcerId', code: 'not_eligible' }],
        });
      }
    });
  });

  it('allows Admin, Head Recruiter and Recruiter of the vertical; refuses the rest [PRD §2.3]', async () => {
    await fixture.run(async (args) => {
      const vertical = args.user.verticalId;
      const body = (name: string) => ({ verticalId: vertical, fullName: name });
      const roles = [
        ['HEAD_HR', 403],
        ['HR', 403],
        ['TEAM_LEAD', 403],
      ] as const;
      for (const [role, status] of roles) {
        const user = await addUser(args, role, vertical);
        const refused = await route(args, user.identity).create(body(role));
        expect(refused.status, role).toBe(status);
        expect(await refused.json()).toMatchObject({ code: 'FORBIDDEN' });
      }
      const finance = await addUser(args, 'FINANCE', null);
      const hidden = await route(args, finance.identity).create(
        body('Фінанси'),
      );
      expect(hidden.status).toBe(404);
      expect(await hidden.json()).toMatchObject({ code: 'NOT_FOUND' });

      const elsewhere = await otherVertical(args);
      for (const role of ['RECRUITER', 'HEAD_RECRUITER'] as const) {
        const user = await addUser(args, role, elsewhere);
        const refused = await route(args, user.identity).create(body(role));
        expect(refused.status, role).toBe(404);
        expect(await refused.json()).toMatchObject({ code: 'NOT_FOUND' });
      }
      const stranger = await route(args, args.identity).create({
        verticalId: elsewhere,
        fullName: 'Чужа вертикаль',
      });
      expect(stranger.status).toBe(404);
      const unknown = await route(args, args.identity).create({
        verticalId: randomUUID(),
        fullName: 'Невідома вертикаль',
      });
      expect(unknown.status).toBe(404);

      const admin = await addUser(args, 'ADMIN', null, { aal: 'aal2' });
      const adminUnknown = await route(args, admin.identity).create({
        ...body('Адмін'),
        verticalId: randomUUID(),
        sourcerId: args.user.id,
      });
      expect(adminUnknown.status).toBe(404);
      const adminAal1 = await addUser(args, 'ADMIN', null);
      const withheld = await route(args, adminAal1.identity).create({
        ...body('Адмін aal1'),
        sourcerId: args.user.id,
      });
      expect(withheld.status).toBe(401);
      expect(await withheld.json()).toMatchObject({ code: 'MFA_REQUIRED' });

      const rows = await args.ctx.db
        .select({ id: schema.candidate.id })
        .from(schema.candidate)
        .where(inArray(schema.candidate.verticalId, [vertical, elsewhere]));
      expect(rows).toHaveLength(0);
    });
  });

  it('refuses a client-sent owner, flag, creator or sourcer timestamp as unknown keys [D140, CAND-01]', async () => {
    await fixture.run(async (args) => {
      const mine = route(args, args.identity);
      for (const extra of [
        { ownerId: args.user.id },
        { formerEmployee: true },
        { createdBy: args.user.id },
        { sourcerSince: '2020-01-01T00:00:00Z' },
      ]) {
        const refused = await mine.create(story(args.user.verticalId, extra));
        expect(refused.status, JSON.stringify(extra)).toBe(400);
        expect(await refused.json()).toMatchObject({
          errors: [{ code: 'unrecognized_keys' }],
        });
      }
    });
  });

  it('validates fields with paths and no partial row [CAND-01]', async () => {
    await fixture.run(async (args) => {
      const mine = route(args, args.identity);
      const refused = await mine.create({
        verticalId: args.user.verticalId,
        fullName: 'О',
        phone: '123',
        linkedinUrl: 'http://linkedin.com/in/olena',
        consentGivenOn: '2026-13-01',
      });
      expect(refused.status).toBe(400);
      const paths = (
        (await refused.json()) as { errors: { path: string }[] }
      ).errors.map((e) => e.path);
      expect(paths).toEqual(
        expect.arrayContaining([
          'body.fullName',
          'body.phone',
          'body.linkedinUrl',
          'body.consentGivenOn',
        ]),
      );
      const rows = await args.ctx.db
        .select({ id: schema.candidate.id })
        .from(schema.candidate)
        .where(eq(schema.candidate.verticalId, args.user.verticalId));
      expect(rows).toHaveLength(0);
    });
  });

  it('takes a consent date up to the Kyiv today, never later [D140]', async () => {
    await fixture.run(async (args) => {
      const mine = route(args, args.identity);
      const make = (consentGivenOn: string) =>
        mine.create({
          verticalId: args.user.verticalId,
          fullName: 'Згода',
          consentGivenOn,
        });
      const future = await make('2026-11-17');
      expect(future.status).toBe(400);
      expect(await future.json()).toMatchObject({
        errors: [{ path: 'body.consentGivenOn', code: 'future_date' }],
      });
      for (const day of ['0000-01-01', '0001-01-01', '1899-12-31']) {
        const refused = await make(day);
        expect(refused.status, day).toBe(400);
        expect(await refused.json()).toMatchObject({
          errors: [{ path: 'body.consentGivenOn', code: 'custom' }],
        });
      }
      expect((await make('1900-01-01')).status).toBe(201);
      expect((await make('2026-11-16')).status).toBe(201);
      expect((await make('2025-01-31')).status).toBe(201);
      const lateEvening = new Date('2026-11-16T23:30:00Z');
      args.at(lateEvening);
      await args.ctx.db
        .update(schema.userSession)
        .set({ lastSeenAt: lateEvening })
        .where(eq(schema.userSession.sessionId, args.user.sessionId));
      expect((await make('2026-11-17')).status).toBe(201);
      expect((await make('2026-11-18')).status).toBe(400);
    });
  });

  it('does not replay a 409: the key is released and the same key can be used with a corrected body [D49]', async () => {
    await fixture.run(async (args) => {
      const mine = route(args, args.identity);
      await mine.create(story(args.user.verticalId));
      const key = randomUUID();
      const duplicate = {
        verticalId: args.user.verticalId,
        fullName: 'Інша Особа',
        phone: '067 123 45 67',
      };
      for (let attempt = 0; attempt < 2; attempt++) {
        const refused = await mine.create(duplicate, key);
        expect(refused.status).toBe(409);
        expect(await refused.json()).toMatchObject({
          code: 'DUPLICATE_CANDIDATE',
        });
      }
      const stored = await args.ctx.db
        .select({ id: schema.idempotencyKey.id })
        .from(schema.idempotencyKey)
        .where(eq(schema.idempotencyKey.key, key));
      expect(stored).toHaveLength(0);
      const fixed = await mine.create(
        { ...duplicate, phone: '067 765 43 21' },
        key,
      );
      expect(fixed.status).toBe(201);
    });
  });

  it('lets a new candidate reuse the keys of a soft-deleted one [D49, IDX-18..21]', async () => {
    await privileged.run(async (args) => {
      const mine = route(args, args.identity);
      const first = (await (
        await mine.create(story(args.user.verticalId))
      ).json()) as Created;
      const blocked = await mine.create(story(args.user.verticalId));
      expect(blocked.status).toBe(409);
      await args.ctx.db
        .update(schema.candidate)
        .set({
          deletedAt: args.ctx.clock.now(),
          deletedBy: args.user.id,
          deleteReason: 'Тест',
        })
        .where(eq(schema.candidate.id, first.id));
      const again = await mine.create(story(args.user.verticalId));
      expect(again.status).toBe(201);
      expect(((await again.json()) as Created).id).not.toBe(first.id);
    });
  });

  it('throttles to 30 creates per user per minute [429]', async () => {
    await fixture.run(async (args) => {
      const mine = route(args, args.identity);
      for (let i = 0; i < 30; i++) {
        const ok = await mine.create({
          verticalId: args.user.verticalId,
          fullName: `Кандидат ${i}`,
        });
        expect(ok.status, String(i)).toBe(201);
      }
      const limited = await mine.create({
        verticalId: args.user.verticalId,
        fullName: 'Кандидат 31',
      });
      expect(limited.status).toBe(429);
      expect(limited.headers.get('retry-after')).not.toBeNull();
    });
  });

  it('keeps names, contacts and links out of the request logs [SEC-CORE-07]', async () => {
    await fixture.run(async (args) => {
      const mine = route(args, args.identity);
      await mine.create(story(args.user.verticalId));
      await mine.create(story(args.user.verticalId));
      await mine.create({ ...story(args.user.verticalId), phone: '12' });
      expect(mine.logs).toHaveLength(3);
      const text = mine.logs.join('\n');
      for (const secret of [
        'Олена',
        'Shevchuk',
        'shevchuk',
        '380671234567',
        'Olena_Sh',
        'example.com',
      ])
        expect(text).not.toContain(secret);
      expect(
        mine.logs.map(
          (line) => (JSON.parse(line) as { status: number }).status,
        ),
      ).toEqual([201, 409, 400]);
    });
  });
});
