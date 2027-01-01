import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  candidateCardSchema,
  candidateHistoryPageSchema,
  candidateHistoryQuerySchema,
  candidateIdParamsSchema,
} from '../../lib/schemas/candidate-card';
import { mergeCandidatesSchema } from '../../lib/schemas/candidate-merge';
import { loadAuthContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { createRouteFactory } from '../../server/http/define-route';
import { createApiRegistry } from '../../server/http/openapi';
import {
  getCandidateHistory,
  readCandidateCard,
} from '../../server/services/candidate-card';
import {
  completeUpload,
  createUploadIntent,
} from '../../server/services/candidate-file';
import { mergeCandidates } from '../../server/services/candidate-merge';
import { TEST_APP_URL } from '../support/auth-fakes';
import { createAuthFixture } from '../support/auth-fixture';
import { FakeFileStorage } from '../support/file-storage-fake';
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
type Stage = (typeof schema.applicationStages)[number];

const REASON = 'Той самий кандидат,\nдва профілі з різних джерел';
const ACTIVE = [
  'NEW',
  'IN_WORK',
  'SUBMITTED_TO_TL',
  'TL_INTERVIEW',
  'POLYGRAPH',
  'OFFER',
  'PROBATION',
] as const;
const day = (value: string) => new Date(`${value}T08:00:00Z`);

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
      path: '/candidates/{candidateId}/merge',
      operationId: 'mergeCandidates',
      permission: 'candidate.read',
      idempotent: true,
      summary: 'Merge',
      tags: ['Candidates'],
      params: candidateIdParamsSchema,
      body: mergeCandidatesSchema,
      response: candidateCardSchema,
      errors: [400, 401, 403, 404, 409, 429],
    },
    (ctx, { params, body, idempotencyKey }) =>
      mergeCandidates(ctx, params.candidateId, body, idempotencyKey),
  );
  const history = defineRoute(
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
  return {
    merge: (
      candidateId: string,
      body: unknown,
      key: string = randomUUID(),
    ): Promise<Response> =>
      post(
        new Request(`${TEST_APP_URL}/api/v1/candidates/${candidateId}/merge`, {
          method: 'POST',
          headers: {
            origin: TEST_APP_URL,
            'content-type': 'application/json',
            'x-csrf-protection': '1',
            'idempotency-key': key,
          },
          body: JSON.stringify(body),
        }),
        { params: Promise.resolve({ candidateId }) },
      ),
    history: (candidateId: string) =>
      history(
        new Request(`${TEST_APP_URL}/api/v1/candidates/${candidateId}/history`),
        { params: Promise.resolve({ candidateId }) },
      ),
  };
}

async function addUser(
  args: Args,
  role: Role,
  verticalId: string | null,
  options: { aal?: 'aal1' | 'aal2'; extraVerticalId?: string } = {},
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
  if (options.extraVerticalId)
    await args.ctx.db
      .insert(schema.userRole)
      .values({ userId: id, role, verticalId: options.extraVerticalId });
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

async function addVertical(args: Args) {
  const id = randomUUID();
  await args.ctx.db
    .insert(schema.vertical)
    .values({ id, name: `Вертикаль ${id}` });
  return id;
}

async function addCandidate(
  args: Args,
  values: Partial<Omit<typeof schema.candidate.$inferInsert, 'createdAt'>> & {
    createdAt?: Date | SQL;
  } = {},
) {
  const id = values.id ?? randomUUID();
  const sourcerId = values.sourcerId ?? args.user.id;
  await args.ctx.db.insert(schema.candidate).values({
    id,
    verticalId: args.user.verticalId,
    fullName: 'Катерина Бойко',
    searchName: 'катерина бойко',
    ownerId: sourcerId,
    sourcerId,
    sourcerSince: day('2026-10-01'),
    lastActivityAt: day('2026-10-01'),
    createdAt: day('2026-10-01'),
    createdBy: sourcerId,
    ...values,
  });
  return id;
}

async function addPosition(args: Args, verticalId: string, createdBy: string) {
  const [position] = await args.ctx.db
    .insert(schema.position)
    .values({
      verticalId,
      name: `Позиція ${randomUUID()}`,
      nameKey: randomUUID(),
      createdBy,
    })
    .returning({ id: schema.position.id });
  return position!.id;
}

async function addVacancy(
  args: Args,
  verticalId: string,
  positionId: string,
  createdBy: string,
) {
  const [vacancy] = await args.ctx.db
    .insert(schema.vacancy)
    .values({
      verticalId,
      positionId,
      title: `Вакансія ${randomUUID()}`,
      status: 'OPEN',
      openedAt: args.ctx.clock.now(),
      createdBy,
      recruiterInitiated: true,
    })
    .returning({ id: schema.vacancy.id });
  return vacancy!.id;
}

async function addApplication(
  args: Args,
  values: {
    candidateId: string;
    verticalId: string;
    positionId: string;
    vacancyId: string;
    ownerId: string;
    sourcerId: string;
    stage?: Stage;
    deleted?: boolean;
  },
) {
  const stage = values.stage ?? 'NEW';
  const closed = !(ACTIVE as readonly string[]).includes(stage);
  const now = args.ctx.clock.now();
  const [row] = await args.ctx.db
    .insert(schema.application)
    .values({
      candidateId: values.candidateId,
      vacancyId: values.vacancyId,
      verticalId: values.verticalId,
      positionId: values.positionId,
      stage,
      maxStageReached: stage === 'NEW' ? 1 : 2,
      ownerId: values.ownerId,
      sourcerId: values.sourcerId,
      sourceType: 'DIRECT',
      stageEnteredAt: now,
      lastActivityAt: now,
      ...(closed
        ? {
            closedAt: now,
            closedBy: values.ownerId,
            closedReasonCode: stage === 'REJECTED' ? 'OTHER' : null,
          }
        : {}),
      ...(values.deleted
        ? {
            deletedAt: now,
            deletedBy: values.ownerId,
            deleteReason: 'Помилково',
          }
        : {}),
    })
    .returning({ id: schema.application.id });
  return row!.id;
}

async function addFile(
  args: Args,
  candidateId: string,
  verticalId: string,
  uploadedAt: string,
  version: number,
  kind: 'CV' | 'ATTACHMENT' = 'CV',
) {
  const fileId = randomUUID();
  await args.ctx.db.insert(schema.fileObject).values({
    id: fileId,
    bucket: kind === 'CV' ? 'cv' : 'attachment',
    storageKey: `${verticalId}/${fileId}`,
    verticalId,
    ownerType: 'candidate',
    ownerId: candidateId,
    status: 'READY',
    originalFilename: `cv-${version}.pdf`,
    mimeType: 'application/pdf',
    sizeBytes: 1000n,
    etag: 'etag',
    uploadedBy: args.user.id,
    completedAt: day(uploadedAt),
  });
  await args.ctx.db.insert(schema.candidateFile).values({
    candidateId,
    fileObjectId: fileId,
    kind,
    version,
    createdAt: day(uploadedAt),
    createdBy: args.user.id,
  });
  return fileId;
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
        eq(schema.entityEvent.type, 'candidate.merged'),
      ),
    )
    .orderBy(asc(schema.entityEvent.id));

const auditsOf = (args: Args, id: string) =>
  args.ctx.db
    .select()
    .from(schema.auditLog)
    .where(
      and(
        eq(schema.auditLog.candidateId, id),
        eq(schema.auditLog.action, 'candidate.merged'),
      ),
    )
    .orderBy(asc(schema.auditLog.id));

const filesOf = (args: Args, id: string) =>
  args.ctx.db
    .select({
      kind: schema.candidateFile.kind,
      version: schema.candidateFile.version,
      fileObjectId: schema.candidateFile.fileObjectId,
    })
    .from(schema.candidateFile)
    .where(eq(schema.candidateFile.candidateId, id))
    .orderBy(asc(schema.candidateFile.kind), asc(schema.candidateFile.version));

const applicationsOf = (args: Args, id: string) =>
  args.ctx.db
    .select()
    .from(schema.application)
    .where(eq(schema.application.candidateId, id));

const countsOf = (args: Args, vacancyIds: string[]) =>
  args.ctx.db
    .select()
    .from(schema.vacancyStageCount)
    .where(inArray(schema.vacancyStageCount.vacancyId, vacancyIds))
    .orderBy(
      asc(schema.vacancyStageCount.vacancyId),
      asc(schema.vacancyStageCount.stage),
    );

const problem = async (response: Response) =>
  (await response.json()) as { code: string; status: number };

async function addCreatedEvent(args: Args, candidateId: string, at: string) {
  await args.ctx.db.insert(schema.entityEvent).values({
    occurredAt: day(at),
    actorKind: 'SYSTEM',
    type: 'candidate.created',
    subjectType: 'candidate',
    subjectId: candidateId,
    verticalId: args.user.verticalId,
    candidateId,
    payload: { v: 1 },
    requestId: randomUUID(),
  });
}

async function world(args: Args) {
  const verticalId = args.user.verticalId;
  const head = await addUser(args, 'HEAD_RECRUITER', verticalId);
  const second = await addUser(args, 'RECRUITER', verticalId);
  const older = await addCandidate(args, {
    sourcerId: args.user.id,
    createdAt: day('2026-10-01'),
  });
  const newer = await addCandidate(args, {
    sourcerId: second.id,
    createdAt: day('2026-11-15'),
    lastActivityAt: day('2026-11-20'),
  });
  return { verticalId, head, second, older, newer };
}

const body = (intoCandidateId: string, over: Record<string, unknown> = {}) => ({
  intoCandidateId,
  expectedVersion: 1,
  intoExpectedVersion: 1,
  reason: REASON,
  ...over,
});

describe('POST /api/v1/candidates/{candidateId}/merge [STORY-CAND-02-3, CAND-02, D143, D156, D113]', () => {
  it('merges the newer record into the older one: A keeps sourcer and owner, B is soft-deleted with merged_into_id, both get an event and an audit row', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const response = await routes(args, w.head.identity).merge(
        w.newer,
        body(w.older),
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        id: w.older,
        version: 2,
      });
      const winner = await rowOf(args, w.older);
      expect(winner).toMatchObject({
        sourcerId: args.user.id,
        ownerId: args.user.id,
        fullName: 'Катерина Бойко',
        version: 2,
        mergedIntoId: null,
        deletedAt: null,
      });
      expect(winner.lastActivityAt).toEqual(day('2026-11-20'));
      const loser = await rowOf(args, w.newer);
      expect(loser).toMatchObject({
        mergedIntoId: w.older,
        deletedBy: w.head.id,
        deleteReason: REASON,
        version: 2,
        sourcerId: w.second.id,
      });
      expect(loser.deletedAt).toEqual(args.ctx.clock.now());

      const loserEvents = await eventsOf(args, w.newer);
      const winnerEvents = await eventsOf(args, w.older);
      expect(loserEvents).toHaveLength(1);
      expect(winnerEvents).toHaveLength(1);
      expect(loserEvents[0]).toMatchObject({
        actorId: w.head.id,
        subjectId: w.newer,
        verticalId: w.verticalId,
        payload: { v: 1, intoCandidateId: w.older },
      });
      expect(winnerEvents[0]).toMatchObject({
        subjectId: w.older,
        payload: { v: 1, mergedCandidateId: w.newer },
      });
      expect(
        JSON.stringify([loserEvents, winnerEvents], (_key, value) =>
          typeof value === 'bigint' ? value.toString() : value,
        ),
      ).not.toContain('профілі');
      const [pii] = await args.ctx.db
        .select()
        .from(schema.entityEventPii)
        .where(eq(schema.entityEventPii.eventId, loserEvents[0]!.id));
      expect(pii!.data).toEqual({ reason: REASON });
      const winnerPii = await args.ctx.db
        .select()
        .from(schema.entityEventPii)
        .where(eq(schema.entityEventPii.eventId, winnerEvents[0]!.id));
      expect(winnerPii).toHaveLength(0);

      const [loserAudit] = await auditsOf(args, w.newer);
      const [winnerAudit] = await auditsOf(args, w.older);
      expect(loserAudit).toMatchObject({
        actorId: w.head.id,
        entityType: 'candidate',
        entityId: w.newer,
        before: { mergedIntoId: null, version: 1 },
        after: { mergedIntoId: w.older, reason: REASON, version: 2 },
        details: {
          role: 'LOSER',
          counterpartId: w.older,
          movedApplications: 0,
          movedDocuments: 0,
          repointedMerges: 0,
        },
      });
      expect(winnerAudit).toMatchObject({
        entityId: w.older,
        before: { version: 1 },
        after: { version: 2 },
        details: { role: 'WINNER', counterpartId: w.newer },
      });
      expect(JSON.stringify(winnerAudit!.after)).not.toContain('профілі');
    });
  });

  it('answers 404 for the merged record afterwards and frees its dedupe keys', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      await args.ctx.db
        .update(schema.candidate)
        .set({ email: 'same@example.com', emailNormalized: 'same@example.com' })
        .where(eq(schema.candidate.id, w.newer));
      const api = routes(args, w.head.identity);
      expect((await api.merge(w.newer, body(w.older))).status).toBe(200);
      const again = await api.merge(w.newer, body(w.older));
      expect(again.status).toBe(404);
      expect(await problem(again)).toMatchObject({ code: 'NOT_FOUND' });
      expect((await api.history(w.newer)).status).toBe(404);
      await expect(
        addCandidate(args, {
          email: 'same@example.com',
          emailNormalized: 'same@example.com',
        }),
      ).resolves.toBeTruthy();
    });
  });

  it("moves B's applications to A, keeps their events and the vacancy stage counters, and shows the events of B once in the history of A", async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const positionA = await addPosition(args, w.verticalId, w.head.id);
      const positionB = await addPosition(args, w.verticalId, w.head.id);
      const vacancyA = await addVacancy(
        args,
        w.verticalId,
        positionA,
        w.head.id,
      );
      const vacancyB = await addVacancy(
        args,
        w.verticalId,
        positionB,
        w.head.id,
      );
      const base = {
        verticalId: w.verticalId,
        ownerId: w.second.id,
        sourcerId: w.second.id,
      };
      const onA = await addApplication(args, {
        ...base,
        candidateId: w.older,
        positionId: positionA,
        vacancyId: vacancyA,
        ownerId: args.user.id,
        sourcerId: args.user.id,
      });
      const onB = await addApplication(args, {
        ...base,
        candidateId: w.newer,
        positionId: positionB,
        vacancyId: vacancyB,
        stage: 'IN_WORK',
      });
      const closedB = await addApplication(args, {
        ...base,
        candidateId: w.newer,
        positionId: positionA,
        vacancyId: vacancyA,
        stage: 'REJECTED',
      });
      const deletedB = await addApplication(args, {
        ...base,
        candidateId: w.newer,
        positionId: positionB,
        vacancyId: vacancyB,
        stage: 'REJECTED',
        deleted: true,
      });
      await args.ctx.db.insert(schema.vacancyStageCount).values([
        { vacancyId: vacancyA, stage: 'NEW', count: 1 },
        { vacancyId: vacancyA, stage: 'REJECTED', count: 1 },
        { vacancyId: vacancyB, stage: 'IN_WORK', count: 1 },
      ]);
      await addCreatedEvent(args, w.newer, '2026-11-16');
      await args.ctx.db.insert(schema.entityEvent).values({
        occurredAt: day('2026-11-17'),
        actorKind: 'SYSTEM',
        type: 'application.created',
        subjectType: 'application',
        subjectId: onB,
        verticalId: w.verticalId,
        vacancyId: vacancyB,
        candidateId: w.newer,
        applicationId: onB,
        payload: {
          v: 1,
          vacancyId: vacancyB,
          sourceType: 'DIRECT',
          ownerId: w.second.id,
        },
        requestId: randomUUID(),
      });
      const countsBefore = await countsOf(args, [vacancyA, vacancyB]);
      const applicationEventsBefore = await args.ctx.db
        .select()
        .from(schema.entityEvent)
        .where(eq(schema.entityEvent.applicationId, onB));

      const response = await routes(args, w.head.identity).merge(
        w.newer,
        body(w.older),
      );
      expect(response.status).toBe(200);
      const moved = await applicationsOf(args, w.older);
      expect(moved.map((row) => row.id).sort()).toEqual(
        [onA, onB, closedB, deletedB].sort(),
      );
      expect(await applicationsOf(args, w.newer)).toHaveLength(0);
      expect(moved.find((row) => row.id === onB)).toMatchObject({
        sourcerId: w.second.id,
        ownerId: w.second.id,
        stage: 'IN_WORK',
        version: 2,
      });
      expect(moved.find((row) => row.id === onA)!.version).toBe(1);
      expect(await countsOf(args, [vacancyA, vacancyB])).toEqual(countsBefore);
      expect(
        await args.ctx.db
          .select()
          .from(schema.entityEvent)
          .where(eq(schema.entityEvent.applicationId, onB)),
      ).toEqual(applicationEventsBefore);

      const history = await routes(args, w.head.identity).history(w.older);
      expect(history.status).toBe(200);
      const types = (
        (await history.json()) as { items: { type: string }[] }
      ).items.map((item) => item.type);
      expect(types.filter((type) => type === 'candidate.created')).toHaveLength(
        1,
      );
      expect(
        types.filter((type) => type === 'application.created'),
      ).toHaveLength(1);
      expect(types.filter((type) => type === 'candidate.merged')).toHaveLength(
        1,
      );
    });
  });

  it('renumbers the CV and attachment versions of both records by upload date, one numbering per kind', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const a1 = await addFile(args, w.older, w.verticalId, '2026-10-02', 1);
      const a2 = await addFile(args, w.older, w.verticalId, '2026-11-10', 2);
      const b1 = await addFile(args, w.newer, w.verticalId, '2026-10-20', 1);
      const b2 = await addFile(args, w.newer, w.verticalId, '2026-11-25', 2);
      const att = await addFile(
        args,
        w.newer,
        w.verticalId,
        '2026-11-01',
        1,
        'ATTACHMENT',
      );
      const attA = await addFile(
        args,
        w.older,
        w.verticalId,
        '2026-12-01',
        1,
        'ATTACHMENT',
      );
      const response = await routes(args, w.head.identity).merge(
        w.newer,
        body(w.older),
      );
      expect(response.status).toBe(200);
      expect(await filesOf(args, w.newer)).toEqual([]);
      expect(await filesOf(args, w.older)).toEqual([
        { kind: 'ATTACHMENT', version: 1, fileObjectId: att },
        { kind: 'ATTACHMENT', version: 2, fileObjectId: attA },
        { kind: 'CV', version: 1, fileObjectId: a1 },
        { kind: 'CV', version: 2, fileObjectId: b1 },
        { kind: 'CV', version: 3, fileObjectId: a2 },
        { kind: 'CV', version: 4, fileObjectId: b2 },
      ]);
    });
  });

  it('leaves the versions of A alone when B has no files', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const a1 = await addFile(args, w.older, w.verticalId, '2026-10-02', 1);
      const a2 = await addFile(args, w.older, w.verticalId, '2026-11-10', 2);
      expect(
        (await routes(args, w.head.identity).merge(w.newer, body(w.older)))
          .status,
      ).toBe(200);
      expect(await filesOf(args, w.older)).toEqual([
        { kind: 'CV', version: 1, fileObjectId: a1 },
        { kind: 'CV', version: 2, fileObjectId: a2 },
      ]);
    });
  });

  it('points records that were merged into B at A, so the history of A keeps their events', async () => {
    await fixture.run(async (args) => {
      const w = await world(args);
      const earlier = await addCandidate(args, {
        sourcerId: w.second.id,
        createdAt: day('2026-11-16'),
        mergedIntoId: w.newer,
        deletedAt: day('2026-11-17'),
        deletedBy: w.head.id,
        deleteReason: 'Дублікат',
      });
      await addCreatedEvent(args, earlier, '2026-11-16');
      const response = await routes(args, w.head.identity).merge(
        w.newer,
        body(w.older),
      );
      expect(response.status).toBe(200);
      expect((await rowOf(args, earlier)).mergedIntoId).toBe(w.older);
      const [audit] = await auditsOf(args, w.newer);
      expect(audit!.details).toMatchObject({ repointedMerges: 1 });
      const history = (await (
        await routes(args, w.head.identity).history(w.older)
      ).json()) as { items: { type: string }[] };
      expect(
        history.items.filter((item) => item.type === 'candidate.created'),
      ).toHaveLength(1);
    });
  });

  describe('active applications', () => {
    async function pair(
      args: Args,
      stages: { a: Stage; b: Stage; sameGroup: boolean },
    ) {
      const w = await world(args);
      const positionA = await addPosition(args, w.verticalId, w.head.id);
      const positionB = stages.sameGroup
        ? positionA
        : await addPosition(args, w.verticalId, w.head.id);
      const vacancyA = await addVacancy(
        args,
        w.verticalId,
        positionA,
        w.head.id,
      );
      const vacancyB = stages.sameGroup
        ? await addVacancy(args, w.verticalId, positionA, w.head.id)
        : await addVacancy(args, w.verticalId, positionB, w.head.id);
      await addApplication(args, {
        candidateId: w.older,
        verticalId: w.verticalId,
        positionId: positionA,
        vacancyId: vacancyA,
        ownerId: args.user.id,
        sourcerId: args.user.id,
        stage: stages.a,
      });
      await addApplication(args, {
        candidateId: w.newer,
        verticalId: w.verticalId,
        positionId: positionB,
        vacancyId: vacancyB,
        ownerId: w.second.id,
        sourcerId: w.second.id,
        stage: stages.b,
      });
      return w;
    }

    it('refuses 409 MERGE_ACTIVE_SAME_GROUP when both have an active application in one routing group, and changes nothing', async () => {
      await fixture.run(async (args) => {
        const w = await pair(args, {
          a: 'IN_WORK',
          b: 'NEW',
          sameGroup: true,
        });
        const response = await routes(args, w.head.identity).merge(
          w.newer,
          body(w.older),
        );
        expect(response.status).toBe(409);
        expect(await problem(response)).toMatchObject({
          code: 'MERGE_ACTIVE_SAME_GROUP',
        });
        expect(await rowOf(args, w.newer)).toMatchObject({
          mergedIntoId: null,
          deletedAt: null,
          version: 1,
        });
        expect((await rowOf(args, w.older)).version).toBe(1);
        expect(await applicationsOf(args, w.newer)).toHaveLength(1);
        expect(await eventsOf(args, w.newer)).toHaveLength(0);
        expect(await auditsOf(args, w.newer)).toHaveLength(0);
      });
    });

    it('merges when the active applications sit in different routing groups', async () => {
      await fixture.run(async (args) => {
        const w = await pair(args, {
          a: 'IN_WORK',
          b: 'NEW',
          sameGroup: false,
        });
        expect(
          (await routes(args, w.head.identity).merge(w.newer, body(w.older)))
            .status,
        ).toBe(200);
        expect(await applicationsOf(args, w.older)).toHaveLength(2);
      });
    });

    it.each([
      { a: 'REJECTED', b: 'NEW' },
      { a: 'NEW', b: 'REJECTED' },
      { a: 'REJECTED', b: 'REJECTED' },
    ] as const)(
      'merges when one side of the same group is closed (A $a, B $b)',
      async ({ a, b }) => {
        await fixture.run(async (args) => {
          const w = await pair(args, { a, b, sameGroup: true });
          expect(
            (await routes(args, w.head.identity).merge(w.newer, body(w.older)))
              .status,
          ).toBe(200);
          expect(await applicationsOf(args, w.older)).toHaveLength(2);
        });
      },
    );
  });

  describe('former-employee flag [D161]', () => {
    const flagEvents = (args: Args, id: string) =>
      args.ctx.db
        .select()
        .from(schema.entityEvent)
        .where(
          and(
            eq(schema.entityEvent.candidateId, id),
            eq(schema.entityEvent.type, 'candidate.flag_set'),
          ),
        );

    it('sets the flag with the leave date of B on A when only B has it, with the shape of the flag endpoint and the merge as cause', async () => {
      await fixture.run(async (args) => {
        const w = await world(args);
        await args.ctx.db
          .update(schema.candidate)
          .set({ formerEmployee: true, formerEmployeeLeftOn: '2026-09-01' })
          .where(eq(schema.candidate.id, w.newer));
        const response = await routes(args, w.head.identity).merge(
          w.newer,
          body(w.older),
        );
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({
          id: w.older,
          version: 2,
          formerEmployee: true,
        });
        expect(await rowOf(args, w.older)).toMatchObject({
          formerEmployee: true,
          formerEmployeeLeftOn: '2026-09-01',
          version: 2,
        });
        const events = await flagEvents(args, w.older);
        expect(events).toHaveLength(1);
        expect(events[0]).toMatchObject({
          actorId: w.head.id,
          subjectId: w.older,
          payload: { v: 1, flag: 'FORMER_EMPLOYEE' },
        });
        const audits = await args.ctx.db
          .select()
          .from(schema.auditLog)
          .where(
            and(
              eq(schema.auditLog.candidateId, w.older),
              eq(schema.auditLog.action, 'candidate.flag_set'),
            ),
          );
        expect(audits).toHaveLength(1);
        expect(audits[0]).toMatchObject({
          before: { formerEmployee: false, formerEmployeeLeftOn: null },
          after: {
            formerEmployee: true,
            formerEmployeeLeftOn: '2026-09-01',
            version: 2,
          },
          details: {
            flag: 'FORMER_EMPLOYEE',
            cause: 'MERGE',
            counterpartId: w.newer,
          },
        });
        expect(await eventsOf(args, w.older)).toHaveLength(1);
      });
    });

    it.each([
      ['2026-08-01', '2026-09-01', '2026-09-01', 1],
      ['2026-09-01', '2026-08-01', '2026-09-01', 0],
      [null, '2026-09-01', null, 0],
      ['2026-09-01', null, null, 1],
    ])(
      'merges the flag date %s of A and %s of B into %s',
      async (first, second, kept, events) => {
        await fixture.run(async (args) => {
          const w = await world(args);
          for (const [id, leftOn] of [
            [w.older, first],
            [w.newer, second],
          ] as const)
            await args.ctx.db
              .update(schema.candidate)
              .set({ formerEmployee: true, formerEmployeeLeftOn: leftOn })
              .where(eq(schema.candidate.id, id!));
          const response = await routes(args, w.head.identity).merge(
            w.newer,
            body(w.older),
          );
          expect(response.status).toBe(200);
          expect(await rowOf(args, w.older)).toMatchObject({
            formerEmployee: true,
            formerEmployeeLeftOn: kept,
          });
          expect(await flagEvents(args, w.older)).toHaveLength(events);
        });
      },
    );

    it('writes no flag when B has none', async () => {
      await fixture.run(async (args) => {
        const w = await world(args);
        expect(
          (await routes(args, w.head.identity).merge(w.newer, body(w.older)))
            .status,
        ).toBe(200);
        expect(await rowOf(args, w.older)).toMatchObject({
          formerEmployee: false,
          formerEmployeeLeftOn: null,
        });
        expect(await flagEvents(args, w.older)).toHaveLength(0);
      });
    });
  });

  describe('candidate photo [CAND-01-4]', () => {
    async function addPhoto(args: Args, candidateId: string) {
      const fileId = randomUUID();
      await args.ctx.db.insert(schema.fileObject).values({
        id: fileId,
        bucket: 'photo',
        storageKey: `${args.user.verticalId}/${fileId}`,
        verticalId: args.user.verticalId,
        ownerType: 'candidate',
        ownerId: candidateId,
        status: 'READY',
        mimeType: 'image/jpeg',
        sizeBytes: 1000n,
        uploadedBy: args.user.id,
        completedAt: day('2026-10-01'),
      });
      await args.ctx.db
        .update(schema.candidate)
        .set({ photoFileId: fileId })
        .where(eq(schema.candidate.id, candidateId));
      return fileId;
    }

    it.each([
      { name: 'both records hold a photo', winnerHasPhoto: true },
      { name: 'only B holds a photo', winnerHasPhoto: false },
    ])(
      'merges when $name: each record keeps its own photo link',
      async ({ winnerHasPhoto }) => {
        await fixture.run(async (args) => {
          const w = await world(args);
          const winnerPhoto = winnerHasPhoto
            ? await addPhoto(args, w.older)
            : null;
          const loserPhoto = await addPhoto(args, w.newer);
          const response = await routes(args, w.head.identity).merge(
            w.newer,
            body(w.older),
          );
          expect(response.status).toBe(200);
          expect((await rowOf(args, w.older)).photoFileId).toBe(winnerPhoto);
          expect((await rowOf(args, w.newer)).photoFileId).toBe(loserPhoto);
        });
      },
    );

    it('answers 404 to a photo upload of B that completes after the merge and links it nowhere', async () => {
      await fixture.run(async (args) => {
        const w = await world(args);
        const ctx = {
          ...args.ctx,
          identity: w.head.identity,
          auth: await loadAuthContext(
            args.ctx.db,
            w.head.identity,
            args.ctx.clock,
          ),
        };
        const storage = new FakeFileStorage();
        const pending = await createUploadIntent(
          ctx,
          {
            purpose: 'photo',
            entityType: 'candidate',
            entityId: w.newer,
            filename: 'photo.jpg',
            mime: 'image/jpeg',
            size: 1000,
            expectedVersion: 1,
          },
          storage,
        );
        await mergeCandidates(
          ctx,
          w.newer,
          mergeCandidatesSchema.parse(body(w.older)),
          randomUUID(),
        );
        await expect(
          completeUpload(ctx, pending.fileId, storage),
        ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
        expect((await rowOf(args, w.older)).photoFileId).toBeNull();
        expect((await rowOf(args, w.newer)).photoFileId).toBeNull();
      });
    });
  });

  describe('closed applications of another vertical [D143, authz-matrix]', () => {
    it('moves a closed application that kept the vertical of an earlier transfer, and still refuses an active one', async () => {
      await privileged.run(async (args) => {
        const w = await world(args);
        const other = await addVertical(args);
        const transferred = await addCandidate(args, {
          verticalId: other,
          sourcerId: w.second.id,
          createdAt: day('2026-11-15'),
        });
        const position = await addPosition(args, other, w.head.id);
        const vacancy = await addVacancy(args, other, position, w.head.id);
        const closed = await addApplication(args, {
          candidateId: transferred,
          verticalId: other,
          positionId: position,
          vacancyId: vacancy,
          ownerId: w.second.id,
          sourcerId: w.second.id,
          stage: 'REJECTED',
        });
        await args.ctx.db
          .update(schema.candidate)
          .set({ verticalId: w.verticalId })
          .where(eq(schema.candidate.id, transferred));
        const response = await routes(args, w.head.identity).merge(
          transferred,
          body(w.older),
        );
        expect(response.status).toBe(200);
        const [moved] = await applicationsOf(args, w.older);
        expect(moved).toMatchObject({
          id: closed,
          verticalId: other,
          stage: 'REJECTED',
          version: 2,
        });

        const homePosition = await addPosition(args, w.verticalId, w.head.id);
        const homeVacancy = await addVacancy(
          args,
          w.verticalId,
          homePosition,
          w.head.id,
        );
        const foreign = await addCandidate(args, { verticalId: other });
        const active = await addApplication(args, {
          candidateId: w.older,
          verticalId: w.verticalId,
          positionId: homePosition,
          vacancyId: homeVacancy,
          ownerId: args.user.id,
          sourcerId: args.user.id,
        });
        await expect(
          args.ctx.db
            .update(schema.application)
            .set({ candidateId: foreign })
            .where(eq(schema.application.id, active)),
        ).rejects.toThrow();
      });
    });
  });

  describe('authorization and scope', () => {
    describe.each([
      { mode: 'new', replay: false },
      { mode: 'replay', replay: true },
    ])('refreshed authorization for $mode requests', ({ replay }) => {
      const changes: {
        name: string;
        role: Role | null;
        foreign: boolean;
        status: number;
        code: string;
      }[] = [
        {
          name: 'read-only role',
          role: 'RECRUITER',
          foreign: false,
          status: 403,
          code: 'FORBIDDEN',
        },
        {
          name: 'Finance with no candidate read',
          role: 'FINANCE',
          foreign: false,
          status: 404,
          code: 'NOT_FOUND',
        },
        {
          name: 'Admin withheld at aal1',
          role: 'ADMIN',
          foreign: false,
          status: 401,
          code: 'MFA_REQUIRED',
        },
        {
          name: 'inactive user',
          role: null,
          foreign: false,
          status: 403,
          code: 'FORBIDDEN',
        },
        {
          name: 'Head Recruiter outside target scope',
          role: 'HEAD_RECRUITER',
          foreign: true,
          status: 404,
          code: 'NOT_FOUND',
        },
      ];

      it.each(changes)(
        'refuses a stale context after $name',
        async (change) => {
          await fixture.run(async (args) => {
            const w = await world(args);
            const ctx = {
              ...args.ctx,
              identity: w.head.identity,
              auth: await loadAuthContext(
                args.ctx.db,
                w.head.identity,
                args.ctx.clock,
              ),
            };
            const input = mergeCandidatesSchema.parse(body(w.older));
            const key = randomUUID();
            if (replay) await mergeCandidates(ctx, w.newer, input, key);
            const before = await Promise.all(
              [w.older, w.newer].map(async (id) => ({
                row: await rowOf(args, id),
                events: await eventsOf(args, id),
                audits: await auditsOf(args, id),
              })),
            );
            if (change.role) {
              const verticalId = change.foreign
                ? await addVertical(args)
                : w.verticalId;
              await args.ctx.db
                .delete(schema.userRole)
                .where(eq(schema.userRole.userId, w.head.id));
              await args.ctx.db.insert(schema.userRole).values({
                userId: w.head.id,
                role: change.role,
                verticalId: ['ADMIN', 'FINANCE'].includes(change.role)
                  ? null
                  : verticalId,
              });
            } else {
              await args.ctx.db
                .update(schema.appUser)
                .set({
                  isActive: false,
                  deactivatedAt: args.ctx.clock.now(),
                  deactivatedBy: args.user.id,
                })
                .where(eq(schema.appUser.id, w.head.id));
            }
            await expect(
              mergeCandidates(ctx, w.newer, input, key),
            ).rejects.toMatchObject({
              status: change.status,
              code: change.code,
            });
            expect(
              await Promise.all(
                [w.older, w.newer].map(async (id) => ({
                  row: await rowOf(args, id),
                  events: await eventsOf(args, id),
                  audits: await auditsOf(args, id),
                })),
              ),
            ).toEqual(before);
            const claims = await args.ctx.db
              .select()
              .from(schema.idempotencyKey)
              .where(eq(schema.idempotencyKey.key, key));
            expect(claims).toHaveLength(replay ? 1 : 0);
          });
        },
      );

      it('refuses a readable target outside the refreshed merge scope', async () => {
        await fixture.run(async (args) => {
          const w = await world(args);
          const older = await addCandidate(args, {
            sourcerId: w.head.id,
            createdAt: day('2026-09-01'),
          });
          const newer = await addCandidate(args, {
            sourcerId: w.head.id,
            createdAt: day('2026-10-01'),
          });
          const ctx = {
            ...args.ctx,
            identity: w.head.identity,
            auth: await loadAuthContext(
              args.ctx.db,
              w.head.identity,
              args.ctx.clock,
            ),
          };
          const input = mergeCandidatesSchema.parse(body(older));
          const key = randomUUID();
          if (replay) await mergeCandidates(ctx, newer, input, key);
          const otherVertical = await addVertical(args);
          await args.ctx.db
            .delete(schema.userRole)
            .where(eq(schema.userRole.userId, w.head.id));
          await args.ctx.db.insert(schema.userRole).values([
            {
              userId: w.head.id,
              role: 'RECRUITER',
              verticalId: w.verticalId,
            },
            {
              userId: w.head.id,
              role: 'HEAD_RECRUITER',
              verticalId: otherVertical,
            },
          ]);
          const refreshed = {
            ...ctx,
            auth: await loadAuthContext(
              args.ctx.db,
              w.head.identity,
              args.ctx.clock,
            ),
          };
          expect(
            (await readCandidateCard(refreshed, args.ctx.db, older)).id,
          ).toBe(older);
          await expect(
            mergeCandidates(ctx, newer, input, key),
          ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
          expect((await rowOf(args, older)).version).toBe(replay ? 2 : 1);
          expect(await eventsOf(args, older)).toHaveLength(replay ? 1 : 0);
          expect(await auditsOf(args, older)).toHaveLength(replay ? 1 : 0);
        });
      });
    });

    it('checks refreshed principal authorization before a replay hash mismatch', async () => {
      await fixture.run(async (args) => {
        const w = await world(args);
        const ctx = {
          ...args.ctx,
          identity: w.head.identity,
          auth: await loadAuthContext(
            args.ctx.db,
            w.head.identity,
            args.ctx.clock,
          ),
        };
        const input = mergeCandidatesSchema.parse(body(w.older));
        const key = randomUUID();
        await mergeCandidates(ctx, w.newer, input, key);
        await args.ctx.db
          .delete(schema.userRole)
          .where(eq(schema.userRole.userId, w.head.id));
        await args.ctx.db.insert(schema.userRole).values({
          userId: w.head.id,
          role: 'RECRUITER',
          verticalId: w.verticalId,
        });
        await expect(
          mergeCandidates(ctx, w.newer, { ...input, reason: 'Different' }, key),
        ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
        expect(await eventsOf(args, w.older)).toHaveLength(1);
        expect(await auditsOf(args, w.older)).toHaveLength(1);
      });
    });

    it('lets an Admin at aal2 merge', async () => {
      await fixture.run(async (args) => {
        const w = await world(args);
        const admin = await addUser(args, 'ADMIN', null, { aal: 'aal2' });
        const response = await routes(args, admin.identity).merge(
          w.newer,
          body(w.older),
        );
        expect(response.status).toBe(200);
        expect((await rowOf(args, w.newer)).deletedBy).toBe(admin.id);
      });
    });

    it('answers an Admin at aal1 with 401 MFA_REQUIRED and changes nothing', async () => {
      await fixture.run(async (args) => {
        const w = await world(args);
        const admin = await addUser(args, 'ADMIN', null, { aal: 'aal1' });
        const response = await routes(args, admin.identity).merge(
          w.newer,
          body(w.older),
        );
        expect(response.status).toBe(401);
        expect(await problem(response)).toMatchObject({
          code: 'MFA_REQUIRED',
        });
        expect((await rowOf(args, w.newer)).mergedIntoId).toBeNull();
      });
    });

    it.each([
      { role: 'RECRUITER', status: 403, code: 'FORBIDDEN' },
      { role: 'HEAD_HR', status: 403, code: 'FORBIDDEN' },
      { role: 'HR', status: 403, code: 'FORBIDDEN' },
      { role: 'TEAM_LEAD', status: 403, code: 'FORBIDDEN' },
      { role: 'FINANCE', status: 404, code: 'NOT_FOUND' },
    ] as const)(
      'answers $role with $status $code and changes nothing',
      async ({ role, status, code }) => {
        await fixture.run(async (args) => {
          const w = await world(args);
          const caller = await addUser(
            args,
            role,
            role === 'FINANCE' ? null : w.verticalId,
          );
          const response = await routes(args, caller.identity).merge(
            w.newer,
            body(w.older),
          );
          expect(response.status).toBe(status);
          expect(await problem(response)).toMatchObject({ code });
          expect(await rowOf(args, w.newer)).toMatchObject({
            mergedIntoId: null,
            deletedAt: null,
            version: 1,
          });
          expect(await eventsOf(args, w.newer)).toHaveLength(0);
        });
      },
    );

    it('answers 404 to a Head Recruiter of another vertical and to a Head Recruiter of this vertical when either record is in another vertical', async () => {
      await fixture.run(async (args) => {
        const w = await world(args);
        const otherVertical = await addVertical(args);
        const foreignHead = await addUser(
          args,
          'HEAD_RECRUITER',
          otherVertical,
        );
        const foreignTarget = await addCandidate(args, {
          verticalId: otherVertical,
          createdAt: day('2026-09-01'),
        });
        const denied = await routes(args, foreignHead.identity).merge(
          w.newer,
          body(w.older),
        );
        expect(denied.status).toBe(404);
        expect(await problem(denied)).toMatchObject({ code: 'NOT_FOUND' });
        const intoForeign = await routes(args, w.head.identity).merge(
          w.newer,
          body(foreignTarget),
        );
        expect(intoForeign.status).toBe(404);
        expect(await problem(intoForeign)).toMatchObject({
          code: 'NOT_FOUND',
        });
        const fromForeign = await routes(args, w.head.identity).merge(
          foreignTarget,
          body(w.older),
        );
        expect(fromForeign.status).toBe(404);
        expect((await rowOf(args, w.newer)).mergedIntoId).toBeNull();
        expect((await rowOf(args, foreignTarget)).mergedIntoId).toBeNull();
      });
    });

    it.each(['ADMIN', 'HEAD_RECRUITER'] as const)(
      'refuses 409 MERGE_CROSS_VERTICAL for a %s who can open both verticals, nothing changes',
      async (role) => {
        await fixture.run(async (args) => {
          const w = await world(args);
          const otherVertical = await addVertical(args);
          const target = await addCandidate(args, {
            verticalId: otherVertical,
            createdAt: day('2026-09-01'),
          });
          const caller =
            role === 'ADMIN'
              ? await addUser(args, 'ADMIN', null, { aal: 'aal2' })
              : await addUser(args, 'HEAD_RECRUITER', w.verticalId, {
                  extraVerticalId: otherVertical,
                });
          const response = await routes(args, caller.identity).merge(
            w.newer,
            body(target),
          );
          expect(response.status).toBe(409);
          expect(await problem(response)).toMatchObject({
            code: 'MERGE_CROSS_VERTICAL',
          });
          expect(await rowOf(args, w.newer)).toMatchObject({
            mergedIntoId: null,
            version: 1,
          });
          expect(await eventsOf(args, w.newer)).toHaveLength(0);
        });
      },
    );
  });

  describe('refusals', () => {
    it('refuses the same record twice with 400 MERGE_SAME_CANDIDATE', async () => {
      await fixture.run(async (args) => {
        const w = await world(args);
        const response = await routes(args, w.head.identity).merge(
          w.older,
          body(w.older),
        );
        expect(response.status).toBe(400);
        expect(await problem(response)).toMatchObject({
          code: 'MERGE_SAME_CANDIDATE',
        });
      });
    });

    it('refuses a target created after the path record with 400 MERGE_TARGET_NOT_OLDER and never swaps the two', async () => {
      await fixture.run(async (args) => {
        const w = await world(args);
        const response = await routes(args, w.head.identity).merge(
          w.older,
          body(w.newer),
        );
        expect(response.status).toBe(400);
        expect(await problem(response)).toMatchObject({
          code: 'MERGE_TARGET_NOT_OLDER',
        });
        expect(await rowOf(args, w.older)).toMatchObject({
          mergedIntoId: null,
          version: 1,
        });
        expect(await rowOf(args, w.newer)).toMatchObject({
          mergedIntoId: null,
          version: 1,
        });
      });
    });

    it.each([true, false])(
      'uses full timestamp precision with opposite UUID ordering (target older: %s)',
      async (targetIsOlder) => {
        await fixture.run(async (args) => {
          const w = await world(args);
          const older = await addCandidate(args, {
            id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
            sourcerId: args.user.id,
            createdAt: sql`'2026-10-05T08:00:00.000100Z'::timestamptz`,
          });
          const newer = await addCandidate(args, {
            id: '00000000-0000-4000-8000-000000000000',
            sourcerId: w.second.id,
            createdAt: sql`'2026-10-05T08:00:00.000900Z'::timestamptz`,
          });
          const response = await routes(args, w.head.identity).merge(
            targetIsOlder ? newer : older,
            body(targetIsOlder ? older : newer),
          );
          if (targetIsOlder) {
            expect(response.status).toBe(200);
            expect(await rowOf(args, older)).toMatchObject({
              sourcerId: args.user.id,
              ownerId: args.user.id,
              mergedIntoId: null,
              version: 2,
            });
            expect(await rowOf(args, newer)).toMatchObject({
              mergedIntoId: older,
              version: 2,
            });
          } else {
            expect(response.status).toBe(400);
            expect(await problem(response)).toMatchObject({
              code: 'MERGE_TARGET_NOT_OLDER',
            });
            for (const id of [older, newer]) {
              expect(await rowOf(args, id)).toMatchObject({
                mergedIntoId: null,
                deletedAt: null,
                version: 1,
              });
              expect(await eventsOf(args, id)).toHaveLength(0);
              expect(await auditsOf(args, id)).toHaveLength(0);
            }
          }
        });
      },
    );

    it('breaks a tie on created_at in favour of the lower id', async () => {
      await fixture.run(async (args) => {
        const w = await world(args);
        const [low, high] = [randomUUID(), randomUUID()].sort() as [
          string,
          string,
        ];
        for (const id of [low, high])
          await addCandidate(args, { id, createdAt: day('2026-10-05') });
        const api = routes(args, w.head.identity);
        const wrong = await api.merge(low, body(high));
        expect(wrong.status).toBe(400);
        expect(await problem(wrong)).toMatchObject({
          code: 'MERGE_TARGET_NOT_OLDER',
        });
        expect((await api.merge(high, body(low))).status).toBe(200);
      });
    });

    it.each(['merged', 'deleted'] as const)(
      'answers 404 when the target is already %s and 404 when the path record is',
      async (state) => {
        await fixture.run(async (args) => {
          const w = await world(args);
          const gone = await addCandidate(args, {
            createdAt: day('2026-09-15'),
            deletedAt: day('2026-11-01'),
            deletedBy: w.head.id,
            deleteReason: 'Дублікат',
            ...(state === 'merged' ? { mergedIntoId: w.older } : {}),
          });
          const api = routes(args, w.head.identity);
          const intoGone = await api.merge(w.newer, body(gone));
          expect(intoGone.status).toBe(404);
          expect(await problem(intoGone)).toMatchObject({ code: 'NOT_FOUND' });
          const fromGone = await api.merge(gone, body(w.older));
          expect(fromGone.status).toBe(404);
          expect((await rowOf(args, w.newer)).mergedIntoId).toBeNull();
        });
      },
    );

    it.each([
      { name: 'path record', over: { expectedVersion: 7 } },
      { name: 'target', over: { intoExpectedVersion: 7 } },
    ])(
      'refuses a stale version of the $name with 409 STALE_STATE and changes nothing',
      async ({ over }) => {
        await fixture.run(async (args) => {
          const w = await world(args);
          const response = await routes(args, w.head.identity).merge(
            w.newer,
            body(w.older, over),
          );
          expect(response.status).toBe(409);
          expect(await problem(response)).toMatchObject({
            code: 'STALE_STATE',
          });
          expect((await rowOf(args, w.newer)).mergedIntoId).toBeNull();
          expect((await rowOf(args, w.older)).version).toBe(1);
          expect(await eventsOf(args, w.older)).toHaveLength(0);
        });
      },
    );

    it.each([
      { name: 'a missing reason', over: { reason: undefined } },
      { name: 'an empty reason', over: { reason: '' } },
      { name: 'a reason over the limit', over: { reason: 'я'.repeat(501) } },
      { name: 'a control character', over: { reason: 'a\u0000b' } },
      {
        name: 'a missing target version',
        over: { intoExpectedVersion: undefined },
      },
      { name: 'a target that is no uuid', over: { intoCandidateId: 'x' } },
      { name: 'an unknown field', over: { extra: true } },
    ])('answers 400 VALIDATION_FAILED for $name', async ({ over }) => {
      await fixture.run(async (args) => {
        const w = await world(args);
        const response = await routes(args, w.head.identity).merge(
          w.newer,
          body(w.older, over),
        );
        expect(response.status).toBe(400);
        expect(await problem(response)).toMatchObject({
          code: 'VALIDATION_FAILED',
        });
        expect((await rowOf(args, w.newer)).mergedIntoId).toBeNull();
      });
    });
  });

  describe('idempotency', () => {
    it('answers a repeat with the same key with the card of A and writes nothing again', async () => {
      await fixture.run(async (args) => {
        const w = await world(args);
        const api = routes(args, w.head.identity);
        const key = randomUUID();
        const first = await api.merge(w.newer, body(w.older), key);
        const replay = await api.merge(w.newer, body(w.older), key);
        expect(first.status).toBe(200);
        expect(replay.status).toBe(200);
        expect(await replay.json()).toEqual(await first.json());
        expect(await eventsOf(args, w.newer)).toHaveLength(1);
        expect(await eventsOf(args, w.older)).toHaveLength(1);
        expect(await auditsOf(args, w.newer)).toHaveLength(1);
        expect((await rowOf(args, w.older)).version).toBe(2);
      });
    });

    it('returns the current card of A on a repeat after A was edited, without a second event or audit row [D162]', async () => {
      await fixture.run(async (args) => {
        const w = await world(args);
        const api = routes(args, w.head.identity);
        const key = randomUUID();
        expect((await api.merge(w.newer, body(w.older), key)).status).toBe(200);
        await args.ctx.db
          .update(schema.candidate)
          .set({ location: 'Львів', version: 3 })
          .where(eq(schema.candidate.id, w.older));
        const repeat = await api.merge(w.newer, body(w.older), key);
        expect(repeat.status).toBe(200);
        expect(await repeat.json()).toMatchObject({
          id: w.older,
          version: 3,
          location: 'Львів',
        });
        for (const id of [w.older, w.newer]) {
          expect(await eventsOf(args, id)).toHaveLength(1);
          expect(await auditsOf(args, id)).toHaveLength(1);
        }
      });
    });

    it.each(['merged', 'deleted'] as const)(
      'answers 404 to a repeat when A has been %s since and writes nothing [D162]',
      async (gone) => {
        await fixture.run(async (args) => {
          const w = await world(args);
          const api = routes(args, w.head.identity);
          const key = randomUUID();
          expect((await api.merge(w.newer, body(w.older), key)).status).toBe(
            200,
          );
          if (gone === 'merged') {
            const oldest = await addCandidate(args, {
              createdAt: day('2026-09-01'),
            });
            const next = await api.merge(
              w.older,
              body(oldest, { expectedVersion: 2 }),
            );
            expect(next.status).toBe(200);
          } else {
            await args.ctx.db
              .update(schema.candidate)
              .set({
                deletedAt: args.ctx.clock.now(),
                deletedBy: w.head.id,
                deleteReason: 'Помилково',
              })
              .where(eq(schema.candidate.id, w.older));
          }
          const events = await eventsOf(args, w.older);
          const audits = await auditsOf(args, w.older);
          const repeat = await api.merge(w.newer, body(w.older), key);
          expect(repeat.status).toBe(404);
          expect(await problem(repeat)).toMatchObject({ code: 'NOT_FOUND' });
          expect(await eventsOf(args, w.older)).toEqual(events);
          expect(await auditsOf(args, w.older)).toEqual(audits);
          expect(await eventsOf(args, w.newer)).toHaveLength(1);
        });
      },
    );

    it('refuses the same key with another body with 409 IDEMPOTENCY_KEY_REUSED', async () => {
      await fixture.run(async (args) => {
        const w = await world(args);
        const api = routes(args, w.head.identity);
        const key = randomUUID();
        expect((await api.merge(w.newer, body(w.older), key)).status).toBe(200);
        const reused = await api.merge(
          w.newer,
          body(w.older, { reason: 'Інша причина' }),
          key,
        );
        expect(reused.status).toBe(409);
        expect(await problem(reused)).toMatchObject({
          code: 'IDEMPOTENCY_KEY_REUSED',
        });
      });
    });

    it('requires a well-formed Idempotency-Key header', async () => {
      await fixture.run(async (args) => {
        const w = await world(args);
        const response = await routes(args, w.head.identity).merge(
          w.newer,
          body(w.older),
          'short',
        );
        expect(response.status).toBe(400);
        expect((await rowOf(args, w.newer)).mergedIntoId).toBeNull();
      });
    });
  });
});
