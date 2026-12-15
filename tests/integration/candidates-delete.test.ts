import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createCandidateSchema } from '../../lib/schemas/candidate-create';
import { candidateListQuerySchema } from '../../lib/schemas/candidate';
import { loadAuthContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { createApplication } from '../../server/services/application-create';
import { listOpenApplicationsOfUser } from '../../server/services/application-reassign';
import {
  getCandidateCard,
  getCandidateHistory,
} from '../../server/services/candidate-card';
import { listCandidatePage } from '../../server/services/candidate';
import { createCandidate } from '../../server/services/candidate-create';
import { deleteCandidate } from '../../server/services/candidate-delete';
import { mergeCandidates } from '../../server/services/candidate-merge';
import { searchEverywhere } from '../../server/services/global-search';
import { listVacancyApplicationPage } from '../../server/services/vacancy-application';
import { createAuthFixture } from '../support/auth-fixture';
import { FakeAuthServer } from '../support/auth-fakes';
import {
  admin,
  adminDb,
  applicationsOf,
  clock,
  closeCommitted,
  committedWorld,
  contextFor,
  runtime,
  runtimeDb,
} from '../support/committed-world';
import { createLockRace } from '../support/lock-race';
import { connectTestDatabase, testDatabaseUrls } from './database';
import { startJwksFixture } from '../unit/auth/jwks-fixture';

let jwks: Awaited<ReturnType<typeof startJwksFixture>>;
let fixture: ReturnType<typeof createAuthFixture>;
const providerSql = connectTestDatabase(testDatabaseUrls().migration);
beforeAll(async () => {
  jwks = await startJwksFixture();
  fixture = createAuthFixture(jwks);
});
afterAll(async () => {
  await Promise.all([
    jwks.stop(),
    fixture.close(),
    closeCommitted(),
    providerSql.end(),
  ]);
});

type Args = Parameters<
  Parameters<ReturnType<typeof createAuthFixture>['run']>[0]
>[0];
type Role =
  | 'ADMIN'
  | 'HEAD_RECRUITER'
  | 'RECRUITER'
  | 'HEAD_HR'
  | 'HR'
  | 'TEAM_LEAD'
  | 'FINANCE';
type Stage = (typeof schema.applicationStages)[number];

const REASON = 'Помилковий запис,\nдубль з імпорту';
const GLOBAL_ROLES: readonly Role[] = ['ADMIN', 'FINANCE'];

async function addUser(
  args: Args,
  role: Role,
  verticalId: string,
  aal: 'aal1' | 'aal2' = 'aal1',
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
  await args.ctx.db.insert(schema.userRole).values({
    userId: id,
    role,
    verticalId: GLOBAL_ROLES.includes(role) ? null : verticalId,
  });
  await args.ctx.db.insert(schema.userSession).values({
    userId: id,
    sessionId: session.sessionId,
    method: 'MAGIC_LINK',
    startedAt: now,
    lastSeenAt: now,
    ...(aal === 'aal2' ? { mfaVerifiedAt: now } : {}),
  });
  return { id, authUserId, sessionId: session.sessionId, aal };
}

type User = Awaited<ReturnType<typeof addUser>>;

async function as(args: Args, user: User) {
  const identity = {
    authUserId: user.authUserId,
    sessionId: user.sessionId,
    aal: user.aal,
  };
  return {
    ...args.ctx,
    identity,
    auth: await loadAuthContext(args.ctx.db, identity, args.ctx.clock),
  };
}

async function addCandidate(
  args: Args,
  values: Partial<typeof schema.candidate.$inferInsert> = {},
) {
  const id = randomUUID();
  const now = args.ctx.clock.now();
  await args.ctx.db.insert(schema.candidate).values({
    id,
    verticalId: args.user.verticalId,
    fullName: 'Зенон Видалений',
    searchName: 'зенон видалений',
    sourcerId: args.user.id,
    ownerId: args.user.id,
    sourcerSince: now,
    lastActivityAt: now,
    createdBy: args.user.id,
    ...values,
  });
  return id;
}

async function addApplication(args: Args, candidateId: string, stage: Stage) {
  const now = args.ctx.clock.now();
  const [position] = await args.ctx.db
    .insert(schema.position)
    .values({
      verticalId: args.user.verticalId,
      name: `Позиція ${randomUUID()}`,
      nameKey: randomUUID(),
      createdBy: args.user.id,
    })
    .returning({ id: schema.position.id });
  const [vacancy] = await args.ctx.db
    .insert(schema.vacancy)
    .values({
      verticalId: args.user.verticalId,
      positionId: position!.id,
      title: 'Медіабаєр',
      status: 'OPEN',
      openedAt: now,
      createdBy: args.user.id,
      recruiterInitiated: true,
    })
    .returning({ id: schema.vacancy.id });
  const closed = stage === 'REJECTED';
  await args.ctx.db.insert(schema.application).values({
    candidateId,
    vacancyId: vacancy!.id,
    verticalId: args.user.verticalId,
    positionId: position!.id,
    stage,
    maxStageReached: stage === 'NEW' ? 1 : 5,
    ownerId: args.user.id,
    sourcerId: args.user.id,
    sourceType: 'DIRECT',
    stageEnteredAt: now,
    lastActivityAt: now,
    ...(closed
      ? { closedAt: now, closedBy: args.user.id, closedReasonCode: 'OTHER' }
      : {}),
  });
  await args.ctx.db
    .insert(schema.vacancyStageCount)
    .values({ vacancyId: vacancy!.id, stage, count: 1 });
  return vacancy!.id;
}

const rowOf = async (args: Args, id: string) =>
  (
    await args.ctx.db
      .select()
      .from(schema.candidate)
      .where(eq(schema.candidate.id, id))
  )[0]!;

const eventsOf = (args: Args, id: string) =>
  args.ctx.db
    .select()
    .from(schema.entityEvent)
    .where(
      and(
        eq(schema.entityEvent.candidateId, id),
        eq(schema.entityEvent.type, 'candidate.deleted'),
      ),
    );

const auditsOf = (args: Args, id: string) =>
  args.ctx.db
    .select()
    .from(schema.auditLog)
    .where(
      and(
        eq(schema.auditLog.candidateId, id),
        eq(schema.auditLog.action, 'candidate.deleted'),
      ),
    );

const input = (expectedVersion = 1) => ({ expectedVersion, reason: REASON });

describe('delete a candidate [STORY-CAND-DEL-1, D65, D144, D158]', () => {
  it.each([
    ['HEAD_RECRUITER', 'aal1'],
    ['ADMIN', 'aal2'],
  ] as const)('lets %s (%s) delete', async (role, aal) => {
    await fixture.run(async (args) => {
      const actor = await addUser(args, role, args.user.verticalId, aal);
      const id = await addCandidate(args);
      await expect(
        deleteCandidate(await as(args, actor), id, input(), randomUUID()),
      ).resolves.toEqual({ id });
      expect(await rowOf(args, id)).toMatchObject({
        deletedBy: actor.id,
        deleteReason: REASON,
        version: 2,
        mergedIntoId: null,
      });
    });
  });

  it.each([
    ['RECRUITER', 'aal1', 403, 'FORBIDDEN'],
    ['HEAD_HR', 'aal1', 403, 'FORBIDDEN'],
    ['HR', 'aal1', 403, 'FORBIDDEN'],
    ['ADMIN', 'aal1', 401, 'MFA_REQUIRED'],
    ['FINANCE', 'aal2', 404, 'NOT_FOUND'],
  ] as const)(
    'refuses %s (%s) with %i and writes nothing',
    async (role, aal, status, code) => {
      await fixture.run(async (args) => {
        const actor = await addUser(args, role, args.user.verticalId, aal);
        const id = await addCandidate(args);
        await addApplication(args, id, 'REJECTED');
        await expect(
          (async () =>
            deleteCandidate(
              await as(args, actor),
              id,
              input(),
              randomUUID(),
            ))(),
        ).rejects.toMatchObject({ status, code });
        expect((await rowOf(args, id)).deletedAt).toBeNull();
        expect(await eventsOf(args, id)).toHaveLength(0);
        expect(await auditsOf(args, id)).toHaveLength(0);
      });
    },
  );

  it('answers 404 to the Head Recruiter of another vertical', async () => {
    await fixture.run(async (args) => {
      const other = randomUUID();
      await args.ctx.db
        .insert(schema.vertical)
        .values({ id: other, name: `Вертикаль ${other}` });
      const actor = await addUser(args, 'HEAD_RECRUITER', other);
      const id = await addCandidate(args);
      await expect(
        deleteCandidate(await as(args, actor), id, input(), randomUUID()),
      ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
      expect((await rowOf(args, id)).deletedAt).toBeNull();
    });
  });

  it('refuses a stale version and an active application, and allows closed ones with their counters kept', async () => {
    await fixture.run(async (args) => {
      const head = await addUser(args, 'HEAD_RECRUITER', args.user.verticalId);
      const busy = await addCandidate(args);
      await addApplication(args, busy, 'NEW');
      const ctx = await as(args, head);
      await expect(
        deleteCandidate(ctx, busy, input(), randomUUID()),
      ).rejects.toMatchObject({
        status: 409,
        code: 'CANDIDATE_HAS_ACTIVE_APPLICATIONS',
      });
      const closed = await addCandidate(args);
      const vacancyId = await addApplication(args, closed, 'REJECTED');
      await expect(
        deleteCandidate(ctx, closed, input(7), randomUUID()),
      ).rejects.toMatchObject({ status: 409, code: 'STALE_STATE' });
      expect((await rowOf(args, closed)).deletedAt).toBeNull();
      const rows = async () =>
        (
          await listVacancyApplicationPage(ctx, vacancyId, { state: 'closed' })
        ).items.map((item) => item.candidate);
      expect(await rows()).toEqual([
        {
          id: closed,
          number: expect.any(String) as string,
          fullName: 'Зенон Видалений',
        },
      ]);
      await deleteCandidate(ctx, closed, input(), randomUUID());
      const openWork = await listOpenApplicationsOfUser(ctx, args.user.id, {});
      expect(openWork.items.map((item) => item.candidateId)).toEqual([busy]);
      expect(await rows()).toEqual([
        { id: null, number: expect.any(String) as string, fullName: null },
      ]);
      const counts = await args.ctx.db
        .select()
        .from(schema.vacancyStageCount)
        .where(eq(schema.vacancyStageCount.vacancyId, vacancyId));
      expect(counts).toMatchObject([{ stage: 'REJECTED', count: 1 }]);
    });
  });

  it('hides the record everywhere, keeps the reason only in the purgeable places and frees the email', async () => {
    await fixture.run(async (args) => {
      const head = await addUser(args, 'HEAD_RECRUITER', args.user.verticalId);
      const email = `${randomUUID()}@fixture.test`;
      const id = await addCandidate(args, {
        email,
        emailNormalized: email,
      });
      const ctx = await as(args, head);
      const query = candidateListQuerySchema.parse({});
      expect(
        (await listCandidatePage(ctx, query)).items.map((item) => item.id),
      ).toContain(id);
      await deleteCandidate(ctx, id, input(), randomUUID());

      await expect(getCandidateCard(ctx, id)).rejects.toMatchObject({
        status: 404,
      });
      await expect(
        getCandidateHistory(ctx, id, { filter: 'all' }),
      ).rejects.toMatchObject({ status: 404 });
      expect(
        (await listCandidatePage(ctx, query)).items.map((item) => item.id),
      ).not.toContain(id);
      expect(
        JSON.stringify(await searchEverywhere(ctx, { q: 'Зенон Видалений' })),
      ).not.toContain(id);
      await expect(
        deleteCandidate(ctx, id, input(2), randomUUID()),
      ).rejects.toMatchObject({ status: 404 });
      await expect(
        createApplication(
          ctx,
          { candidateId: id, vacancyId: randomUUID() },
          randomUUID(),
        ),
      ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });

      const [event] = await eventsOf(args, id);
      expect(event).toMatchObject({ actorId: head.id, payload: { v: 1 } });
      const [pii] = await args.ctx.db
        .select()
        .from(schema.entityEventPii)
        .where(eq(schema.entityEventPii.eventId, event!.id));
      expect(pii!.data).toEqual({ reason: REASON });
      const [audit] = await auditsOf(args, id);
      expect(audit).toMatchObject({
        entityType: 'candidate',
        entityId: id,
        after: { deleted: true, reason: REASON, version: 2 },
        details: null,
      });

      const created = await createCandidate(
        ctx,
        createCandidateSchema.parse({
          verticalId: args.user.verticalId,
          fullName: 'Зенон Новий',
          email,
        }),
        randomUUID(),
      );
      expect(created.id).not.toBe(id);
    });
  });

  it('replays one key without a second write, refuses another body and checks the current rights again', async () => {
    await fixture.run(async (args) => {
      const head = await addUser(args, 'HEAD_RECRUITER', args.user.verticalId);
      const id = await addCandidate(args);
      const ctx = await as(args, head);
      const key = randomUUID();
      await deleteCandidate(ctx, id, input(), key);
      await expect(deleteCandidate(ctx, id, input(), key)).resolves.toEqual({
        id,
      });
      expect(await eventsOf(args, id)).toHaveLength(1);
      expect(await auditsOf(args, id)).toHaveLength(1);
      await expect(
        deleteCandidate(ctx, id, input(2), key),
      ).rejects.toMatchObject({ status: 409, code: 'IDEMPOTENCY_KEY_REUSED' });
      await args.ctx.db
        .update(schema.userRole)
        .set({ role: 'RECRUITER' })
        .where(eq(schema.userRole.userId, head.id));
      await expect(
        deleteCandidate(ctx, id, input(), key),
      ).rejects.toMatchObject({ status: 403 });
    });
  });
});

async function headContext(world: Awaited<ReturnType<typeof committedWorld>>) {
  const provider = new FakeAuthServer(jwks, providerSql, clock.now);
  const [user] = await adminDb
    .select({ authUserId: schema.appUser.authUserId })
    .from(schema.appUser)
    .where(eq(schema.appUser.id, world.headId));
  const session = await provider.issueSession(user!.authUserId!);
  await adminDb.insert(schema.userSession).values({
    userId: world.headId,
    sessionId: session.sessionId,
    method: 'MAGIC_LINK',
    startedAt: clock.now(),
    lastSeenAt: clock.now(),
  });
  const identity = {
    authUserId: user!.authUserId!,
    sessionId: session.sessionId,
    aal: 'aal1',
  } as const;
  return {
    ...contextFor(world.headId, world.verticalId, runtimeDb, 'HEAD_RECRUITER'),
    identity,
    auth: await loadAuthContext(runtimeDb, identity, clock),
  };
}

const deletedAtOf = async (id: string) =>
  (
    await adminDb
      .select({ deletedAt: schema.candidate.deletedAt })
      .from(schema.candidate)
      .where(eq(schema.candidate.id, id))
  )[0]!.deletedAt;

describe('delete a candidate on separate connections [STORY-CAND-DEL-1, ADR-021 write order]', () => {
  const raceWithLock = createLockRace(admin, runtime);

  it('waits for an add-to-vacancy that holds the candidate and then answers 409', async () => {
    const world = await committedWorld();
    const vacancyId = await world.addVacancy();
    const candidateId = await world.addCandidate();
    const ctx = await headContext(world);
    await expect(
      raceWithLock(
        (tx) =>
          tx`select 1 from app.candidate where id = ${candidateId} for no key update`,
        async (tx) => {
          await tx`insert into app.application (candidate_id, vacancy_id, vertical_id, position_id, owner_id, sourcer_id, source_type, stage_entered_at, last_activity_at, created_by)
            values (${candidateId}, ${vacancyId}, ${world.verticalId}, ${world.positionId}, ${world.recruiterId}, ${world.recruiterId}, 'DIRECT', now(), now(), ${world.recruiterId})`;
        },
        () => deleteCandidate(ctx, candidateId, input(), randomUUID()),
        'for no key update',
      ),
    ).rejects.toMatchObject({
      status: 409,
      code: 'CANDIDATE_HAS_ACTIVE_APPLICATIONS',
    });
    expect(await deletedAtOf(candidateId)).toBeNull();
  });

  it('lets exactly one of delete and add-to-vacancy win', async () => {
    const world = await committedWorld();
    const vacancyId = await world.addVacancy();
    const ctx = await headContext(world);
    for (let round = 0; round < 8; round++) {
      const candidateId = await world.addCandidate();
      const remove = () =>
        deleteCandidate(ctx, candidateId, input(), randomUUID());
      const add = () =>
        createApplication(
          contextFor(world.recruiterId, world.verticalId),
          { candidateId, vacancyId },
          randomUUID(),
        );
      const results = await Promise.allSettled(
        round % 2 === 0 ? [remove(), add()] : [add(), remove()],
      );
      expect(
        results.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      const deleted = (await deletedAtOf(candidateId)) !== null;
      expect(await applicationsOf(candidateId)).toHaveLength(deleted ? 0 : 1);
    }
  });

  it('lets exactly one of delete and merge win and never deadlocks', async () => {
    const world = await committedWorld();
    const ctx = await headContext(world);
    for (let round = 0; round < 8; round++) {
      const older = await world.addCandidate();
      const newer = await world.addCandidate();
      await adminDb
        .update(schema.candidate)
        .set({ createdAt: new Date('2026-10-01T00:00:00Z') })
        .where(eq(schema.candidate.id, older));
      const target = round % 2 === 0 ? newer : older;
      const remove = () => deleteCandidate(ctx, target, input(), randomUUID());
      const merge = () =>
        mergeCandidates(
          contextFor(
            world.headId,
            world.verticalId,
            runtimeDb,
            'HEAD_RECRUITER',
          ),
          newer,
          {
            intoCandidateId: older,
            expectedVersion: 1,
            intoExpectedVersion: 1,
            reason: 'Дубль',
          },
          randomUUID(),
        );
      const results = await Promise.allSettled(
        round < 4 ? [remove(), merge()] : [merge(), remove()],
      );
      const won = results.filter((result) => result.status === 'fulfilled');
      const lost = results.filter((result) => result.status === 'rejected');
      expect(won).toHaveLength(1);
      expect(
        lost.map((result) => (result.reason as { status: number }).status),
      ).toEqual([expect.toBeOneOf([404, 409])]);
    }
  });
});
