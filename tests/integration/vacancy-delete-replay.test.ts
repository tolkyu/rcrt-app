import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadAuthContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import {
  deleteVacancy,
  previewVacancyDelete,
} from '../../server/services/vacancy-delete';
import {
  addUser,
  addVertical,
  world,
  type Args,
} from '../support/application-world';
import { createAuthFixture } from '../support/auth-fixture';
import { FakeAuthServer } from '../support/auth-fakes';
import { startJwksFixture } from '../unit/auth/jwks-fixture';
import { connectTestDatabase, testDatabaseUrls } from './database';

let jwks: Awaited<ReturnType<typeof startJwksFixture>>;
let fixture: ReturnType<typeof createAuthFixture>;
beforeAll(async () => {
  jwks = await startJwksFixture();
  fixture = createAuthFixture(jwks);
});
afterAll(async () => {
  await fixture.close();
  await jwks.stop();
});

const bodyWith = (baseline: string) => ({
  expectedVersion: 1,
  baseline,
  applications: [],
  readOnlyApplications: [],
});

async function deleted(args: Args, admin = false) {
  const w = await world(args);
  const actor = admin
    ? await addUser(args, 'ADMIN', null, { aal: 'aal2' })
    : w.head;
  const auth = await loadAuthContext(
    args.ctx.db,
    actor.identity,
    args.ctx.clock,
  );
  const ctx = { ...args.ctx, auth, identity: actor.identity };
  const key = randomUUID();
  const body = bodyWith(
    (await previewVacancyDelete(ctx, w.vacancyId)).baseline,
  );
  await expect(deleteVacancy(ctx, w.vacancyId, body, key)).resolves.toEqual({
    id: w.vacancyId,
  });
  return { ...w, actor, ctx, key, body };
}

async function history(args: Args, vacancyId: string) {
  const [events, audit, counters] = await Promise.all([
    args.ctx.db
      .select()
      .from(schema.entityEvent)
      .where(eq(schema.entityEvent.vacancyId, vacancyId)),
    args.ctx.db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.entityId, vacancyId)),
    args.ctx.db
      .select()
      .from(schema.vacancyStageCount)
      .where(eq(schema.vacancyStageCount.vacancyId, vacancyId)),
  ]);
  return { events, audit, counters };
}

describe('vacancy deletion stored replay current authorization', () => {
  it('persists canonical expiry revocation across connections after the delete rejection', async () => {
    const urls = testDatabaseUrls();
    const migration = connectTestDatabase(urls.migration);
    const runtime = connectTestDatabase(urls.runtime);
    const providerSql = connectTestDatabase(urls.migration);
    const observer = drizzle(migration, { schema });
    const db = drizzle(runtime, { schema });
    let now = new Date('2026-11-16T08:00:00Z');
    const clock = { now: () => new Date(now) };
    const provider = new FakeAuthServer(jwks, providerSql, clock.now);
    try {
      const authUserId = randomUUID();
      const session = await provider.issueSession(authUserId);
      const userId = randomUUID();
      const verticalId = randomUUID();
      const vacancyId = randomUUID();
      const positionId = randomUUID();
      await observer.insert(schema.vertical).values({
        id: verticalId,
        name: `Replay ${verticalId}`,
      });
      await observer.insert(schema.appUser).values({
        id: userId,
        authUserId,
        email: `${userId}@fixture.test`,
        fullName: 'Керівник рекрутингу',
        activatedAt: now,
      });
      await observer.insert(schema.userRole).values({
        userId,
        role: 'HEAD_RECRUITER',
        verticalId,
      });
      await observer.insert(schema.userSession).values({
        userId,
        sessionId: session.sessionId,
        method: 'MAGIC_LINK',
        startedAt: now,
        lastSeenAt: now,
      });
      await observer.insert(schema.position).values({
        id: positionId,
        verticalId,
        name: `Replay ${positionId}`,
        nameKey: `replay-${positionId}`,
        createdBy: userId,
      });
      await observer.insert(schema.vacancy).values({
        id: vacancyId,
        title: 'Медіабаєр',
        verticalId,
        positionId,
        recruiterInitiated: true,
        createdBy: userId,
        status: 'OPEN',
        openedAt: now,
      });
      const identity = {
        authUserId,
        sessionId: session.sessionId,
        aal: 'aal1',
      } as const;
      const auth = await loadAuthContext(db, identity, clock);
      const ctx = {
        db,
        auth,
        identity,
        clock,
        requestId: randomUUID(),
        ip: null,
        userAgent: null,
        mutationId: null,
      };
      const key = randomUUID();
      const body = bodyWith(
        (await previewVacancyDelete(ctx, vacancyId)).baseline,
      );
      await expect(deleteVacancy(ctx, vacancyId, body, key)).resolves.toEqual({
        id: vacancyId,
      });
      await expect(deleteVacancy(ctx, vacancyId, body, key)).resolves.toEqual({
        id: vacancyId,
      });
      now = new Date(now.getTime() + 13 * 60 * 60 * 1000);
      await expect(
        deleteVacancy(ctx, vacancyId, { ...body, expectedVersion: 2 }, key),
      ).rejects.toMatchObject({ status: 401, code: 'SESSION_EXPIRED' });
      const [ended] = await observer
        .select()
        .from(schema.userSession)
        .where(eq(schema.userSession.sessionId, session.sessionId));
      expect(ended).toMatchObject({
        endedAt: now,
        endReason: 'IDLE',
        lastSeenAt: new Date('2026-11-16T08:00:00Z'),
      });
      expect(
        await observer
          .select()
          .from(schema.authSessionStatus)
          .where(eq(schema.authSessionStatus.id, session.sessionId)),
      ).toEqual([]);
      const audits = await observer
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.entityId, userId));
      expect(audits).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ action: 'auth.session_revoked' }),
        ]),
      );
      const events = await observer
        .select()
        .from(schema.entityEvent)
        .where(eq(schema.entityEvent.vacancyId, vacancyId));
      expect(events).toHaveLength(1);
    } finally {
      try {
        await provider.cleanup();
      } finally {
        await Promise.all([migration.end(), runtime.end(), providerSql.end()]);
      }
    }
  });

  it('replays the original id without another mutation or an idle touch', async () => {
    await fixture.run(async (args) => {
      const s = await deleted(args);
      const before = await history(args, s.vacancyId);
      args.at(new Date(args.ctx.clock.now().getTime() + 120_000));
      await expect(
        deleteVacancy(s.ctx, s.vacancyId, s.body, s.key),
      ).resolves.toEqual({ id: s.vacancyId });
      expect(await history(args, s.vacancyId)).toEqual(before);
      const [session] = await args.ctx.db
        .select()
        .from(schema.userSession)
        .where(eq(schema.userSession.sessionId, s.actor.identity.sessionId));
      expect(session?.lastSeenAt).toEqual(new Date('2026-11-16T08:00:00Z'));
      await expect(
        deleteVacancy(
          s.ctx,
          s.vacancyId,
          { ...s.body, expectedVersion: 2 },
          s.key,
        ),
      ).rejects.toMatchObject({ status: 409, code: 'IDEMPOTENCY_KEY_REUSED' });
    });
  });

  it.each([
    { role: 'HR', vertical: true, status: 403 },
    { role: 'FINANCE', vertical: false, status: 404 },
  ] as const)(
    'refuses a stale context after current grants change to $role',
    async ({ role, vertical, status }) => {
      await fixture.run(async (args) => {
        const s = await deleted(args);
        await args.ctx.db
          .update(schema.userRole)
          .set({ role, verticalId: vertical ? s.verticalId : null })
          .where(eq(schema.userRole.userId, s.actor.id));
        await expect(
          deleteVacancy(s.ctx, s.vacancyId, s.body, s.key),
        ).rejects.toMatchObject({ status });
      });
    },
  );

  it('refuses a stale context after its vertical scope changes', async () => {
    await fixture.run(async (args) => {
      const s = await deleted(args);
      const verticalId = await addVertical(args);
      await args.ctx.db
        .update(schema.userRole)
        .set({ verticalId })
        .where(eq(schema.userRole.userId, s.actor.id));
      await expect(
        deleteVacancy(s.ctx, s.vacancyId, s.body, s.key),
      ).rejects.toMatchObject({ status: 404 });
    });
  });

  it('refuses a stale context after the actor is deactivated', async () => {
    await fixture.run(async (args) => {
      const s = await deleted(args);
      await args.ctx.db
        .update(schema.appUser)
        .set({ isActive: false, deactivatedAt: args.ctx.clock.now() })
        .where(eq(schema.appUser.id, s.actor.id));
      await expect(
        deleteVacancy(s.ctx, s.vacancyId, s.body, s.key),
      ).rejects.toMatchObject({ status: 401, code: 'USER_DEACTIVATED' });
    });
  });

  it('refuses a stale context after the app session is revoked', async () => {
    await fixture.run(async (args) => {
      const s = await deleted(args);
      await args.ctx.db
        .update(schema.userSession)
        .set({ endedAt: args.ctx.clock.now(), endReason: 'USER' })
        .where(eq(schema.userSession.sessionId, s.actor.identity.sessionId));
      await expect(
        deleteVacancy(s.ctx, s.vacancyId, s.body, s.key),
      ).rejects.toMatchObject({ status: 401, code: 'SESSION_EXPIRED' });
    });
  });

  it('refuses a stale aal2 context after session MFA verification is removed', async () => {
    await fixture.run(async (args) => {
      const s = await deleted(args, true);
      await args.ctx.db
        .update(schema.userSession)
        .set({ mfaVerifiedAt: null })
        .where(eq(schema.userSession.sessionId, s.actor.identity.sessionId));
      await expect(
        deleteVacancy(s.ctx, s.vacancyId, s.body, s.key),
      ).rejects.toMatchObject({ status: 401, code: 'MFA_REQUIRED' });
    });
  });

  it('refuses an identity that differs from the saved actor despite stale authorized auth', async () => {
    await fixture.run(async (args) => {
      const s = await deleted(args);
      const stranger = await addUser(args, 'HEAD_RECRUITER', s.verticalId);
      await expect(
        deleteVacancy(
          { ...s.ctx, identity: stranger.identity },
          s.vacancyId,
          s.body,
          s.key,
        ),
      ).rejects.toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
    });
  });

  it('keeps canonical expiry revocation and audit after rejecting the stale delete context', async () => {
    await fixture.run(async (args) => {
      const s = await deleted(args);
      args.at(new Date(args.ctx.clock.now().getTime() + 13 * 60 * 60 * 1000));
      await expect(
        deleteVacancy(
          s.ctx,
          s.vacancyId,
          { ...s.body, expectedVersion: 2 },
          s.key,
        ),
      ).rejects.toMatchObject({ status: 401, code: 'SESSION_EXPIRED' });
      const [session] = await args.ctx.db
        .select()
        .from(schema.userSession)
        .where(eq(schema.userSession.sessionId, s.actor.identity.sessionId));
      expect(session).toMatchObject({
        endReason: 'IDLE',
        endedAt: args.ctx.clock.now(),
      });
      const authSessions = await args.ctx.db
        .select()
        .from(schema.authSessionStatus)
        .where(eq(schema.authSessionStatus.id, s.actor.identity.sessionId));
      expect(authSessions).toEqual([]);
      const audits = await args.ctx.db
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.entityId, s.actor.id));
      expect(audits).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ action: 'auth.session_revoked' }),
        ]),
      );
      expect((await history(args, s.vacancyId)).events).toHaveLength(1);
    });
  });

  it.each(['deletedBy', 'deleteReason'] as const)(
    'refuses a matching key whose tombstone no longer has original $0',
    async (field) => {
      await fixture.run(async (args) => {
        const s = await deleted(args);
        await args.ctx.db
          .update(schema.vacancy)
          .set(
            field === 'deletedBy'
              ? { deletedBy: args.user.id }
              : { deleteReason: 'other' },
          )
          .where(eq(schema.vacancy.id, s.vacancyId));
        await expect(
          deleteVacancy(s.ctx, s.vacancyId, s.body, s.key),
        ).rejects.toMatchObject({ status: 404 });
      });
    },
  );

  it('refuses a stored claim naming a different resource', async () => {
    await fixture.run(async (args) => {
      const s = await deleted(args);
      await args.ctx.db
        .update(schema.idempotencyKey)
        .set({ resourceId: randomUUID() })
        .where(eq(schema.idempotencyKey.userId, s.actor.id));
      await expect(
        deleteVacancy(s.ctx, s.vacancyId, s.body, s.key),
      ).rejects.toMatchObject({ status: 404 });
    });
  });

  it('does not expose the tombstone through a new key or another actor', async () => {
    await fixture.run(async (args) => {
      const s = await deleted(args);
      const before = await history(args, s.vacancyId);
      await expect(
        deleteVacancy(s.ctx, s.vacancyId, s.body, randomUUID()),
      ).rejects.toMatchObject({ status: 404 });
      const stranger = await addUser(args, 'HEAD_RECRUITER', s.verticalId);
      const auth = await loadAuthContext(
        args.ctx.db,
        stranger.identity,
        args.ctx.clock,
      );
      await expect(
        deleteVacancy(
          { ...s.ctx, auth, identity: stranger.identity },
          s.vacancyId,
          s.body,
          s.key,
        ),
      ).rejects.toMatchObject({ status: 404 });
      expect(await history(args, s.vacancyId)).toEqual(before);
    });
  });
});
