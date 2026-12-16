import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadAuthContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { createApplication } from '../../server/services/application-create';
import {
  getCandidateCard,
  getCandidateHistory,
} from '../../server/services/candidate-card';
import {
  readCandidateTransferOptions,
  transferCandidate,
} from '../../server/services/candidate-transfer';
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

const REASON = 'Кандидат переходить до Крипто,\nде є відповідна вакансія';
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

async function addApplication(
  args: Args,
  candidateId: string,
  stage: Stage,
  teamLeadId?: string,
) {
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
      teamLeadId,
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
    teamLeadId,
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
        eq(schema.entityEvent.type, 'candidate.vertical_transferred'),
      ),
    );

const auditsOf = (args: Args, id: string) =>
  args.ctx.db
    .select()
    .from(schema.auditLog)
    .where(
      and(
        eq(schema.auditLog.candidateId, id),
        eq(schema.auditLog.action, 'candidate.vertical_transferred'),
      ),
    );

async function addVertical(args: Args) {
  const id = randomUUID();
  await args.ctx.db
    .insert(schema.vertical)
    .values({ id, name: `Вертикаль ${id}` });
  return id;
}

const body = (
  toVerticalId: string,
  newOwnerId: string,
  expectedVersion = 1,
) => ({ expectedVersion, toVerticalId, newOwnerId, reason: REASON });

async function target(args: Args, role: Role = 'RECRUITER') {
  const verticalId = await addVertical(args);
  const owner = await addUser(args, role, verticalId);
  return { verticalId, owner };
}

const transfersOf = (args: Args, id: string) =>
  args.ctx.db
    .select()
    .from(schema.candidateVerticalTransfer)
    .where(eq(schema.candidateVerticalTransfer.candidateId, id));

describe('transfer a candidate to another vertical [STORY-CAND-06-1, D50, D144, D148]', () => {
  it.each([
    ['HEAD_RECRUITER', 'aal1'],
    ['ADMIN', 'aal2'],
    ['HEAD_HR', 'aal1'],
  ] as const)('lets %s (%s) transfer', async (role, aal) => {
    await fixture.run(async (args) => {
      const actor = await addUser(args, role, args.user.verticalId, aal);
      const to = await target(args);
      const id = await addCandidate(args);
      await addApplication(args, id, 'REJECTED');
      const before = await rowOf(args, id);
      await expect(
        transferCandidate(
          await as(args, actor),
          id,
          body(to.verticalId, to.owner.id),
          randomUUID(),
        ),
      ).resolves.toEqual({ id, verticalId: to.verticalId });
      const after = await rowOf(args, id);
      expect(after).toMatchObject({
        verticalId: to.verticalId,
        ownerId: to.owner.id,
        version: 2,
        sourcerId: before.sourcerId,
        searchName: before.searchName,
        tags: before.tags,
        deletedAt: null,
      });
      const [event] = await eventsOf(args, id);
      expect(event).toMatchObject({
        actorId: actor.id,
        verticalId: to.verticalId,
        subjectType: 'candidate',
        payload: {
          v: 1,
          fromVerticalId: before.verticalId,
          toVerticalId: to.verticalId,
          newOwnerId: to.owner.id,
        },
      });
      const [pii] = await args.ctx.db
        .select()
        .from(schema.entityEventPii)
        .where(eq(schema.entityEventPii.eventId, event!.id));
      expect(pii!.data).toEqual({ reason: REASON });
      expect(await transfersOf(args, id)).toMatchObject([
        {
          fromVerticalId: before.verticalId,
          toVerticalId: to.verticalId,
          transferredBy: actor.id,
          eventId: event!.id,
        },
      ]);
      const [audit] = await auditsOf(args, id);
      expect(audit).toMatchObject({
        entityType: 'candidate',
        entityId: id,
        before: { verticalId: before.verticalId, version: 1 },
        after: {
          verticalId: to.verticalId,
          ownerId: to.owner.id,
          version: 2,
          reason: REASON,
        },
      });
    });
  });

  it.each([
    ['RECRUITER', 'aal1', 403, 'FORBIDDEN'],
    ['HR', 'aal1', 403, 'FORBIDDEN'],
    ['TEAM_LEAD', 'aal1', 403, 'FORBIDDEN'],
    ['ADMIN', 'aal1', 401, 'MFA_REQUIRED'],
    ['FINANCE', 'aal2', 404, 'NOT_FOUND'],
  ] as const)(
    'refuses %s (%s) with %i and writes nothing',
    async (role, aal, status, code) => {
      await fixture.run(async (args) => {
        const actor = await addUser(args, role, args.user.verticalId, aal);
        const to = await target(args);
        const id = await addCandidate(args);
        await addApplication(args, id, 'REJECTED');
        await expect(
          (async () =>
            transferCandidate(
              await as(args, actor),
              id,
              body(to.verticalId, to.owner.id),
              randomUUID(),
            ))(),
        ).rejects.toMatchObject({ status, code });
        expect(await rowOf(args, id)).toMatchObject({
          verticalId: args.user.verticalId,
          version: 1,
        });
        expect(await eventsOf(args, id)).toHaveLength(0);
        expect(await auditsOf(args, id)).toHaveLength(0);
        expect(await transfersOf(args, id)).toHaveLength(0);
      });
    },
  );

  it('answers 404 to the Head Recruiter of the target vertical only and to a Head HR before Polygraph', async () => {
    await fixture.run(async (args) => {
      const to = await target(args, 'HEAD_RECRUITER');
      const id = await addCandidate(args);
      await addApplication(args, id, 'REJECTED');
      await expect(
        transferCandidate(
          await as(args, to.owner),
          id,
          body(to.verticalId, to.owner.id),
          randomUUID(),
        ),
      ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });

      const hr = await addUser(args, 'HEAD_HR', args.user.verticalId);
      const pool = await addCandidate(args);
      const early = await addCandidate(args);
      await addApplication(args, early, 'NEW');
      for (const hidden of [pool, early])
        await expect(
          transferCandidate(
            await as(args, hr),
            hidden,
            body(to.verticalId, to.owner.id),
            randomUUID(),
          ),
        ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
      expect((await rowOf(args, id)).verticalId).toBe(args.user.verticalId);
      expect(await transfersOf(args, pool)).toHaveLength(0);
    });
  });

  it('refuses an active application, a stale version, the same vertical, an unknown vertical and an owner outside the target', async () => {
    await fixture.run(async (args) => {
      const head = await addUser(args, 'HEAD_RECRUITER', args.user.verticalId);
      const ctx = await as(args, head);
      const to = await target(args);
      const outsider = await addUser(args, 'RECRUITER', args.user.verticalId);
      const inactive = await addUser(args, 'RECRUITER', to.verticalId);
      await args.ctx.db
        .update(schema.appUser)
        .set({ isActive: false, deactivatedAt: args.ctx.clock.now() })
        .where(eq(schema.appUser.id, inactive.id));
      const busy = await addCandidate(args);
      await addApplication(args, busy, 'NEW');
      await expect(
        transferCandidate(
          ctx,
          busy,
          body(to.verticalId, to.owner.id),
          randomUUID(),
        ),
      ).rejects.toMatchObject({
        status: 409,
        code: 'CANDIDATE_HAS_ACTIVE_APPLICATIONS',
      });

      const id = await addCandidate(args);
      const refusals: [unknown, number, string][] = [
        [body(to.verticalId, to.owner.id, 9), 409, 'STALE_STATE'],
        [body(args.user.verticalId, to.owner.id), 400, 'VALIDATION_FAILED'],
        [body(randomUUID(), to.owner.id), 400, 'VALIDATION_FAILED'],
        [body(to.verticalId, outsider.id), 400, 'OWNER_NOT_ELIGIBLE'],
        [body(to.verticalId, inactive.id), 400, 'OWNER_NOT_ELIGIBLE'],
        [body(to.verticalId, randomUUID()), 400, 'OWNER_NOT_ELIGIBLE'],
      ];
      for (const [input, status, code] of refusals)
        await expect(
          transferCandidate(
            ctx,
            id,
            input as ReturnType<typeof body>,
            randomUUID(),
          ),
        ).rejects.toMatchObject({ status, code });
      expect(await rowOf(args, id)).toMatchObject({
        verticalId: args.user.verticalId,
        version: 1,
      });
      expect(await transfersOf(args, id)).toHaveLength(0);
    });
  });

  it('moves the card to the new vertical, hides it from the old one and keeps the closed application', async () => {
    await fixture.run(async (args) => {
      const head = await addUser(args, 'HEAD_RECRUITER', args.user.verticalId);
      const to = await target(args, 'HEAD_RECRUITER');
      const id = await addCandidate(args);
      await addApplication(args, id, 'REJECTED');
      await getCandidateCard(await as(args, head), id);
      await transferCandidate(
        await as(args, head),
        id,
        body(to.verticalId, to.owner.id),
        randomUUID(),
      );
      await expect(
        getCandidateCard(await as(args, head), id),
      ).rejects.toMatchObject({ status: 404 });
      await expect(
        getCandidateHistory(await as(args, head), id, { filter: 'all' }),
      ).rejects.toMatchObject({ status: 404 });
      const card = await getCandidateCard(await as(args, to.owner), id);
      expect(card).toMatchObject({ id, version: 2 });
      expect(card.applications).toEqual([]);
      const history = await getCandidateHistory(await as(args, to.owner), id, {
        filter: 'all',
      });
      expect(history.items.map((item) => item.type)).toContain(
        'candidate.vertical_transferred',
      );
      await expect(
        transferCandidate(
          await as(args, head),
          id,
          body(args.user.verticalId, args.user.id, 2),
          randomUUID(),
        ),
      ).rejects.toMatchObject({ status: 404 });
      await expect(
        createApplication(
          await as(args, head),
          { candidateId: id, vacancyId: randomUUID() },
          randomUUID(),
        ),
      ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    });
  });

  it('replays one key without a second write, refuses another body and checks the current rights again', async () => {
    await fixture.run(async (args) => {
      const head = await addUser(args, 'HEAD_RECRUITER', args.user.verticalId);
      const to = await target(args);
      const id = await addCandidate(args);
      const ctx = await as(args, head);
      const key = randomUUID();
      const input = body(to.verticalId, to.owner.id);
      await transferCandidate(ctx, id, input, key);
      await expect(transferCandidate(ctx, id, input, key)).resolves.toEqual({
        id,
        verticalId: to.verticalId,
      });
      expect(await eventsOf(args, id)).toHaveLength(1);
      expect(await auditsOf(args, id)).toHaveLength(1);
      expect(await transfersOf(args, id)).toHaveLength(1);
      await expect(
        transferCandidate(ctx, id, { ...input, expectedVersion: 2 }, key),
      ).rejects.toMatchObject({ status: 409, code: 'IDEMPOTENCY_KEY_REUSED' });
      await args.ctx.db
        .update(schema.userRole)
        .set({ role: 'RECRUITER' })
        .where(eq(schema.userRole.userId, head.id));
      await expect(
        transferCandidate(ctx, id, input, key),
      ).rejects.toMatchObject({ status: 403 });
    });
  });
});

describe('transfer options and the card flag [STORY-CAND-06-1, SEC-ADR-021 N-11]', () => {
  it.each([
    ['HEAD_RECRUITER', 'aal1'],
    ['ADMIN', 'aal2'],
    ['HEAD_HR', 'aal1'],
  ] as const)(
    'gives %s (%s) the flag and the other verticals with their eligible owners only',
    async (role, aal) => {
      await fixture.run(async (args) => {
        const actor = await addUser(args, role, args.user.verticalId, aal);
        const to = await target(args);
        const head = await addUser(args, 'HEAD_RECRUITER', to.verticalId);
        await addUser(args, 'HR', to.verticalId);
        await addUser(args, 'TEAM_LEAD', to.verticalId);
        const inactive = await addUser(args, 'RECRUITER', to.verticalId);
        await args.ctx.db
          .update(schema.appUser)
          .set({ activatedAt: null })
          .where(eq(schema.appUser.id, inactive.id));
        const id = await addCandidate(args);
        await addApplication(args, id, 'REJECTED');
        const ctx = await as(args, actor);
        expect((await getCandidateCard(ctx, id)).canTransfer).toBe(true);
        const { verticals } = await readCandidateTransferOptions(ctx, id);
        expect(verticals.map((item) => item.id)).not.toContain(
          args.user.verticalId,
        );
        const offered = verticals.find((item) => item.id === to.verticalId)!;
        expect(offered.owners.map((owner) => owner.id).sort()).toEqual(
          [to.owner.id, head.id].sort(),
        );
        expect(Object.keys(offered.owners[0]!).sort()).toEqual([
          'fullName',
          'id',
        ]);
      });
    },
  );

  it.each(['RECRUITER', 'HR'] as const)(
    'gives %s no flag and answers 403',
    async (role) => {
      await fixture.run(async (args) => {
        const actor = await addUser(args, role, args.user.verticalId);
        const id = await addCandidate(args, {
          sourcerId: actor.id,
          ownerId: actor.id,
          createdBy: actor.id,
        });
        await addApplication(args, id, 'REJECTED');
        const ctx = await as(args, actor);
        if (role === 'RECRUITER')
          expect((await getCandidateCard(ctx, id)).canTransfer).toBe(false);
        await expect(
          readCandidateTransferOptions(ctx, id),
        ).rejects.toMatchObject({ status: 403 });
      });
    },
  );

  it('answers 404 to a Head Recruiter of another vertical and to Head HR before Polygraph, and MFA_REQUIRED to Admin at aal1', async () => {
    await fixture.run(async (args) => {
      const to = await target(args);
      const stranger = await addUser(args, 'HEAD_RECRUITER', to.verticalId);
      const headHr = await addUser(args, 'HEAD_HR', args.user.verticalId);
      const lowAdmin = await addUser(args, 'ADMIN', args.user.verticalId);
      const id = await addCandidate(args);
      await expect(
        readCandidateTransferOptions(await as(args, stranger), id),
      ).rejects.toMatchObject({ status: 404 });
      await expect(
        readCandidateTransferOptions(await as(args, headHr), id),
      ).rejects.toMatchObject({ status: 404 });
      await expect(
        readCandidateTransferOptions(await as(args, lowAdmin), id),
      ).rejects.toMatchObject({ status: 401, code: 'MFA_REQUIRED' });
    });
  });

  it('gives no flag to the Team Lead who reads the card, and refuses the options', async () => {
    await fixture.run(async (args) => {
      const lead = await addUser(args, 'TEAM_LEAD', args.user.verticalId);
      const id = await addCandidate(args);
      await addApplication(args, id, 'REJECTED', lead.id);
      const ctx = await as(args, lead);
      expect((await getCandidateCard(ctx, id)).canTransfer).toBe(false);
      await expect(readCandidateTransferOptions(ctx, id)).rejects.toMatchObject(
        { status: 403 },
      );
    });
  });

  it.each(['TEAM_LEAD', 'FINANCE'] as const)(
    'answers %s without a submitted candidate 404 on the card, so there is no flag',
    async (role) => {
      await fixture.run(async (args) => {
        const actor = await addUser(args, role, args.user.verticalId);
        const id = await addCandidate(args);
        const ctx = await as(args, actor);
        await expect(getCandidateCard(ctx, id)).rejects.toMatchObject({
          status: 404,
        });
      });
    },
  );

  it('gives Admin at aal1 no card and so no flag', async () => {
    await fixture.run(async (args) => {
      const actor = await addUser(args, 'ADMIN', args.user.verticalId);
      const id = await addCandidate(args);
      await expect(
        getCandidateCard(await as(args, actor), id),
      ).rejects.toMatchObject({ status: 401, code: 'MFA_REQUIRED' });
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

const verticalOf = async (id: string) =>
  (
    await adminDb
      .select({ verticalId: schema.candidate.verticalId })
      .from(schema.candidate)
      .where(eq(schema.candidate.id, id))
  )[0]!.verticalId;

describe('transfer a candidate on separate connections [STORY-CAND-06-1, ADR-021 write order]', () => {
  const raceWithLock = createLockRace(admin, runtime);

  it('waits for an add-to-vacancy that holds the candidate and then answers 409', async () => {
    const world = await committedWorld();
    const other = await committedWorld();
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
        () =>
          transferCandidate(
            ctx,
            candidateId,
            body(other.verticalId, other.recruiterId),
            randomUUID(),
          ),
        'for no key update',
      ),
    ).rejects.toMatchObject({
      status: 409,
      code: 'CANDIDATE_HAS_ACTIVE_APPLICATIONS',
    });
    expect(await verticalOf(candidateId)).toBe(world.verticalId);
  });

  it('lets exactly one of transfer and add-to-vacancy win', async () => {
    const world = await committedWorld();
    const other = await committedWorld();
    const vacancyId = await world.addVacancy();
    const ctx = await headContext(world);
    for (let round = 0; round < 8; round++) {
      const candidateId = await world.addCandidate();
      const move = () =>
        transferCandidate(
          ctx,
          candidateId,
          body(other.verticalId, other.recruiterId),
          randomUUID(),
        );
      const add = () =>
        createApplication(
          contextFor(world.recruiterId, world.verticalId),
          { candidateId, vacancyId },
          randomUUID(),
        );
      const results = await Promise.allSettled(
        round % 2 === 0 ? [move(), add()] : [add(), move()],
      );
      expect(
        results.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      const moved = (await verticalOf(candidateId)) === other.verticalId;
      expect(await applicationsOf(candidateId)).toHaveLength(moved ? 0 : 1);
    }
  });

  it('lets exactly one of two concurrent transfers win', async () => {
    const world = await committedWorld();
    const first = await committedWorld();
    const second = await committedWorld();
    const ctx = await headContext(world);
    for (let round = 0; round < 4; round++) {
      const candidateId = await world.addCandidate();
      const results = await Promise.allSettled(
        [first, second].map((to) =>
          transferCandidate(
            ctx,
            candidateId,
            body(to.verticalId, to.recruiterId),
            randomUUID(),
          ),
        ),
      );
      expect(
        results.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      const transfers = await adminDb
        .select()
        .from(schema.candidateVerticalTransfer)
        .where(eq(schema.candidateVerticalTransfer.candidateId, candidateId));
      expect(transfers).toHaveLength(1);
    }
  });
});
