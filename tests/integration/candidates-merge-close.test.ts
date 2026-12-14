import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import type { DbExecutor } from '../../server/db';
import * as schema from '../../server/db/schema';
import {
  rejectApplication,
  withdrawApplication,
} from '../../server/services/application-close';
import { mergeCandidates } from '../../server/services/candidate-merge';
import {
  adminDb,
  applicationsOf,
  closeCommitted,
  committedWorld,
  now,
  runtimeDb,
} from '../support/committed-world';
import { whileHeld } from '../support/held-write';
import { contextFor } from '../support/vacancy-write-harness';

afterAll(closeCommitted);

async function duplicates() {
  const world = await committedWorld();
  const older = await world.addCandidate();
  const newer = await world.addCandidate();
  const vacancyId = await world.addVacancy();
  const app = await world.addApplication(newer, vacancyId);
  const roles = (role: 'HEAD_RECRUITER' | 'RECRUITER') => [
    { role, verticalId: world.verticalId },
  ];
  const merge = (db: DbExecutor = runtimeDb) =>
    mergeCandidates(
      contextFor(db, world.headId, roles('HEAD_RECRUITER'), { now }),
      newer,
      {
        intoCandidateId: older,
        expectedVersion: 1,
        intoExpectedVersion: 1,
        reason: 'Дублікат',
      },
      randomUUID(),
    );
  const recruiter = (db: DbExecutor = runtimeDb) =>
    contextFor(db, world.recruiterId, roles('RECRUITER'), { now });
  const reject = (expectedVersion: number, db?: DbExecutor) =>
    rejectApplication(
      recruiter(db),
      app.id,
      { expectedVersion, reasonCode: 'DUPLICATE' },
      randomUUID(),
    );
  const withdraw = (expectedVersion: number) =>
    withdrawApplication(recruiter(), app.id, { expectedVersion }, randomUUID());
  return { older, newer, vacancyId, app, merge, reject, withdraw };
}

const stageChanges = (applicationId: string) =>
  adminDb
    .select({ candidateId: schema.entityEvent.candidateId })
    .from(schema.entityEvent)
    .where(
      and(
        eq(schema.entityEvent.applicationId, applicationId),
        eq(schema.entityEvent.type, 'application.stage_changed'),
      ),
    );

const countsOf = async (vacancyId: string) =>
  Object.fromEntries(
    (
      await adminDb
        .select()
        .from(schema.vacancyStageCount)
        .where(eq(schema.vacancyStageCount.vacancyId, vacancyId))
    ).map((row) => [row.stage, row.count]),
  );

describe('merge versus closing an application of the duplicate [CAND-02-3, CAND-03-4, D142]', () => {
  it('moves the open application first and answers the waiting close 409 STALE_STATE', async () => {
    const w = await duplicates();
    const result = await whileHeld(w.merge, () => w.reject(1));
    expect(result.first.status).toBe('fulfilled');
    expect(result.second).toMatchObject({
      status: 'rejected',
      reason: { status: 409, code: 'STALE_STATE' },
    });
    expect(await applicationsOf(w.older)).toMatchObject([
      { id: w.app.id, stage: 'NEW', version: 2, closedAt: null },
    ]);
    expect(await applicationsOf(w.newer)).toHaveLength(0);
    expect(await stageChanges(w.app.id)).toHaveLength(0);
    expect(await countsOf(w.vacancyId)).toEqual({ NEW: 1 });
  });

  it('closes the application first and then moves the closed one to A with its stage and event', async () => {
    const w = await duplicates();
    const result = await whileHeld((db) => w.reject(1, db), w.merge);
    expect(result.first.status).toBe('fulfilled');
    expect(result.second).toMatchObject({ status: 'fulfilled' });
    expect(await applicationsOf(w.older)).toMatchObject([
      { id: w.app.id, stage: 'REJECTED', version: 3 },
    ]);
    expect(await applicationsOf(w.newer)).toHaveLength(0);
    expect(await stageChanges(w.app.id)).toEqual([{ candidateId: w.newer }]);
    expect(await countsOf(w.vacancyId)).toEqual({ NEW: 0, REJECTED: 1 });
  });

  it('closes a moved application on A with its new version', async () => {
    const w = await duplicates();
    await w.merge();
    await expect(w.withdraw(2)).resolves.toMatchObject({
      id: w.app.id,
      candidateId: w.older,
      stage: 'WITHDRAWN',
    });
    expect(await stageChanges(w.app.id)).toEqual([{ candidateId: w.older }]);
    expect(await countsOf(w.vacancyId)).toEqual({ NEW: 0, WITHDRAWN: 1 });
  });
});
