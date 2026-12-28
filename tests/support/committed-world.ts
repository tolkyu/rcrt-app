import { randomUUID } from 'node:crypto';
import { and, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { connectTestDatabase, testDatabaseUrls } from '../integration/database';

export const urls = testDatabaseUrls();
export const admin = connectTestDatabase(urls.migration);
export const adminDb = drizzle(admin, { schema });
export const runtime = postgres(urls.runtime, { max: 6, prepare: false });
export const runtimeDb = drizzle(runtime, { schema });
export const clock = { now: () => new Date('2026-11-16T08:00:00Z') };
export const now = clock.now();

const committedVerticals: string[] = [];

export const closeCommitted = async () => {
  try {
    if (committedVerticals.length > 0)
      await adminDb
        .update(schema.application)
        .set({ handoverOffer: null })
        .where(
          and(
            inArray(schema.application.verticalId, committedVerticals),
            isNotNull(schema.application.handoverOffer),
          ),
        );
  } finally {
    await Promise.all([admin.end(), runtime.end()]);
  }
};

export function contextFor(
  userId: string,
  verticalId: string,
  db = runtimeDb,
  role: 'RECRUITER' | 'HEAD_RECRUITER' | 'HEAD_HR' = 'RECRUITER',
) {
  const ctx: RequestContext = {
    identity: {
      authUserId: randomUUID(),
      sessionId: randomUUID(),
      aal: 'aal1',
    },
    auth: buildAuthContext({
      userId: userId as UserId,
      roles: [{ role, verticalId }],
      aal: 'aal1',
      timezone: 'Europe/Kyiv',
    }),
    db,
    clock,
    requestId: randomUUID(),
    ip: null,
    userAgent: null,
    mutationId: null,
  };
  return ctx;
}

export async function committedWorld() {
  const verticalId = randomUUID();
  const recruiterId = randomUUID();
  const headId = randomUUID();
  const positionId = randomUUID();
  committedVerticals.push(verticalId);
  await adminDb
    .insert(schema.vertical)
    .values({ id: verticalId, name: `Гонка ${verticalId}` });
  for (const [id, role] of [
    [recruiterId, 'RECRUITER'],
    [headId, 'HEAD_RECRUITER'],
  ] as const) {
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
  }
  await adminDb.insert(schema.position).values({
    id: positionId,
    verticalId,
    name: `Медіабаєр ${positionId}`,
    nameKey: `mediabayer-${positionId}`,
    createdBy: headId,
  });
  const addVacancy = async () => {
    const id = randomUUID();
    await adminDb.insert(schema.vacancy).values({
      id,
      title: 'Медіабаєр — Facebook',
      verticalId,
      positionId,
      createdBy: headId,
      recruiterInitiated: true,
      status: 'OPEN',
      openedAt: now,
    });
    return id;
  };
  const addCandidate = async () => {
    const id = randomUUID();
    await adminDb.insert(schema.candidate).values({
      id,
      fullName: 'Катерина Бойко',
      searchName: 'катерина бойко',
      verticalId,
      sourcerId: recruiterId,
      ownerId: recruiterId,
      sourcerSince: new Date('2026-11-01T00:00:00Z'),
      lastActivityAt: new Date('2026-11-01T00:00:00Z'),
      createdBy: recruiterId,
    });
    return id;
  };
  const addApplication = async (
    candidateId: string,
    vacancyId: string,
    ownerId: string = recruiterId,
  ) => {
    const [row] = await adminDb
      .insert(schema.application)
      .values({
        candidateId,
        vacancyId,
        verticalId,
        positionId,
        ownerId,
        sourcerId: recruiterId,
        sourceType: 'DIRECT',
        stageEnteredAt: now,
        lastActivityAt: now,
        createdBy: recruiterId,
      })
      .returning();
    await adminDb
      .insert(schema.vacancyStageCount)
      .values({ vacancyId, stage: 'NEW', count: 1 })
      .onConflictDoUpdate({
        target: [
          schema.vacancyStageCount.vacancyId,
          schema.vacancyStageCount.stage,
        ],
        set: { count: sql`${schema.vacancyStageCount.count} + 1` },
      });
    return row!;
  };
  return {
    verticalId,
    recruiterId,
    headId,
    positionId,
    addVacancy,
    addCandidate,
    addApplication,
  };
}

export async function commitMergeMove(
  tx: postgres.TransactionSql,
  move: {
    readonly applicationId: string;
    readonly loserId: string;
    readonly winnerId: string;
    readonly versionStep: 0 | 1;
  },
) {
  await tx`update app.application set candidate_id = ${move.winnerId}, version = version + ${move.versionStep} where id = ${move.applicationId}`;
  await tx`update app.candidate set merged_into_id = ${move.winnerId}, deleted_at = now(), deleted_by = created_by, delete_reason = 'merged' where id = ${move.loserId}`;
}

export const applicationsOf = (candidateId: string) =>
  adminDb
    .select()
    .from(schema.application)
    .where(eq(schema.application.candidateId, candidateId));
