import { randomUUID } from 'node:crypto';
import { asc, eq, inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { createApplication } from '../../server/services/application-create';
import { mergeCandidates } from '../../server/services/candidate-merge';
import { reassignApplicationOwners } from '../../server/services/application-reassign';
import { writeApplicationClose } from '../../server/services/shared/application-close-write';
import { setVacancyTeamLead } from '../../server/services/vacancy-team-lead-set';
import {
  adminDb,
  closeCommitted,
  committedWorld,
  contextFor,
  now,
  runtimeDb,
} from '../support/committed-world';

afterAll(closeCommitted);

async function mergeFixture() {
  const world = await committedWorld();
  const ctx = {
    ...contextFor(world.headId, world.verticalId, runtimeDb, 'HEAD_RECRUITER'),
    mutationId: randomUUID(),
  };
  const winnerId = await world.addCandidate();
  const loserId = await world.addCandidate();
  const closed = await world.addApplication(loserId, await world.addVacancy());
  await runtimeDb.transaction((tx) =>
    writeApplicationClose(ctx, tx, {
      id: closed.id,
      storedVersion: closed.version,
      expectedVersion: closed.version,
      fromStage: 'NEW',
      stage: 'WITHDRAWN',
      reasonCode: null,
      comment: undefined,
      now,
    }),
  );
  const active = await world.addApplication(loserId, await world.addVacancy());
  const versions = new Map(
    (
      await adminDb
        .select()
        .from(schema.candidate)
        .where(inArray(schema.candidate.id, [winnerId, loserId]))
    ).map((row) => [row.id, row.version]),
  );
  const ids = [closed.id, active.id];
  return {
    world,
    ctx,
    winnerId,
    loserId,
    ids,
    body: {
      intoCandidateId: winnerId,
      expectedVersion: versions.get(loserId)!,
      intoExpectedVersion: versions.get(winnerId)!,
      reason: 'Два профілі одного кандидата',
    },
    merged: async () =>
      (await feedOf(ids)).filter((row) => row.kind === 'candidate_merged'),
    candidates: async () =>
      (await feedOf([loserId, winnerId])).map((row) => ({
        entityType: row.entityType,
        entityId: row.entityId,
        kind: row.kind,
        verticalId: row.verticalId,
        userId: row.userId,
        mutationId: row.mutationId,
      })),
  };
}

const feedOf = (ids: readonly string[]) =>
  adminDb
    .select()
    .from(schema.changeFeed)
    .where(inArray(schema.changeFeed.entityId, [...ids]))
    .orderBy(asc(schema.changeFeed.id));

async function adminContext(): Promise<RequestContext> {
  const id = randomUUID();
  await adminDb.insert(schema.appUser).values({
    id,
    authUserId: randomUUID(),
    email: `${id}@fixture.test`,
    fullName: 'Адмін стрічки',
    activatedAt: now,
  });
  await adminDb
    .insert(schema.userRole)
    .values({ userId: id, role: 'ADMIN', verticalId: null });
  return {
    ...contextFor(id, randomUUID()),
    auth: buildAuthContext({
      userId: id as UserId,
      roles: [{ role: 'ADMIN', verticalId: null }],
      aal: 'aal2',
      timezone: 'Europe/Kyiv',
    }),
  };
}

describe('change feed rows written by application services [ADR-007, ADR-024 §12]', () => {
  it('createApplication writes exactly one created row for the vertical topic and no actor', async () => {
    const world = await committedWorld();
    const vacancyId = await world.addVacancy();
    const candidateId = await world.addCandidate();
    const ctx = {
      ...contextFor(world.recruiterId, world.verticalId),
      mutationId: randomUUID(),
    };
    const created = await createApplication(
      ctx,
      { candidateId, vacancyId },
      randomUUID(),
    );
    const rows = await feedOf([created.id]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      entityType: 'application',
      entityId: created.id,
      kind: 'created',
      verticalId: world.verticalId,
      userId: null,
      mutationId: ctx.mutationId,
    });
    expect(Object.keys(rows[0]!).sort()).toEqual([
      'createdAt',
      'entityId',
      'entityType',
      'id',
      'kind',
      'mutationId',
      'userId',
      'verticalId',
    ]);
  });

  it('an idempotent replay of createApplication writes no second row', async () => {
    const world = await committedWorld();
    const vacancyId = await world.addVacancy();
    const candidateId = await world.addCandidate();
    const key = randomUUID();
    const ctx = contextFor(world.recruiterId, world.verticalId);
    const first = await createApplication(ctx, { candidateId, vacancyId }, key);
    await createApplication(ctx, { candidateId, vacancyId }, key);
    expect(await feedOf([first.id])).toHaveLength(1);
  });

  it('a refused createApplication leaves no row behind', async () => {
    const world = await committedWorld();
    const vacancyId = await world.addVacancy();
    const candidateId = await world.addCandidate();
    const ctx = contextFor(world.recruiterId, world.verticalId);
    await createApplication(ctx, { candidateId, vacancyId }, randomUUID());
    const before = await adminDb.select().from(schema.changeFeed);
    await expect(
      createApplication(ctx, { candidateId, vacancyId }, randomUUID()),
    ).rejects.toMatchObject({ status: 409 });
    expect(await adminDb.select().from(schema.changeFeed)).toHaveLength(
      before.length,
    );
  });

  it('reassignApplicationOwners writes one owner_reassigned row per application in the same transaction', async () => {
    const world = await committedWorld();
    const vacancyId = await world.addVacancy();
    const rows = [
      await world.addApplication(await world.addCandidate(), vacancyId),
      await world.addApplication(await world.addCandidate(), vacancyId),
    ];
    const replacement = randomUUID();
    await adminDb.insert(schema.appUser).values({
      id: replacement,
      authUserId: randomUUID(),
      email: `${replacement}@fixture.test`,
      fullName: 'Заміна стрічки',
      activatedAt: now,
    });
    await adminDb.insert(schema.userRole).values({
      userId: replacement,
      role: 'RECRUITER',
      verticalId: world.verticalId,
    });
    const admin = await adminContext();
    const items = rows.map((row) => ({
      applicationId: row.id,
      ownerId: replacement,
      expectedVersion: row.version,
    }));
    await reassignApplicationOwners(
      admin,
      { reason: 'Звільнення рекрутера', items },
      randomUUID(),
    );
    const feed = await feedOf(rows.map((row) => row.id));
    expect(feed.map((row) => [row.entityId, row.kind, row.verticalId])).toEqual(
      rows.map((row) => [row.id, 'owner_reassigned', world.verticalId]),
    );
  });

  it('setVacancyTeamLead writes one team_lead_changed row per moved application and none for a closed one', async () => {
    const world = await committedWorld();
    const vacancyId = await world.addVacancy();
    const moved = [
      await world.addApplication(await world.addCandidate(), vacancyId),
      await world.addApplication(await world.addCandidate(), vacancyId),
    ];
    const closed = await world.addApplication(
      await world.addCandidate(),
      vacancyId,
    );
    const admin = await adminContext();
    await runtimeDb.transaction((tx) =>
      writeApplicationClose(admin, tx, {
        id: closed.id,
        storedVersion: closed.version,
        expectedVersion: closed.version,
        fromStage: 'NEW',
        stage: 'WITHDRAWN',
        reasonCode: null,
        comment: undefined,
        now,
      }),
    );
    const lead = randomUUID();
    await adminDb.insert(schema.appUser).values({
      id: lead,
      authUserId: randomUUID(),
      email: `${lead}@fixture.test`,
      fullName: 'Тімлід стрічки',
      activatedAt: now,
    });
    await adminDb.insert(schema.userRole).values({
      userId: lead,
      role: 'TEAM_LEAD',
      verticalId: world.verticalId,
    });
    const [vacancy] = await adminDb
      .select({ version: schema.vacancy.version })
      .from(schema.vacancy)
      .where(eq(schema.vacancy.id, vacancyId));
    await setVacancyTeamLead(admin, vacancyId, {
      teamLeadId: lead,
      expectedVersion: vacancy!.version,
    });
    const feed = (
      await feedOf([...moved.map((row) => row.id), closed.id])
    ).filter((row) => row.kind === 'team_lead_changed');
    expect(
      feed.map((row) => [row.entityId, row.entityType, row.verticalId]).sort(),
    ).toEqual(
      moved.map((row) => [row.id, 'application', world.verticalId]).sort(),
    );
  });

  it('a stale second item rolls back the feed rows of the first', async () => {
    const world = await committedWorld();
    const vacancyId = await world.addVacancy();
    const rows = [
      await world.addApplication(await world.addCandidate(), vacancyId),
      await world.addApplication(await world.addCandidate(), vacancyId),
    ];
    const replacement = world.headId;
    const admin = await adminContext();
    await expect(
      reassignApplicationOwners(
        admin,
        {
          reason: 'Звільнення рекрутера',
          items: rows.map((row, index) => ({
            applicationId: row.id,
            ownerId: replacement,
            expectedVersion: index === 1 ? row.version + 5 : row.version,
          })),
        },
        randomUUID(),
      ),
    ).rejects.toMatchObject({ status: 409 });
    expect(await feedOf(rows.map((row) => row.id))).toHaveLength(0);
  });

  it('writeApplicationClose writes one stage_changed row and the row dies with a rolled-back transaction', async () => {
    const world = await committedWorld();
    const vacancyId = await world.addVacancy();
    const application = await world.addApplication(
      await world.addCandidate(),
      vacancyId,
    );
    const ctx = contextFor(world.headId, world.verticalId, runtimeDb);
    const close = {
      id: application.id,
      storedVersion: application.version,
      expectedVersion: application.version,
      fromStage: 'NEW' as const,
      stage: 'WITHDRAWN' as const,
      reasonCode: null,
      comment: undefined,
      now,
    };
    await expect(
      runtimeDb.transaction(async (tx) => {
        await writeApplicationClose(ctx, tx, close);
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    expect(await feedOf([application.id])).toHaveLength(0);
    await runtimeDb.transaction((tx) => writeApplicationClose(ctx, tx, close));
    const feed = await feedOf([application.id]);
    expect(feed).toHaveLength(1);
    expect(feed[0]).toMatchObject({
      kind: 'stage_changed',
      verticalId: world.verticalId,
    });
    const [stored] = await adminDb
      .select({ stage: schema.application.stage })
      .from(schema.application)
      .where(eq(schema.application.id, application.id));
    expect(stored?.stage).toBe('WITHDRAWN');
  });

  it('mergeCandidates writes one id-only row per moved application, closed ones included, and none on replay', async () => {
    const merge = await mergeFixture();
    const key = randomUUID();
    await mergeCandidates(merge.ctx, merge.loserId, merge.body, key);
    const rows = await merge.merged();
    expect(rows.map((row) => row.entityId).sort()).toEqual(
      [...merge.ids].sort(),
    );
    for (const row of rows) {
      expect(row).toMatchObject({
        entityType: 'application',
        verticalId: merge.world.verticalId,
        userId: null,
        mutationId: merge.ctx.mutationId,
      });
      expect(Object.keys(row).sort()).toEqual([
        'createdAt',
        'entityId',
        'entityType',
        'id',
        'kind',
        'mutationId',
        'userId',
        'verticalId',
      ]);
    }
    await mergeCandidates(merge.ctx, merge.loserId, merge.body, key);
    expect(await merge.merged()).toHaveLength(2);
    const changed = (entityId: string, kind: string) => ({
      entityType: 'candidate',
      entityId,
      kind,
      verticalId: merge.world.verticalId,
      userId: null,
      mutationId: merge.ctx.mutationId,
    });
    expect(await merge.candidates()).toEqual([
      changed(merge.loserId, 'updated'),
      changed(merge.winnerId, 'updated'),
    ]);
  });

  it('a rolled-back mergeCandidates leaves no feed row', async () => {
    const merge = await mergeFixture();
    await expect(
      runtimeDb.transaction(async (tx) => {
        await mergeCandidates(
          { ...merge.ctx, db: tx },
          merge.loserId,
          merge.body,
          randomUUID(),
        );
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    expect(await merge.merged()).toHaveLength(0);
    expect(await merge.candidates()).toHaveLength(0);
  });
});
