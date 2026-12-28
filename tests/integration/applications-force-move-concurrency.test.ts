import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { fileStorageKey } from '../../lib/file-content';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import * as schema from '../../server/db/schema';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { rejectApplication } from '../../server/services/application-close';
import { forceMoveApplication } from '../../server/services/application-force-move';
import { submitToTeamLead } from '../../server/services/application-transition-screening';
import { reviewPolygraph } from '../../server/services/polygraph-review';
import {
  admin,
  adminDb,
  closeCommitted,
  committedWorld,
  contextFor,
  now,
  runtime,
} from '../support/committed-world';
import { createLockRace } from '../support/lock-race';

afterAll(closeCommitted);

const raceWithLock = createLockRace(admin, runtime);
const MEET = 'https://meet.google.com/abc-defg-hij';
const COMMENT = 'Узгоджено з керівником';

type World = Awaited<ReturnType<typeof committedWorld>>;

async function addUser(
  role: 'ADMIN' | 'TEAM_LEAD' | 'HEAD_HR',
  verticalId: string | null,
) {
  const id = randomUUID();
  await adminDb.insert(schema.appUser).values({
    id,
    authUserId: randomUUID(),
    email: `${id}@fixture.test`,
    fullName: `Гонка ${role}`,
    activatedAt: now,
  });
  await adminDb
    .insert(schema.userRole)
    .values({ userId: id, role, verticalId });
  return id;
}

const contextAs = (
  userId: string,
  role: 'ADMIN' | 'HEAD_HR',
  verticalId: string | null,
) => ({
  ...contextFor(userId, verticalId ?? ''),
  auth: buildAuthContext({
    userId: userId as UserId,
    roles: [{ role, verticalId }],
    aal: 'aal2',
    timezone: 'Europe/Kyiv',
  }),
});

async function prepare(stage: 'IN_WORK' | 'SUBMITTED_TO_TL' | 'POLYGRAPH') {
  const world: World = await committedWorld();
  const adminId = await addUser('ADMIN', null);
  const teamLeadId = await addUser('TEAM_LEAD', world.verticalId);
  const vacancyId = await world.addVacancy();
  await adminDb
    .update(schema.vacancy)
    .set({ teamLeadId })
    .where(eq(schema.vacancy.id, vacancyId));
  const app = await world.addApplication(await world.addCandidate(), vacancyId);
  await adminDb
    .update(schema.application)
    .set({
      stage,
      maxStageReached: stage === 'IN_WORK' ? 2 : stage === 'POLYGRAPH' ? 5 : 3,
      ...(stage === 'IN_WORK'
        ? {}
        : { teamLeadId, tlDecision: 'ACCEPTED' as const, submittedAt: now }),
    })
    .where(eq(schema.application.id, app.id));
  if (stage === 'IN_WORK')
    await adminDb.insert(schema.interview).values({
      applicationId: app.id,
      kind: 'SCREENING',
      status: 'SCHEDULED',
      meetUrl: MEET,
      scheduledAt: now,
      interviewerId: world.recruiterId,
      createdBy: world.recruiterId,
    });
  await recountStageCounts(adminDb);
  const ctx = contextAs(adminId, 'ADMIN', null);
  const force = (targetStage: 'POLYGRAPH' | 'OFFER', key = randomUUID()) =>
    forceMoveApplication(
      ctx,
      app.id,
      { expectedVersion: 1, targetStage, comment: COMMENT },
      key,
    );
  return { world, app, vacancyId, teamLeadId, force };
}

async function addAttempt(
  applicationId: string,
  verticalId: string,
  userId: string,
  status: 'PASSED' | 'PENDING_REVIEW',
) {
  const [attempt] = await adminDb
    .insert(schema.polygraph)
    .values({
      applicationId,
      attemptNo: 1,
      status,
      hrUserId: userId,
      city: 'Київ',
      address: 'вул. Перевірочна, 7',
      scheduledAt: now,
    })
    .returning({ id: schema.polygraph.id });
  const fileId = randomUUID();
  await adminDb.insert(schema.fileObject).values({
    id: fileId,
    bucket: 'polygraph',
    storageKey: fileStorageKey(verticalId, fileId),
    verticalId,
    ownerType: 'polygraph',
    ownerId: attempt!.id,
    status: 'READY',
    completedAt: now,
    mimeType: 'application/pdf',
    sizeBytes: 10n,
    uploadedBy: userId,
  });
  await adminDb.insert(schema.polygraphResult).values({
    polygraphId: attempt!.id,
    revisionNo: 1,
    outcome: 'PASS',
    fileId,
    recordedBy: userId,
    recordedAt: now,
  });
  return attempt!.id;
}

const rowOf = async (id: string) =>
  (
    await adminDb
      .select()
      .from(schema.application)
      .where(eq(schema.application.id, id))
  )[0]!;

const counters = async (vacancyId: string) =>
  Object.fromEntries(
    (
      await adminDb
        .select()
        .from(schema.vacancyStageCount)
        .where(eq(schema.vacancyStageCount.vacancyId, vacancyId))
    )
      .filter((row) => row.count > 0)
      .map((row) => [row.stage, row.count]),
  );

const movesOf = (applicationId: string) =>
  adminDb
    .select({ type: schema.entityEvent.type })
    .from(schema.entityEvent)
    .where(
      sql`${schema.entityEvent.applicationId} = ${applicationId} and ${schema.entityEvent.type} like 'application.%'`,
    );

const oneWinner = async (writes: readonly Promise<unknown>[]) => {
  const results = await Promise.allSettled(writes);
  expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(
    1,
  );
  expect(results.find(({ status }) => status === 'rejected')).toMatchObject({
    reason: { status: 409, code: 'STALE_STATE' },
  });
};

const settled = async (vacancyId: string, applicationId: string) => {
  const row = await rowOf(applicationId);
  expect(row.version).toBe(2);
  expect(await movesOf(applicationId)).toHaveLength(1);
  expect(await counters(vacancyId)).toEqual({ [row.stage]: 1 });
  return row;
};

describe('force move against another write [PIPE-02, ADR-031 §6]', () => {
  it('lets one of two force moves win and moves the counters once', async () => {
    const s = await prepare('IN_WORK');
    await oneWinner([s.force('POLYGRAPH'), s.force('POLYGRAPH')]);
    expect((await settled(s.vacancyId, s.app.id)).stage).toBe('POLYGRAPH');
  });

  it('lets one of a force move and a reject win', async () => {
    const s = await prepare('IN_WORK');
    await oneWinner([
      s.force('POLYGRAPH'),
      rejectApplication(
        contextFor(s.world.recruiterId, s.world.verticalId),
        s.app.id,
        { expectedVersion: 1, reasonCode: 'DUPLICATE' },
        randomUUID(),
      ),
    ]);
    await settled(s.vacancyId, s.app.id);
  });

  it('lets one of a force move and a submit win', async () => {
    const s = await prepare('IN_WORK');
    await oneWinner([
      s.force('POLYGRAPH'),
      submitToTeamLead(
        contextFor(s.world.recruiterId, s.world.verticalId),
        s.app.id,
        {
          expectedVersion: 1,
          screeningNotes: 'Нотатки скринінгу',
          tlSummary: 'Підсумок для тімліда',
        },
        randomUUID(),
      ),
    ]);
    await settled(s.vacancyId, s.app.id);
  });

  it('never beats the confirmation of the pass it needs', async () => {
    const s = await prepare('POLYGRAPH');
    const headHrId = await addUser('HEAD_HR', s.world.verticalId);
    await addAttempt(s.app.id, s.world.verticalId, headHrId, 'PENDING_REVIEW');
    const [confirm, forced] = await Promise.allSettled([
      reviewPolygraph(
        contextAs(headHrId, 'HEAD_HR', s.world.verticalId),
        s.app.id,
        { expectedVersion: 1, decision: 'CONFIRM' },
        randomUUID(),
      ),
      s.force('OFFER'),
    ]);
    expect(confirm.status).toBe('fulfilled');
    expect(forced).toMatchObject({
      status: 'rejected',
      reason: {
        status: 409,
        code: expect.stringMatching(/^(STALE_STATE|POLYGRAPH_MANDATORY)$/),
      },
    });
    expect((await settled(s.vacancyId, s.app.id)).stage).toBe('OFFER');
  });

  it('reads the polygraph gate after a concurrent polygraph write', async () => {
    const s = await prepare('SUBMITTED_TO_TL');
    const attemptId = await addAttempt(
      s.app.id,
      s.world.verticalId,
      s.teamLeadId,
      'PASSED',
    );
    await expect(
      raceWithLock(
        (tx) =>
          tx`select id from app.application where id = ${s.app.id} for update`,
        async (tx) => {
          const [later] = await tx<{ id: string }[]>`insert into app.polygraph
            (application_id, attempt_no, status, hr_user_id, city, address, scheduled_at)
            values (${s.app.id}, 2, 'FAILED', ${s.teamLeadId}, 'Київ', 'вул. Перевірочна, 7', now()) returning id`;
          await tx`insert into app.polygraph_result
            (polygraph_id, revision_no, outcome, file_id, recorded_by, recorded_at)
            select ${later!.id}, 1, 'FAIL', file_id, recorded_by, recorded_at
            from app.polygraph_result where polygraph_id = ${attemptId}`;
        },
        () => s.force('OFFER'),
        'select "id"',
      ),
    ).rejects.toMatchObject({ status: 409, code: 'POLYGRAPH_MANDATORY' });
    expect((await rowOf(s.app.id)).version).toBe(1);
  });

  it('refuses after a concurrent hold of the vacancy', async () => {
    const s = await prepare('IN_WORK');
    await expect(
      raceWithLock(
        (tx) =>
          tx`select id from app.vacancy where id = ${s.vacancyId} for update`,
        async (tx) => {
          await tx`update app.vacancy set status = 'ON_HOLD' where id = ${s.vacancyId}`;
        },
        () => s.force('POLYGRAPH'),
      ),
    ).rejects.toMatchObject({ status: 409, code: 'VACANCY_ON_HOLD' });
    expect((await rowOf(s.app.id)).version).toBe(1);
  });
});
