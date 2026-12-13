import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, describe, expect, it } from 'vitest';
import { CV_TYPES } from '../../lib/file-content';
import type { DbExecutor } from '../../server/db';
import * as schema from '../../server/db/schema';
import {
  completeUpload,
  createUploadIntent,
} from '../../server/services/candidate-file';
import { mergeCandidates } from '../../server/services/candidate-merge';
import { FakeFileStorage } from '../support/file-storage-fake';
import { contextFor } from '../support/vacancy-write-harness';
import { connectTestDatabase, testDatabaseUrls } from './database';

const urls = testDatabaseUrls();
const admin = connectTestDatabase(urls.migration);
const observer = connectTestDatabase(urls.migration);
const first = connectTestDatabase(urls.runtime);
const second = connectTestDatabase(urls.runtime);
const adminDb = drizzle(admin, { schema });
const firstDb = drizzle(first, { schema });
const secondDb = drizzle(second, { schema });
const PDF = new TextEncoder().encode('%PDF-1.7\n%%EOF');
const now = new Date('2026-11-16T08:00:00Z');

afterAll(() =>
  Promise.all([admin.end(), observer.end(), first.end(), second.end()]),
);

function gate() {
  const callbacks: (() => void)[] = [];
  const wait = new Promise<void>((resolve) => callbacks.push(resolve));
  return { wait, open: () => callbacks.forEach((resolve) => resolve()) };
}

async function blocked(waiter: number, holder: number, query: string) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const [row] = await observer<{ blocked: boolean; query: string }[]>`
      select ${holder} = any(pg_blocking_pids(${waiter})) as blocked, query
      from pg_stat_activity where pid = ${waiter}
    `;
    if (row?.blocked && row.query.toLowerCase().includes(query)) return;
  }
  throw new Error('Expected native lock barrier was not reached');
}

async function world() {
  const verticalId = randomUUID();
  const userId = randomUUID();
  const otherUserId = randomUUID();
  await adminDb
    .insert(schema.vertical)
    .values({ id: verticalId, name: verticalId });
  const roles = [{ role: 'HEAD_RECRUITER', verticalId }];
  for (const id of [userId, otherUserId]) {
    await adminDb.insert(schema.appUser).values({
      id,
      email: `${id}@fixture.test`,
      fullName: 'Merge upload',
      activatedAt: now,
    });
    await adminDb
      .insert(schema.userRole)
      .values({ userId: id, role: 'HEAD_RECRUITER', verticalId });
  }
  const ids = [randomUUID(), randomUUID()];
  for (const [index, id] of ids.entries()) {
    await adminDb.insert(schema.candidate).values({
      id,
      verticalId,
      fullName: 'Candidate',
      searchName: 'candidate',
      sourcerId: userId,
      ownerId: userId,
      sourcerSince: now,
      lastActivityAt: now,
      createdAt: new Date(Date.UTC(2026, 9, index + 1)),
      createdBy: userId,
    });
  }
  const older = ids[0]!;
  const newer = ids[1]!;
  const storage = new FakeFileStorage();
  const ctx = (db: DbExecutor, actor = userId) =>
    contextFor(db, actor, roles, { now });
  const pending = async (candidateId: string, actor = userId) => {
    const result = await createUploadIntent(
      ctx(firstDb, actor),
      {
        purpose: 'cv',
        entityType: 'candidate',
        entityId: candidateId,
        filename: 'cv.pdf',
        mime: CV_TYPES.pdf.mime,
        size: PDF.length,
      },
      storage,
    );
    storage.put('cv', `${verticalId}/${result.fileId}`, PDF);
    return result.fileId;
  };
  const finish = (fileId: string, db: DbExecutor = secondDb, actor = userId) =>
    completeUpload(ctx(db, actor), fileId, storage);
  const merge = (db: DbExecutor = firstDb) =>
    mergeCandidates(
      ctx(db),
      newer,
      {
        intoCandidateId: older,
        expectedVersion: 1,
        intoExpectedVersion: 1,
        reason: 'Duplicate',
      },
      randomUUID(),
    );
  const [a] = await first<{ pid: number }[]>`select pg_backend_pid() as pid`;
  const [b] = await second<{ pid: number }[]>`select pg_backend_pid() as pid`;
  if (!a || !b) throw new Error('Missing native connection pid');
  return {
    older,
    newer,
    pending,
    finish,
    merge,
    otherUserId,
    firstPid: a.pid,
    secondPid: b.pid,
  };
}

const links = (candidateId: string) =>
  adminDb
    .select({
      fileId: schema.candidateFile.fileObjectId,
      version: schema.candidateFile.version,
    })
    .from(schema.candidateFile)
    .where(eq(schema.candidateFile.candidateId, candidateId))
    .orderBy(asc(schema.candidateFile.version));

async function uploadedEffects(fileId: string) {
  return Promise.all([
    adminDb
      .select()
      .from(schema.entityEvent)
      .where(
        and(
          eq(schema.entityEvent.subjectId, fileId),
          eq(schema.entityEvent.type, 'candidate.file_uploaded'),
        ),
      ),
    adminDb
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.entityId, fileId),
          eq(schema.auditLog.action, 'candidate.file_uploaded'),
        ),
      ),
  ]);
}

describe('merge versus CV completion native locks [CAND-02-3,CAND-01-3]', () => {
  it.each(['winner', 'loser'])(
    'holds the candidate before the pending file for %s completion',
    async (side) => {
      const w = await world();
      for (const candidateId of [w.older, w.newer]) {
        await w.finish(await w.pending(candidateId), firstDb);
      }
      const fileId = await w.pending(side === 'winner' ? w.older : w.newer);
      const ready = gate();
      const release = gate();
      const merging = Promise.allSettled([
        firstDb.transaction(async (tx) => {
          const result = await w.merge(tx);
          ready.open();
          await release.wait;
          return result;
        }),
      ]);
      let completing: ReturnType<typeof Promise.allSettled> | undefined;
      try {
        await Promise.race([
          ready.wait,
          merging.then(() => {
            throw new Error('Merge failed before barrier');
          }),
        ]);
        completing = Promise.allSettled([w.finish(fileId)]);
        await blocked(w.secondPid, w.firstPid, 'for no key update');
        await observer.begin(async (tx) => {
          await tx`select id from app.file_object where id = ${fileId}::uuid for update nowait`;
        });
      } finally {
        release.open();
        await merging;
        await completing;
      }
      expect(await merging).toMatchObject([{ status: 'fulfilled' }]);
      if (side === 'winner') {
        expect(await completing).toMatchObject([
          { status: 'fulfilled', value: { version: 3 } },
        ]);
        expect((await links(w.older)).map((row) => row.version)).toEqual([
          1, 2, 3,
        ]);
        for (const rows of await uploadedEffects(fileId))
          expect(rows).toHaveLength(1);
      } else {
        expect(await completing).toMatchObject([
          { status: 'rejected', reason: { status: 404, code: 'NOT_FOUND' } },
        ]);
        const [row] = await adminDb
          .select()
          .from(schema.fileObject)
          .where(eq(schema.fileObject.id, fileId));
        expect(row?.status).toBe('PENDING');
        expect((await links(w.older)).map((link) => link.version)).toEqual([
          1, 2,
        ]);
        for (const rows of await uploadedEffects(fileId))
          expect(rows).toHaveLength(0);
      }
      expect(await links(w.newer)).toHaveLength(0);
    },
  );

  it('moves the new file when CV completion owns the loser before merge', async () => {
    const w = await world();
    const fileId = await w.pending(w.newer);
    const ready = gate();
    const release = gate();
    const completing = Promise.allSettled([
      firstDb.transaction(async (tx) => {
        const result = await w.finish(fileId, tx);
        ready.open();
        await release.wait;
        return result;
      }),
    ]);
    let merging: ReturnType<typeof Promise.allSettled> | undefined;
    try {
      await Promise.race([
        ready.wait,
        completing.then(() => {
          throw new Error('Upload failed before barrier');
        }),
      ]);
      merging = Promise.allSettled([w.merge(secondDb)]);
      await blocked(w.secondPid, w.firstPid, 'for no key update');
    } finally {
      release.open();
      await completing;
      await merging;
    }
    expect(await completing).toMatchObject([
      { status: 'fulfilled', value: { version: 1 } },
    ]);
    expect(await merging).toMatchObject([
      { status: 'fulfilled', value: { id: w.older } },
    ]);
    expect(await links(w.newer)).toHaveLength(0);
    expect(await links(w.older)).toEqual([{ fileId, version: 1 }]);
    for (const rows of await uploadedEffects(fileId))
      expect(rows).toHaveLength(1);
  });

  it('serializes two CV completions at the candidate row with distinct versions', async () => {
    const w = await world();
    const a = await w.pending(w.older);
    const b = await w.pending(w.older, w.otherUserId);
    const ready = gate();
    const release = gate();
    const completing = Promise.allSettled([
      firstDb.transaction(async (tx) => {
        const result = await w.finish(a, tx);
        ready.open();
        await release.wait;
        return result;
      }),
    ]);
    let other: ReturnType<typeof Promise.allSettled> | undefined;
    try {
      await Promise.race([
        ready.wait,
        completing.then(() => {
          throw new Error('Upload failed before barrier');
        }),
      ]);
      other = Promise.allSettled([w.finish(b, secondDb, w.otherUserId)]);
      await blocked(w.secondPid, w.firstPid, 'for no key update');
    } finally {
      release.open();
      await completing;
      await other;
    }
    expect(await completing).toMatchObject([
      { status: 'fulfilled', value: { version: 1 } },
    ]);
    expect(await other).toMatchObject([
      { status: 'fulfilled', value: { version: 2 } },
    ]);
    expect(await links(w.older)).toEqual([
      { fileId: a, version: 1 },
      { fileId: b, version: 2 },
    ]);
    for (const fileId of [a, b]) {
      for (const rows of await uploadedEffects(fileId))
        expect(rows).toHaveLength(1);
    }
    const rows = await adminDb
      .select()
      .from(schema.fileObject)
      .where(inArray(schema.fileObject.id, [a, b]));
    expect(rows.map((row) => row.status)).toEqual(['READY', 'READY']);
  });
});
