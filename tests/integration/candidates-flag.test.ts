import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  candidateCardSchema,
  candidateIdParamsSchema,
} from '../../lib/schemas/candidate-card';
import { createCandidateSchema } from '../../lib/schemas/candidate-create';
import {
  clearFormerEmployeeSchema,
  setFormerEmployeeSchema,
} from '../../lib/schemas/candidate-flag';
import * as schema from '../../server/db/schema';
import { createRouteFactory } from '../../server/http/define-route';
import { createApiRegistry } from '../../server/http/openapi';
import { createCandidate } from '../../server/services/candidate-create';
import {
  clearFormerEmployee,
  setFormerEmployee,
} from '../../server/services/candidate-flag';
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
  formerEmployee?: boolean;
}

const LEFT_ON = '2026-10-01';
const REASON = 'Повторне працевлаштування\nпідтверджено HR';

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
  const put = defineRoute(
    {
      method: 'PUT',
      path: '/candidates/{candidateId}/former-employee',
      operationId: 'setCandidateFormerEmployee',
      permission: 'candidate.read',
      requireGrant: 'candidate.bonus_flags.set',
      summary: 'Set',
      tags: ['Candidates'],
      params: candidateIdParamsSchema,
      body: setFormerEmployeeSchema,
      response: candidateCardSchema,
      errors: [400, 403, 404, 409, 429],
    },
    (ctx, { params, body }) => setFormerEmployee(ctx, params.candidateId, body),
  );
  const del = defineRoute(
    {
      method: 'DELETE',
      path: '/candidates/{candidateId}/former-employee',
      operationId: 'clearCandidateFormerEmployee',
      permission: 'candidate.read',
      summary: 'Clear',
      tags: ['Candidates'],
      params: candidateIdParamsSchema,
      body: clearFormerEmployeeSchema,
      response: candidateCardSchema,
      errors: [400, 401, 403, 404, 409, 429],
    },
    (ctx, { params, body }) =>
      clearFormerEmployee(ctx, params.candidateId, body),
  );
  const headers = {
    origin: TEST_APP_URL,
    'content-type': 'application/json',
    'x-csrf-protection': '1',
  };
  const flag = (method: 'PUT' | 'DELETE', candidateId: string, body: unknown) =>
    new Request(
      `${TEST_APP_URL}/api/v1/candidates/${candidateId}/former-employee`,
      { method, headers, body: JSON.stringify(body) },
    );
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
    set: (candidateId: string, body: unknown) =>
      put(flag('PUT', candidateId, body), {
        params: Promise.resolve({ candidateId }),
      }),
    clear: (candidateId: string, body: unknown) =>
      del(flag('DELETE', candidateId, body), {
        params: Promise.resolve({ candidateId }),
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
) {
  const response = await routes(args, identity).create({
    verticalId,
    fullName: 'Олена Шевчук',
    ...contacts(),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as Card;
}

async function addApplication(
  args: Args,
  candidateId: string,
  verticalId: string,
  ownerId: string,
  sourcerId: string,
) {
  const [position] = await args.ctx.db
    .insert(schema.position)
    .values({
      verticalId,
      name: `Позиція ${randomUUID()}`,
      nameKey: randomUUID(),
      createdBy: args.user.id,
    })
    .returning({ id: schema.position.id });
  const [vacancy] = await args.ctx.db
    .insert(schema.vacancy)
    .values({
      verticalId,
      positionId: position!.id,
      title: `Вакансія ${randomUUID()}`,
      status: 'OPEN',
      openedAt: args.ctx.clock.now(),
      createdBy: args.user.id,
      recruiterInitiated: true,
    })
    .returning({ id: schema.vacancy.id });
  await args.ctx.db.insert(schema.application).values({
    candidateId,
    vacancyId: vacancy!.id,
    verticalId,
    positionId: position!.id,
    stage: 'NEW',
    maxStageReached: 1,
    ownerId,
    sourcerId,
    sourceType: 'DIRECT',
    stageEnteredAt: args.ctx.clock.now(),
    lastActivityAt: args.ctx.clock.now(),
  });
}

const eventsOf = (args: Args, id: string, type: string) =>
  args.ctx.db
    .select()
    .from(schema.entityEvent)
    .where(
      and(
        eq(schema.entityEvent.candidateId, id),
        eq(schema.entityEvent.type, type),
      ),
    );
const auditsOf = (args: Args, id: string, action: string) =>
  args.ctx.db
    .select()
    .from(schema.auditLog)
    .where(
      and(
        eq(schema.auditLog.candidateId, id),
        eq(schema.auditLog.action, action),
      ),
    );

async function flagged(args: Args, owner: Identity, verticalId: string) {
  const created = await seedCandidate(args, owner, verticalId);
  const response = await routes(args, owner).set(created.id, {
    expectedVersion: 1,
    leftOn: LEFT_ON,
  });
  expect(response.status).toBe(200);
  return created;
}

describe('PUT /api/v1/candidates/{candidateId}/former-employee [STORY-CAND-05-1, CAND-05, D66, D158]', () => {
  it('sets the flag: version +1, leave date stored, one event with the flag name only, one audit row with before and after', async () => {
    await fixture.run(async (args) => {
      const created = await seedCandidate(
        args,
        args.identity,
        args.user.verticalId,
      );
      const response = await routes(args, args.identity).set(created.id, {
        expectedVersion: 1,
        leftOn: LEFT_ON,
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        id: created.id,
        version: 2,
        formerEmployee: true,
      });
      expect(await rowOf(args, created.id)).toMatchObject({
        version: 2,
        formerEmployee: true,
        formerEmployeeLeftOn: LEFT_ON,
      });
      const events = await eventsOf(args, created.id, 'candidate.flag_set');
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        actorId: args.user.id,
        subjectType: 'candidate',
        subjectId: created.id,
        payload: { v: 1, flag: 'FORMER_EMPLOYEE' },
      });
      expect(JSON.stringify(events[0]!.payload)).not.toContain('2026');
      const audits = await auditsOf(args, created.id, 'candidate.flag_set');
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        entityType: 'candidate',
        actorId: args.user.id,
        before: {
          formerEmployee: false,
          formerEmployeeLeftOn: null,
          version: 1,
        },
        after: {
          formerEmployee: true,
          formerEmployeeLeftOn: LEFT_ON,
          version: 2,
        },
      });
    });
  });

  it('answers the same date with 200 and no write, another date with 409 FORMER_EMPLOYEE_ALREADY_SET, a stale version with 409 STALE_STATE and a future or missing date with 400', async () => {
    await fixture.run(async (args) => {
      const created = await flagged(args, args.identity, args.user.verticalId);
      const mine = routes(args, args.identity);
      const same = await mine.set(created.id, {
        expectedVersion: 2,
        leftOn: LEFT_ON,
      });
      expect(same.status).toBe(200);
      expect(((await same.json()) as Card).version).toBe(2);
      expect(
        await eventsOf(args, created.id, 'candidate.flag_set'),
      ).toHaveLength(1);

      const other = await mine.set(created.id, {
        expectedVersion: 2,
        leftOn: '2026-09-01',
      });
      expect(other.status).toBe(409);
      expect(await other.json()).toMatchObject({
        code: 'FORMER_EMPLOYEE_ALREADY_SET',
      });

      const stale = await mine.set(created.id, {
        expectedVersion: 1,
        leftOn: LEFT_ON,
      });
      expect(stale.status).toBe(409);
      expect(await stale.json()).toMatchObject({ code: 'STALE_STATE' });

      const fresh = await seedCandidate(
        args,
        args.identity,
        args.user.verticalId,
      );
      for (const body of [
        { expectedVersion: 1, leftOn: '2999-01-01' },
        { expectedVersion: 1 },
        { expectedVersion: 1, leftOn: 'вчора' },
        { expectedVersion: 1, leftOn: LEFT_ON, formerEmployee: false },
      ])
        expect((await mine.set(fresh.id, body)).status).toBe(400);
      expect(await rowOf(args, fresh.id)).toMatchObject({
        version: 1,
        formerEmployee: false,
        formerEmployeeLeftOn: null,
      });
    });
  });

  it('allows the Head Recruiter of the vertical and an Admin at aal2; refuses Head HR, HR and Team Lead with 403, an unverified Admin with 401 and Finance with 404 [authz-matrix candidate.bonus_flags.set]', async () => {
    await fixture.run(async (args) => {
      const vertical = args.user.verticalId;
      const created = await seedCandidate(args, args.identity, vertical);
      const body = { expectedVersion: 1, leftOn: LEFT_ON };
      for (const role of ['HEAD_HR', 'HR', 'TEAM_LEAD'] as const) {
        const who = await addUser(args, role, vertical);
        expect(
          (await routes(args, who.identity).set(created.id, body)).status,
          role,
        ).toBe(403);
      }
      const finance = await addUser(args, 'FINANCE', null, { aal: 'aal2' });
      expect(
        (await routes(args, finance.identity).set(created.id, body)).status,
      ).toBe(404);
      const unverified = await addUser(args, 'ADMIN', null);
      expect(
        (await routes(args, unverified.identity).set(created.id, body)).status,
      ).toBe(401);
      expect(await rowOf(args, created.id)).toMatchObject({
        version: 1,
        formerEmployee: false,
      });

      const head = await addUser(args, 'HEAD_RECRUITER', vertical);
      expect(
        (await routes(args, head.identity).set(created.id, body)).status,
      ).toBe(200);
      const second = await seedCandidate(args, args.identity, vertical);
      const admin = await addUser(args, 'ADMIN', null, { aal: 'aal2' });
      expect(
        (await routes(args, admin.identity).set(second.id, body)).status,
      ).toBe(200);
      const actors = [
        ...(await eventsOf(args, created.id, 'candidate.flag_set')),
        ...(await eventsOf(args, second.id, 'candidate.flag_set')),
      ].map((event) => event.actorId);
      expect(new Set(actors)).toEqual(new Set([head.id, admin.id]));
    });
  });

  it('answers 404 for another Recruiter of the vertical, for roles of another vertical and for an unknown or malformed id', async () => {
    await fixture.run(async (args) => {
      const vertical = args.user.verticalId;
      const created = await seedCandidate(args, args.identity, vertical);
      const body = { expectedVersion: 1, leftOn: LEFT_ON };
      const rival = await addUser(args, 'RECRUITER', vertical);
      const otherVertical = randomUUID();
      await args.ctx.db
        .insert(schema.vertical)
        .values({ id: otherVertical, name: `Інша ${otherVertical}` });
      const stranger = await addUser(args, 'HEAD_RECRUITER', otherVertical);
      for (const who of [rival, stranger])
        expect(
          (await routes(args, who.identity).set(created.id, body)).status,
        ).toBe(404);
      const mine = routes(args, args.identity);
      expect((await mine.set(randomUUID(), body)).status).toBe(404);
      expect((await mine.set('не-ідентифікатор', body)).status).toBe(404);
      expect(await rowOf(args, created.id)).toMatchObject({
        version: 1,
        formerEmployee: false,
      });
    });
  });

  it('lets one of two setters from the same version win; the other gets 409 and nothing is doubled', async () => {
    await fixture.run(async (args) => {
      const vertical = args.user.verticalId;
      const created = await seedCandidate(args, args.identity, vertical);
      const head = await addUser(args, 'HEAD_RECRUITER', vertical);
      const body = { expectedVersion: 1, leftOn: LEFT_ON };
      expect(
        (await routes(args, args.identity).set(created.id, body)).status,
      ).toBe(200);
      const late = await routes(args, head.identity).set(created.id, body);
      expect(late.status).toBe(409);
      expect(await late.json()).toMatchObject({ code: 'STALE_STATE' });
      expect(
        await eventsOf(args, created.id, 'candidate.flag_set'),
      ).toHaveLength(1);
    });
  });
});

describe('Recruiter set scope through an application only [authz-matrix candidate.bonus_flags.set, OWN, D159]', () => {
  it('a Recruiter who owns an application on a colleague candidate and is neither its sourcer nor its owner is refused with 403', async () => {
    await privileged.run(async (args) => {
      const vertical = args.user.verticalId;
      const colleague = await addUser(args, 'RECRUITER', vertical);
      const created = await seedCandidate(args, colleague.identity, vertical);
      await addApplication(
        args,
        created.id,
        vertical,
        args.user.id,
        colleague.id,
      );
      const response = await routes(args, args.identity).set(created.id, {
        expectedVersion: 1,
        leftOn: LEFT_ON,
      });
      expect(response.status).toBe(403);
      expect(await rowOf(args, created.id)).toMatchObject({
        version: 1,
        formerEmployee: false,
      });
      expect(
        await eventsOf(args, created.id, 'candidate.flag_set'),
      ).toHaveLength(0);
    });
  });
});

describe('DELETE /api/v1/candidates/{candidateId}/former-employee [STORY-CAND-05-1, D66, D113, DG-19]', () => {
  it('lets an Admin at aal2 clear with a reason: version +1, flag and date reset, event without the reason, reason in the side row and the audit row', async () => {
    await privileged.run(async (args) => {
      const created = await flagged(args, args.identity, args.user.verticalId);
      const admin = await addUser(args, 'ADMIN', null, { aal: 'aal2' });
      const response = await routes(args, admin.identity).clear(created.id, {
        expectedVersion: 2,
        reason: REASON,
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        id: created.id,
        version: 3,
        formerEmployee: false,
      });
      expect(await rowOf(args, created.id)).toMatchObject({
        version: 3,
        formerEmployee: false,
        formerEmployeeLeftOn: null,
      });
      const events = await eventsOf(args, created.id, 'candidate.flag_cleared');
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        actorId: admin.id,
        payload: { v: 1, flag: 'FORMER_EMPLOYEE' },
      });
      expect(JSON.stringify(events[0]!.payload)).not.toContain('Повторне');
      const pii = await args.ctx.db
        .select()
        .from(schema.entityEventPii)
        .where(eq(schema.entityEventPii.eventId, events[0]!.id));
      expect(pii).toHaveLength(1);
      expect(pii[0]!.data).toEqual({ reason: REASON });
      const audits = await auditsOf(args, created.id, 'candidate.flag_cleared');
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        actorId: admin.id,
        before: {
          formerEmployee: true,
          formerEmployeeLeftOn: LEFT_ON,
          version: 2,
        },
        after: {
          formerEmployee: false,
          formerEmployeeLeftOn: null,
          reason: REASON,
          version: 3,
        },
      });
    });
  });

  it('refuses the owner Recruiter, the Head Recruiter, Head HR and HR with 403, an Admin at aal1 with 401 and Finance with 404; nothing changes', async () => {
    await fixture.run(async (args) => {
      const vertical = args.user.verticalId;
      const created = await flagged(args, args.identity, vertical);
      const body = { expectedVersion: 2, reason: REASON };
      expect(
        (await routes(args, args.identity).clear(created.id, body)).status,
      ).toBe(403);
      for (const role of ['HEAD_RECRUITER', 'HEAD_HR', 'HR'] as const) {
        const who = await addUser(args, role, vertical);
        expect(
          (await routes(args, who.identity).clear(created.id, body)).status,
          role,
        ).toBe(403);
      }
      const unverified = await addUser(args, 'ADMIN', null);
      const denied = await routes(args, unverified.identity).clear(
        created.id,
        body,
      );
      expect(denied.status).toBe(401);
      expect(await denied.json()).toMatchObject({ code: 'MFA_REQUIRED' });
      const finance = await addUser(args, 'FINANCE', null, { aal: 'aal2' });
      expect(
        (await routes(args, finance.identity).clear(created.id, body)).status,
      ).toBe(404);
      expect(await rowOf(args, created.id)).toMatchObject({
        version: 2,
        formerEmployee: true,
        formerEmployeeLeftOn: LEFT_ON,
      });
      expect(
        await eventsOf(args, created.id, 'candidate.flag_cleared'),
      ).toHaveLength(0);
    });
  });

  it('answers 400 without a reason or with a blank one, 409 STALE_STATE for a stale version and 200 without a write when the flag is not set', async () => {
    await fixture.run(async (args) => {
      const vertical = args.user.verticalId;
      const created = await flagged(args, args.identity, vertical);
      const admin = await addUser(args, 'ADMIN', null, { aal: 'aal2' });
      const asAdmin = routes(args, admin.identity);
      for (const body of [
        { expectedVersion: 2 },
        { expectedVersion: 2, reason: '' },
        { expectedVersion: 2, reason: ' \n ' },
        { expectedVersion: 2, reason: 'x'.repeat(501) },
      ])
        expect((await asAdmin.clear(created.id, body)).status).toBe(400);
      const stale = await asAdmin.clear(created.id, {
        expectedVersion: 1,
        reason: REASON,
      });
      expect(stale.status).toBe(409);
      expect(await stale.json()).toMatchObject({ code: 'STALE_STATE' });

      const fresh = await seedCandidate(args, args.identity, vertical);
      const idle = await asAdmin.clear(fresh.id, {
        expectedVersion: 1,
        reason: REASON,
      });
      expect(idle.status).toBe(200);
      expect(((await idle.json()) as Card).version).toBe(1);
      expect(
        await eventsOf(args, fresh.id, 'candidate.flag_cleared'),
      ).toHaveLength(0);
      expect(await rowOf(args, created.id)).toMatchObject({
        version: 2,
        formerEmployee: true,
      });
    });
  });

  it('refuses an Admin who is the sourcer, the owner or an application beneficiary of the candidate with 403 SELF_BENEFIT_FORBIDDEN', async () => {
    await privileged.run(async (args) => {
      const vertical = args.user.verticalId;
      const admin = await addUser(args, 'ADMIN', null, { aal: 'aal2' });
      const body = { expectedVersion: 2, reason: REASON };
      const expectRefused = async (id: string) => {
        const response = await routes(args, admin.identity).clear(id, body);
        expect(response.status).toBe(403);
        expect(await response.json()).toMatchObject({
          code: 'SELF_BENEFIT_FORBIDDEN',
        });
        expect(await rowOf(args, id)).toMatchObject({
          version: 2,
          formerEmployee: true,
        });
      };

      const owned = await flagged(args, args.identity, vertical);
      await args.ctx.db
        .update(schema.candidate)
        .set({ ownerId: admin.id })
        .where(eq(schema.candidate.id, owned.id));
      await expectRefused(owned.id);

      const sourced = await flagged(args, args.identity, vertical);
      await args.ctx.db
        .update(schema.candidate)
        .set({ sourcerId: admin.id })
        .where(eq(schema.candidate.id, sourced.id));
      await expectRefused(sourced.id);

      const viaApplication = await flagged(args, args.identity, vertical);
      await addApplication(
        args,
        viaApplication.id,
        vertical,
        admin.id,
        args.user.id,
      );
      await expectRefused(viaApplication.id);

      const other = await addUser(args, 'ADMIN', null, { aal: 'aal2' });
      expect(
        (await routes(args, other.identity).clear(viaApplication.id, body))
          .status,
      ).toBe(200);
    });
  });
});
