import { randomUUID } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  candidateCardSchema,
  candidateIdParamsSchema,
} from '../../lib/schemas/candidate-card';
import { createCandidateSchema } from '../../lib/schemas/candidate-create';
import { updateCandidateSchema } from '../../lib/schemas/candidate-edit';
import * as schema from '../../server/db/schema';
import { createRouteFactory } from '../../server/http/define-route';
import { createApiRegistry } from '../../server/http/openapi';
import { CandidateKeyTakenError } from '../../server/repositories/candidate';
import {
  updateCandidateRow,
  type CandidateEditChanges,
} from '../../server/repositories/candidate-edit';
import { createCandidate } from '../../server/services/candidate-create';
import { updateCandidate } from '../../server/services/candidate-edit';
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
interface Card {
  id: string;
  version: number;
  location: string | null;
  tags: string[];
  lastActivityAt: string;
  contacts?: {
    email: string | null;
    phone: string | null;
    telegram: string | null;
  };
}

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
  const patch = defineRoute(
    {
      method: 'PATCH',
      path: '/candidates/{candidateId}',
      operationId: 'updateCandidate',
      permission: 'candidate.read',
      requireGrant: 'candidate.update',
      summary: 'Edit',
      tags: ['Candidates'],
      params: candidateIdParamsSchema,
      body: updateCandidateSchema,
      response: candidateCardSchema,
      errors: [403, 404, 409, 429],
    },
    (ctx, { params, body }) => updateCandidate(ctx, params.candidateId, body),
  );
  const headers = {
    origin: TEST_APP_URL,
    'content-type': 'application/json',
    'x-csrf-protection': '1',
  };
  return {
    create: (body: unknown) =>
      post(
        new Request(`${TEST_APP_URL}/api/v1/candidates`, {
          method: 'POST',
          headers: { ...headers, 'idempotency-key': randomUUID() },
          body: JSON.stringify(body),
        }),
        { params: Promise.resolve({}) },
      ),
    edit: (candidateId: string, body: unknown) =>
      patch(
        new Request(`${TEST_APP_URL}/api/v1/candidates/${candidateId}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify(body),
        }),
        { params: Promise.resolve({ candidateId }) },
      ),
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

function contacts() {
  const token = randomUUID().replaceAll('-', '');
  const digits = String(Math.floor(Math.random() * 1e7)).padStart(7, '0');
  return {
    email: `${token}@example.com`,
    phone: `+38050${digits}`,
    telegram: `@u${token.slice(0, 12)}`,
  };
}

const rowOf = async (args: Args, id: string) =>
  (
    await args.ctx.db
      .select()
      .from(schema.candidate)
      .where(eq(schema.candidate.id, id))
  )[0]!;

async function seedCandidate(
  args: Args,
  identity: Identity,
  verticalId: string,
  extra: Record<string, unknown> = {},
) {
  const response = await routes(args, identity).create({
    verticalId,
    fullName: 'Олена Шевчук',
    ...contacts(),
    location: 'Київ',
    tags: ['Facebook'],
    ...extra,
  });
  expect(response.status).toBe(201);
  return (await response.json()) as Card;
}

const eventsOf = (args: Args, id: string) =>
  args.ctx.db
    .select()
    .from(schema.entityEvent)
    .where(
      and(
        eq(schema.entityEvent.candidateId, id),
        eq(schema.entityEvent.type, 'candidate.updated'),
      ),
    );
const auditsOf = (args: Args, id: string) =>
  args.ctx.db
    .select()
    .from(schema.auditLog)
    .where(
      and(
        eq(schema.auditLog.candidateId, id),
        eq(schema.auditLog.action, 'candidate.updated'),
      ),
    );

describe('PATCH /api/v1/candidates/{candidateId} over HTTP [STORY-CAND-01-2, CAND-01, D139]', () => {
  it('saves phone and tags: version +1, one event with field names only, one audit row with before and after, activity untouched', async () => {
    await fixture.run(async (args) => {
      const vertical = args.user.verticalId;
      const created = await seedCandidate(args, args.identity, vertical);
      expect(created.version).toBe(1);
      const before = await rowOf(args, created.id);
      const later = new Date('2026-11-16T09:30:00Z');
      args.at(later);
      await args.ctx.db
        .update(schema.userSession)
        .set({ lastSeenAt: later })
        .where(eq(schema.userSession.userId, args.user.id));

      const phone = '+380509998877';
      const response = await routes(args, args.identity).edit(created.id, {
        expectedVersion: 1,
        phone: '050 999 88 77',
        tags: ['Facebook', 'Арбітраж'],
      });
      expect(response.status).toBe(200);
      const card = (await response.json()) as Card;
      expect(card).toMatchObject({
        id: created.id,
        version: 2,
        tags: ['Facebook', 'Арбітраж'],
        contacts: { phone },
        lastActivityAt: created.lastActivityAt,
      });

      const row = await rowOf(args, created.id);
      expect(row).toMatchObject({
        version: 2,
        phone,
        phoneE164: phone,
        tags: ['Facebook', 'Арбітраж'],
        updatedAt: later,
        verticalId: vertical,
        sourcerId: args.user.id,
        ownerId: args.user.id,
      });
      expect(row.lastActivityAt).toEqual(before.lastActivityAt);
      expect(row.searchContacts).toContain('380509998877');
      expect(row.searchContacts).not.toContain(
        before.phoneE164!.replace('+', ''),
      );

      const events = await eventsOf(args, created.id);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        actorId: args.user.id,
        verticalId: vertical,
        subjectType: 'candidate',
        subjectId: created.id,
        payload: { v: 1, fields: ['phone', 'tags'] },
      });
      const eventText = JSON.stringify(events[0]!.payload);
      for (const secret of ['380509998877', '050', 'Арбітраж', 'Facebook'])
        expect(eventText).not.toContain(secret);

      const audits = await auditsOf(args, created.id);
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        entityType: 'candidate',
        entityId: created.id,
        actorId: args.user.id,
        before: { phone: before.phone, tags: ['Facebook'], version: 1 },
        after: { phone, tags: ['Facebook', 'Арбітраж'], version: 2 },
      });
    });
  });

  it('answers a no-op with 200 and writes no version, event or audit row; a stale version is refused even for a no-op', async () => {
    await fixture.run(async (args) => {
      const created = await seedCandidate(
        args,
        args.identity,
        args.user.verticalId,
      );
      const mine = routes(args, args.identity);
      const same = await mine.edit(created.id, {
        expectedVersion: 1,
        location: 'Київ',
        tags: ['Facebook'],
        phone: created.contacts!.phone,
        email: created.contacts!.email,
        currentCompany: null,
      });
      expect(same.status).toBe(200);
      expect(((await same.json()) as Card).version).toBe(1);
      expect((await rowOf(args, created.id)).version).toBe(1);
      expect(await eventsOf(args, created.id)).toHaveLength(0);
      expect(await auditsOf(args, created.id)).toHaveLength(0);

      const stale = await mine.edit(created.id, {
        expectedVersion: 2,
        location: 'Київ',
      });
      expect(stale.status).toBe(409);
      expect(await stale.json()).toMatchObject({ code: 'STALE_STATE' });
    });
  });

  it('lets one of two editors from the same version win; the other gets 409 STALE_STATE and nothing is saved', async () => {
    await fixture.run(async (args) => {
      const vertical = args.user.verticalId;
      const created = await seedCandidate(args, args.identity, vertical);
      const head = await addUser(args, 'HEAD_RECRUITER', vertical);
      const first = await routes(args, args.identity).edit(created.id, {
        expectedVersion: 1,
        location: 'Львів',
      });
      expect(first.status).toBe(200);
      const second = await routes(args, head.identity).edit(created.id, {
        expectedVersion: 1,
        location: 'Одеса',
      });
      expect(second.status).toBe(409);
      expect(await second.json()).toMatchObject({ code: 'STALE_STATE' });
      expect(await rowOf(args, created.id)).toMatchObject({
        version: 2,
        location: 'Львів',
      });
      expect(await eventsOf(args, created.id)).toHaveLength(1);
      expect(await auditsOf(args, created.id)).toHaveLength(1);
    });
  });

  it.each([
    'verticalId',
    'sourcerId',
    'ownerId',
    'createdBy',
    'publicNo',
    'formerEmployee',
    'lastActivityAt',
  ])('rejects the immutable key %s with 400 and saves nothing', async (key) => {
    await fixture.run(async (args) => {
      const created = await seedCandidate(
        args,
        args.identity,
        args.user.verticalId,
      );
      const response = await routes(args, args.identity).edit(created.id, {
        expectedVersion: 1,
        location: 'Львів',
        [key]: randomUUID(),
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        code: 'VALIDATION_FAILED',
        errors: [{ path: 'body', code: 'unrecognized_keys' }],
      });
      expect(await rowOf(args, created.id)).toMatchObject({
        version: 1,
        location: 'Київ',
      });
    });
  });

  it('refuses a patch without fields, a cleared name and a future consent date with 400', async () => {
    await fixture.run(async (args) => {
      const created = await seedCandidate(
        args,
        args.identity,
        args.user.verticalId,
      );
      const mine = routes(args, args.identity);
      for (const body of [
        { expectedVersion: 1 },
        { expectedVersion: 1, fullName: null },
        { expectedVersion: 1, consentGivenOn: '2026-11-17' },
      ]) {
        const response = await mine.edit(created.id, body);
        expect(response.status, JSON.stringify(body)).toBe(400);
      }
      expect((await rowOf(args, created.id)).version).toBe(1);
    });
  });

  it('allows Admin and the Head Recruiter of the vertical; refuses Head HR, HR and Team Lead with 403 and Finance with 404 [authz-matrix candidate.update]', async () => {
    await fixture.run(async (args) => {
      const vertical = args.user.verticalId;
      const created = await seedCandidate(args, args.identity, vertical);
      const body = (location: string, expectedVersion: number) => ({
        expectedVersion,
        location,
      });
      for (const role of ['HEAD_HR', 'HR', 'TEAM_LEAD'] as const) {
        const who = await addUser(args, role, vertical);
        const response = await routes(args, who.identity).edit(
          created.id,
          body('Хакер', 1),
        );
        expect(response.status, role).toBe(403);
      }
      const finance = await addUser(args, 'FINANCE', null, { aal: 'aal2' });
      expect(
        (await routes(args, finance.identity).edit(created.id, body('Х', 1)))
          .status,
      ).toBe(404);
      const unverifiedAdmin = await addUser(args, 'ADMIN', null);
      expect(
        (
          await routes(args, unverifiedAdmin.identity).edit(
            created.id,
            body('Х', 1),
          )
        ).status,
      ).toBe(401);
      expect(await rowOf(args, created.id)).toMatchObject({
        version: 1,
        location: 'Київ',
      });

      const head = await addUser(args, 'HEAD_RECRUITER', vertical);
      const byHead = await routes(args, head.identity).edit(
        created.id,
        body('Львів', 1),
      );
      expect(byHead.status).toBe(200);
      const admin = await addUser(args, 'ADMIN', null, { aal: 'aal2' });
      const byAdmin = await routes(args, admin.identity).edit(
        created.id,
        body('Одеса', 2),
      );
      expect(byAdmin.status).toBe(200);
      expect(await rowOf(args, created.id)).toMatchObject({
        version: 3,
        location: 'Одеса',
        sourcerId: args.user.id,
      });
      const actors = (await eventsOf(args, created.id)).map(
        (event) => event.actorId,
      );
      expect(new Set(actors)).toEqual(new Set([head.id, admin.id]));
    });
  });

  it('answers 404 for another Recruiter of the vertical, for roles of another vertical and for an unknown id', async () => {
    await fixture.run(async (args) => {
      const vertical = args.user.verticalId;
      const created = await seedCandidate(args, args.identity, vertical);
      const rival = await addUser(args, 'RECRUITER', vertical);
      const crypto = randomUUID();
      await args.ctx.db
        .insert(schema.vertical)
        .values({ id: crypto, name: `Інша вертикаль ${crypto}` });
      const outsider = await addUser(args, 'RECRUITER', crypto);
      const outsiderHead = await addUser(args, 'HEAD_RECRUITER', crypto);
      for (const who of [rival, outsider, outsiderHead]) {
        const response = await routes(args, who.identity).edit(created.id, {
          expectedVersion: 1,
          location: 'Хакер',
        });
        expect(response.status).toBe(404);
        expect(await response.json()).toMatchObject({ code: 'NOT_FOUND' });
      }
      const missing = await routes(args, args.identity).edit(randomUUID(), {
        expectedVersion: 1,
        location: 'Х',
      });
      expect(missing.status).toBe(404);
    });
  });

  it('answers 404 for a deleted or merged candidate', async () => {
    await privileged.run(async (args) => {
      const vertical = args.user.verticalId;
      const gone = await seedCandidate(args, args.identity, vertical);
      const merged = await seedCandidate(args, args.identity, vertical);
      const kept = await seedCandidate(args, args.identity, vertical);
      await args.ctx.db
        .update(schema.candidate)
        .set({
          deletedAt: args.ctx.clock.now(),
          deletedBy: args.user.id,
          deleteReason: 'Дубль',
        })
        .where(eq(schema.candidate.id, gone.id));
      await args.ctx.db
        .update(schema.candidate)
        .set({ mergedIntoId: kept.id })
        .where(eq(schema.candidate.id, merged.id));
      for (const target of [gone, merged]) {
        const response = await routes(args, args.identity).edit(target.id, {
          expectedVersion: 1,
          location: 'Х',
        });
        expect(response.status).toBe(404);
        expect((await rowOf(args, target.id)).location).toBe('Київ');
      }
    });
  });

  it('refuses a changed key held by another candidate: HIDDEN for a caller who cannot read it, VISIBLE for one who can, nothing saved, no field named [CAND-02, D49, N-10]', async () => {
    await fixture.run(async (args) => {
      const vertical = args.user.verticalId;
      const rival = await addUser(args, 'RECRUITER', vertical);
      const head = await addUser(args, 'HEAD_RECRUITER', vertical);
      const taken = await seedCandidate(args, rival.identity, vertical);
      const mine = await seedCandidate(args, args.identity, vertical);
      const key = taken.contacts!;

      for (const [field, value] of [
        ['phone', key.phone],
        ['email', key.email!.toUpperCase()],
        ['telegram', key.telegram!.replace('@', 't.me/')],
      ] as const) {
        const hidden = await routes(args, args.identity).edit(mine.id, {
          expectedVersion: 1,
          location: 'Львів',
          [field]: value,
        });
        expect(hidden.status, field).toBe(409);
        const { requestId, ...problem } = (await hidden.json()) as Record<
          string,
          unknown
        >;
        expect(requestId).toEqual(expect.any(String));
        expect(problem).toEqual({
          type: 'urn:hris:problem:duplicate-candidate',
          status: 409,
          code: 'DUPLICATE_CANDIDATE',
          details: { match: 'HIDDEN' },
        });
      }
      const visible = await routes(args, head.identity).edit(mine.id, {
        expectedVersion: 1,
        phone: key.phone,
      });
      expect(visible.status).toBe(409);
      expect(await visible.json()).toMatchObject({
        code: 'DUPLICATE_CANDIDATE',
        details: { match: 'VISIBLE', candidateId: taken.id },
      });

      expect(await rowOf(args, mine.id)).toMatchObject({
        version: 1,
        location: 'Київ',
      });
      expect(await eventsOf(args, mine.id)).toHaveLength(0);
      expect(await auditsOf(args, mine.id)).toHaveLength(0);
      const blocked = await args.ctx.db
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.action, 'candidate.duplicate_blocked'));
      expect(
        blocked.map((row) => (row.details as { match: string }).match).sort(),
      ).toEqual(['HIDDEN', 'HIDDEN', 'HIDDEN', 'VISIBLE']);
    });
  });

  it('does not match the candidate against its own keys, and moves or clears a key freely', async () => {
    await fixture.run(async (args) => {
      const vertical = args.user.verticalId;
      const created = await seedCandidate(args, args.identity, vertical);
      const mine = routes(args, args.identity);
      const sameKeys = await mine.edit(created.id, {
        expectedVersion: 1,
        phone: created.contacts!.phone,
        telegram: created.contacts!.telegram,
        location: 'Львів',
      });
      expect(sameKeys.status).toBe(200);
      const cleared = await mine.edit(created.id, {
        expectedVersion: 2,
        email: null,
        telegram: null,
      });
      expect(cleared.status).toBe(200);
      expect(await rowOf(args, created.id)).toMatchObject({
        version: 3,
        email: null,
        emailNormalized: null,
        telegram: null,
        telegramNormalized: null,
        phone: created.contacts!.phone,
      });
      const freed = await seedCandidate(args, args.identity, vertical, {
        email: created.contacts!.email,
      });
      expect(freed.contacts!.email).toBe(created.contacts!.email);
    });
  });

  it('counts hidden matches of edits toward the 20 per Kyiv day and refuses the 21st with 429 [D140]', async () => {
    await fixture.run(async (args) => {
      const vertical = args.user.verticalId;
      const rival = await addUser(args, 'RECRUITER', vertical);
      const taken = await seedCandidate(args, rival.identity, vertical);
      const mine = await seedCandidate(args, args.identity, vertical);
      const route = routes(args, args.identity);
      const probe = () =>
        route.edit(mine.id, {
          expectedVersion: 1,
          phone: taken.contacts!.phone,
        });
      for (let i = 0; i < 20; i++)
        expect((await probe()).status, String(i)).toBe(409);
      const capped = await probe();
      expect(capped.status).toBe(429);
      expect(await capped.json()).toMatchObject({ code: 'RATE_LIMITED' });
      const audits = await args.ctx.db
        .select()
        .from(schema.auditLog)
        .where(
          and(
            eq(schema.auditLog.actorId, args.user.id),
            inArray(schema.auditLog.action, [
              'candidate.duplicate_blocked',
              'candidate.duplicate_capped',
            ]),
          ),
        );
      expect(
        audits.filter((row) => row.action === 'candidate.duplicate_capped'),
      ).toHaveLength(1);
    });
  });

  it('refunds the hidden-match slot when the edit succeeds or only touches other fields', async () => {
    await fixture.run(async (args) => {
      const vertical = args.user.verticalId;
      const mine = await seedCandidate(args, args.identity, vertical);
      const route = routes(args, args.identity);
      for (let i = 0; i < 22; i++) {
        const response = await route.edit(mine.id, {
          expectedVersion: i + 1,
          phone: i % 2 === 0 ? '+380501110000' : '+380501110001',
        });
        expect(response.status, String(i)).toBe(200);
      }
      expect((await rowOf(args, mine.id)).version).toBe(23);
    });
  });
});

const APPLICATION_ONLY_RECRUITER_MAY_EDIT = false;

describe('Recruiter edit scope through an application only [authz-matrix candidate.update, OWN]', () => {
  it('a Recruiter who owns an application on a colleague candidate, and is neither its sourcer nor its owner, is answered per APPLICATION_ONLY_RECRUITER_MAY_EDIT', async () => {
    await privileged.run(async (args) => {
      const vertical = args.user.verticalId;
      const colleague = await addUser(args, 'RECRUITER', vertical);
      const created = await seedCandidate(args, colleague.identity, vertical);
      const [position] = await args.ctx.db
        .insert(schema.position)
        .values({
          verticalId: vertical,
          name: `Позиція ${randomUUID()}`,
          nameKey: randomUUID(),
          createdBy: args.user.id,
        })
        .returning({ id: schema.position.id });
      const [vacancy] = await args.ctx.db
        .insert(schema.vacancy)
        .values({
          verticalId: vertical,
          positionId: position!.id,
          title: `Вакансія ${randomUUID()}`,
          status: 'OPEN',
          openedAt: args.ctx.clock.now(),
          createdBy: args.user.id,
          recruiterInitiated: true,
        })
        .returning({ id: schema.vacancy.id });
      await args.ctx.db.insert(schema.application).values({
        candidateId: created.id,
        vacancyId: vacancy!.id,
        verticalId: vertical,
        positionId: position!.id,
        stage: 'NEW',
        maxStageReached: 1,
        ownerId: args.user.id,
        sourcerId: colleague.id,
        sourceType: 'DIRECT',
        stageEnteredAt: args.ctx.clock.now(),
        lastActivityAt: args.ctx.clock.now(),
      });
      const before = await rowOf(args, created.id);
      expect(before).toMatchObject({
        sourcerId: colleague.id,
        ownerId: colleague.id,
      });

      const response = await routes(args, args.identity).edit(created.id, {
        expectedVersion: 1,
        location: 'Львів',
      });

      if (APPLICATION_ONLY_RECRUITER_MAY_EDIT) {
        expect(response.status).toBe(200);
        expect(await rowOf(args, created.id)).toMatchObject({
          version: 2,
          location: 'Львів',
        });
        expect(await eventsOf(args, created.id)).toHaveLength(1);
      } else {
        expect(response.status).toBe(403);
        expect(await rowOf(args, created.id)).toMatchObject({
          version: 1,
          location: before.location,
        });
        expect(await eventsOf(args, created.id)).toHaveLength(0);
      }
    });
  });
});

describe('candidate key race on update [CAND-02, DG-19]', () => {
  it('maps a unique-index violation of the update to CandidateKeyTakenError without naming the constraint', async () => {
    await fixture.run(async (args) => {
      const vertical = args.user.verticalId;
      const first = await seedCandidate(args, args.identity, vertical);
      const second = await seedCandidate(args, args.identity, vertical);
      const { email, phone, telegram } = first.contacts!;
      const taken: CandidateEditChanges[] = [
        { email: email!, emailNormalized: email!.toLowerCase() },
        { phone: phone!, phoneE164: phone! },
        {
          telegram: telegram!,
          telegramNormalized: telegram!.replace('@', '').toLowerCase(),
        },
      ];
      for (const changes of taken) {
        const error = await args.ctx.db
          .transaction((tx) =>
            updateCandidateRow(tx, second.id, 1, changes, args.ctx.clock.now()),
          )
          .catch((caught: unknown) => caught);
        expect(error).toBeInstanceOf(CandidateKeyTakenError);
        expect((error as Error).message).toBe('CANDIDATE_KEY_TAKEN');
      }
      expect((await rowOf(args, second.id)).version).toBe(1);
    });
  });

  it('returns false for a stale version and bumps the version by one otherwise', async () => {
    await fixture.run(async (args) => {
      const created = await seedCandidate(
        args,
        args.identity,
        args.user.verticalId,
      );
      const now = args.ctx.clock.now();
      expect(
        await updateCandidateRow(
          args.ctx.db,
          created.id,
          5,
          { location: 'Х' },
          now,
        ),
      ).toBe(false);
      expect(
        await updateCandidateRow(
          args.ctx.db,
          created.id,
          1,
          { location: 'Х' },
          now,
        ),
      ).toBe(true);
      expect(await rowOf(args, created.id)).toMatchObject({
        version: 2,
        location: 'Х',
      });
    });
  });
});

describe('candidate update privileges of the runtime role [DG-17, VIS-01]', () => {
  it('may change the edited columns but not the immutable ones, and cannot delete', async () => {
    await fixture.run(async (args) => {
      const created = await seedCandidate(
        args,
        args.identity,
        args.user.verticalId,
      );
      const attempt = (statement: string) =>
        args.ctx.db
          .transaction((tx) => tx.execute(sql.raw(statement)))
          .then(
            () => null,
            (error: unknown) => error,
          );
      expect(
        await attempt(
          `update app.candidate set location = 'Х', version = version + 1 where id = '${created.id}'`,
        ),
      ).toBeNull();
      expect(
        await attempt(
          `update app.candidate set last_activity_at = now() where id = '${created.id}'`,
        ),
      ).toBeNull();
      for (const statement of [
        `update app.candidate set vertical_id = vertical_id where id = '${created.id}'`,
        `update app.candidate set sourcer_id = sourcer_id where id = '${created.id}'`,
        `update app.candidate set owner_id = owner_id where id = '${created.id}'`,
        `delete from app.candidate where id = '${created.id}'`,
      ])
        expect(await attempt(statement), statement).not.toBeNull();
    });
  });
});
