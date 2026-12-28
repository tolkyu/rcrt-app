import { randomUUID } from 'node:crypto';
import { asc, eq, inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FIXED_CLOCK_ISO } from '../../lib/fixed-clock';
import * as schema from '../../server/db/schema';
import { fixedClock, type Clock } from '../../server/domain/clock';
import { DEMO_VERTICALS, demoId, seedDemo } from '../../server/db/seed/index';
import { UPLOAD_TOKEN_TTL_SECONDS } from '../../server/integrations/storage';
import {
  FILES_CLEANUP_JOB,
  runFilesCleanup,
} from '../../server/jobs/files-cleanup';
import { FakeFileStorage } from '../support/file-storage-fake';
import { createTemporaryDatabase } from './temporary-database';

let db: Awaited<ReturnType<typeof createTemporaryDatabase>>;
const appDb = () => drizzle(db.runtime, { schema });
const adminDb = () => drizzle(db.admin, { schema });
const G = DEMO_VERTICALS.gambling;
const NOW = new Date(FIXED_CLOCK_ISO);
const HOUR = 3_600_000;
const uploader = demoId('user:recruiter1.gambling@demo');
let storage: FakeFileStorage;
let day = 0;

const nextDay = () => new Date(NOW.getTime() + (day += 1) * 86_400_000);
const bytes = new Uint8Array([1, 2, 3]);

async function insertFile(
  over: Partial<typeof schema.fileObject.$inferInsert> & {
    status: 'PENDING' | 'READY' | 'REJECTED' | 'PURGED';
    bucket?: 'cv' | 'photo';
  },
) {
  const id = randomUUID();
  const bucket = over.bucket ?? 'cv';
  const purged = over.status === 'PURGED';
  const key = `${G}/${id}`;
  await adminDb()
    .insert(schema.fileObject)
    .values({
      id,
      bucket,
      storageKey: key,
      verticalId: G,
      ownerType: 'candidate',
      ownerId: randomUUID(),
      originalFilename: purged || bucket === 'photo' ? null : 'cv.pdf',
      mimeType: bucket === 'photo' ? 'image/jpeg' : 'application/pdf',
      sizeBytes: 3n,
      uploadedBy: uploader,
      createdAt: NOW,
      completedAt: over.status === 'READY' ? NOW : null,
      purgedAt: purged ? NOW : null,
      ...over,
    });
  storage.put(bucket, key, bytes);
  return { id, key, bucket };
}

const rowOf = async (id: string) =>
  (
    await adminDb()
      .select()
      .from(schema.fileObject)
      .where(eq(schema.fileObject.id, id))
  )[0]!;
const runsOf = () =>
  adminDb()
    .select()
    .from(schema.jobRun)
    .where(eq(schema.jobRun.jobName, FILES_CLEANUP_JOB))
    .orderBy(asc(schema.jobRun.id));
const has = (file: { bucket: string; key: string }) =>
  storage.objects.has(`${file.bucket}/${file.key}`);
const clockAt = (at: Date): Clock => fixedClock(at);
const ago = (at: Date, ms: number) => new Date(at.getTime() - ms);

beforeAll(async () => {
  db = await createTemporaryDatabase();
  await seedDemo(db.source);
}, 120_000);
afterAll(() => db.drop());
beforeEach(async () => {
  storage = new FakeFileStorage();
  await adminDb().delete(schema.jobRun);
});

describe('files-cleanup job [ADR-004, STORY-CAND-01-3, STORY-CAND-01-4]', () => {
  it('stops after a full pending-expiry batch consumes the budget', async () => {
    const at = nextDay();
    const files = await Promise.all(
      Array.from({ length: 101 }, () =>
        insertFile({ status: 'PENDING', createdAt: ago(at, 500 * 24 * HOUR) }),
      ),
    );
    const ready = await insertFile({
      status: 'READY',
      createdAt: ago(at, 501 * 24 * HOUR),
    });
    let elapsed = 0;
    let expiryBatches = 0;
    const clock: Clock = { now: () => new Date(at.getTime() + elapsed) };
    const budgetDb = drizzle(db.runtime, {
      schema,
      logger: {
        logQuery(query: string) {
          if (
            query.includes('skip locked') &&
            query.includes('"file_object"')
          ) {
            expiryBatches += 1;
            elapsed += 45_000;
          }
        },
      },
    });
    expect(await runFilesCleanup(budgetDb, clock, storage)).toEqual({
      status: 'FAILED',
      stats: {
        expiredPending: 100,
        unusedResultFiles: 0,
        unusedOfferFiles: 0,
        removedObjects: 0,
        failedObjects: 0,
      },
    });
    expect(expiryBatches).toBe(1);
    const rows = await adminDb()
      .select()
      .from(schema.fileObject)
      .where(
        inArray(
          schema.fileObject.id,
          files.map((file) => file.id),
        ),
      );
    expect(rows.filter((row) => row.status === 'PURGED')).toHaveLength(100);
    expect(rows.filter((row) => row.status === 'PENDING')).toHaveLength(1);
    expect((await rowOf(ready.id)).status).toBe('READY');
    expect(storage.removed).toEqual([]);
    expect((await runsOf()).at(-1)).toMatchObject({
      status: 'FAILED',
      errorCode: 'TIME_BUDGET',
      stats: {
        expiredPending: 100,
        unusedResultFiles: 0,
        unusedOfferFiles: 0,
        removedObjects: 0,
        failedObjects: 0,
      },
    });
    await expect(
      runFilesCleanup(
        appDb(),
        clockAt(new Date(at.getTime() + 45_001)),
        storage,
      ),
    ).resolves.toMatchObject({ status: 'SUCCEEDED' });
    expect(files.every((file) => !has(file))).toBe(true);
    expect((await rowOf(ready.id)).status).toBe('READY');
  });

  it('purges pending uploads past the upload token lifetime and removes their objects', async () => {
    const at = nextDay();
    const ttl = UPLOAD_TOKEN_TTL_SECONDS * 1000;
    const old = await insertFile({
      status: 'PENDING',
      createdAt: ago(at, ttl + 1000),
    });
    const fresh = await insertFile({
      status: 'PENDING',
      createdAt: ago(at, ttl - 60_000),
    });
    const result = await runFilesCleanup(appDb(), clockAt(at), storage);
    expect(result).toEqual({
      status: 'SUCCEEDED',
      stats: {
        expiredPending: 1,
        unusedResultFiles: 0,
        unusedOfferFiles: 0,
        removedObjects: 1,
        failedObjects: 0,
      },
    });
    expect(await rowOf(old.id)).toMatchObject({
      status: 'PURGED',
      originalFilename: null,
      etag: null,
      purgedAt: at,
      storageDeletedAt: at,
    });
    expect(has(old)).toBe(false);
    expect(await rowOf(fresh.id)).toMatchObject({
      status: 'PENDING',
      storageDeletedAt: null,
    });
    expect(has(fresh)).toBe(true);
  });

  it('removes the object of a rejected upload and keeps its status', async () => {
    const at = nextDay();
    const rejected = await insertFile({ status: 'REJECTED' });
    await runFilesCleanup(appDb(), clockAt(at), storage);
    expect(await rowOf(rejected.id)).toMatchObject({
      status: 'REJECTED',
      storageDeletedAt: at,
    });
    expect(has(rejected)).toBe(false);
  });

  it('waits for the upload link of a rejected file to expire', async () => {
    const at = nextDay();
    const rejected = await insertFile({
      status: 'REJECTED',
      createdAt: new Date(at.getTime() - 60_000),
    });
    await runFilesCleanup(appDb(), clockAt(at), storage);
    expect((await rowOf(rejected.id)).storageDeletedAt).toBeNull();
    const later = nextDay();
    await runFilesCleanup(appDb(), clockAt(later), storage);
    expect((await rowOf(rejected.id)).storageDeletedAt).toEqual(later);
    expect(has(rejected)).toBe(false);
  });

  it('removes the object of a purged original photo and a replaced photo', async () => {
    const at = nextDay();
    const original = await insertFile({ status: 'PURGED', bucket: 'photo' });
    const replaced = await insertFile({ status: 'PURGED', bucket: 'photo' });
    await runFilesCleanup(appDb(), clockAt(at), storage);
    for (const file of [original, replaced]) {
      expect(await rowOf(file.id)).toMatchObject({ storageDeletedAt: at });
      expect(has(file)).toBe(false);
    }
  });

  it('never touches a ready file, even an old one', async () => {
    const at = nextDay();
    const cv = await insertFile({
      status: 'READY',
      createdAt: ago(at, 400 * 24 * HOUR),
    });
    const photo = await insertFile({
      status: 'READY',
      bucket: 'photo',
      createdAt: ago(at, 400 * 24 * HOUR),
    });
    await runFilesCleanup(appDb(), clockAt(at), storage);
    for (const file of [cv, photo]) {
      expect(await rowOf(file.id)).toMatchObject({
        status: 'READY',
        storageDeletedAt: null,
        purgedAt: null,
      });
      expect(has(file)).toBe(true);
    }
    expect(storage.removed).toEqual([]);
  });

  it('treats an object that is already gone as removed', async () => {
    const at = nextDay();
    const rejected = await insertFile({ status: 'REJECTED' });
    storage.objects.delete(`${rejected.bucket}/${rejected.key}`);
    await expect(
      runFilesCleanup(appDb(), clockAt(at), storage),
    ).resolves.toMatchObject({ status: 'SUCCEEDED' });
    expect(await rowOf(rejected.id)).toMatchObject({ storageDeletedAt: at });
  });

  it('records one job run with counts only, keyed by the Kyiv date', async () => {
    const at = new Date('2027-03-05T22:30:00.000Z');
    await insertFile({ status: 'REJECTED' });
    await runFilesCleanup(appDb(), clockAt(at), storage);
    const [run] = await runsOf();
    expect(run).toMatchObject({
      jobName: 'files-cleanup',
      runKey: '2027-03-06',
      status: 'SUCCEEDED',
      attempt: 1,
      startedAt: at,
      finishedAt: at,
      errorCode: null,
      stats: {
        expiredPending: 0,
        unusedResultFiles: 0,
        unusedOfferFiles: 0,
        removedObjects: 1,
        failedObjects: 0,
      },
    });
  });

  it('is idempotent: a second call of the same day does nothing', async () => {
    const at = nextDay();
    await insertFile({ status: 'REJECTED' });
    await runFilesCleanup(appDb(), clockAt(at), storage);
    const later = await insertFile({ status: 'REJECTED' });
    const removedBefore = storage.removed.length;
    await expect(
      runFilesCleanup(appDb(), clockAt(at), storage),
    ).resolves.toEqual({ status: 'SKIPPED' });
    expect(storage.removed).toHaveLength(removedBefore);
    expect(has(later)).toBe(true);
    expect(await runsOf()).toHaveLength(1);
    expect((await runsOf())[0]).toMatchObject({ attempt: 1 });
  });

  it('opens a new run on the next day and picks up what is left', async () => {
    const first = nextDay();
    await runFilesCleanup(appDb(), clockAt(first), storage);
    const later = await insertFile({ status: 'REJECTED' });
    const second = nextDay();
    await expect(
      runFilesCleanup(appDb(), clockAt(second), storage),
    ).resolves.toMatchObject({
      status: 'SUCCEEDED',
      stats: { removedObjects: 1 },
    });
    expect(has(later)).toBe(false);
    expect(await runsOf()).toHaveLength(2);
  });

  it('fails the run when storage is down, keeps the rows and finishes on the retry', async () => {
    const at = nextDay();
    const rejected = await insertFile({ status: 'REJECTED' });
    storage.failRemoves = true;
    await expect(
      runFilesCleanup(appDb(), clockAt(at), storage),
    ).resolves.toEqual({
      status: 'FAILED',
      stats: {
        expiredPending: 0,
        unusedResultFiles: 0,
        unusedOfferFiles: 0,
        removedObjects: 0,
        failedObjects: 1,
      },
    });
    expect(await rowOf(rejected.id)).toMatchObject({ storageDeletedAt: null });
    expect(await runsOf()).toMatchObject([
      { status: 'FAILED', errorCode: 'STORAGE_UNAVAILABLE', attempt: 1 },
    ]);
    storage.failRemoves = false;
    await expect(
      runFilesCleanup(appDb(), clockAt(at), storage),
    ).resolves.toMatchObject({ status: 'SUCCEEDED' });
    expect(await runsOf()).toMatchObject([
      { status: 'SUCCEEDED', errorCode: null, attempt: 2 },
    ]);
    expect(has(rejected)).toBe(false);
  });

  it('skips a run another worker holds and takes over an expired lease', async () => {
    const at = nextDay();
    await insertFile({ status: 'REJECTED' });
    const runKey = at.toISOString().slice(0, 10);
    await adminDb()
      .insert(schema.jobRun)
      .values({
        jobName: FILES_CLEANUP_JOB,
        runKey,
        status: 'RUNNING',
        leaseUntil: new Date(at.getTime() + 5 * 60_000),
        startedAt: at,
      });
    await expect(
      runFilesCleanup(appDb(), clockAt(at), storage),
    ).resolves.toEqual({ status: 'SKIPPED' });
    await adminDb()
      .update(schema.jobRun)
      .set({ leaseUntil: new Date(at.getTime() - 1000) })
      .where(eq(schema.jobRun.runKey, runKey));
    await expect(
      runFilesCleanup(appDb(), clockAt(at), storage),
    ).resolves.toMatchObject({ status: 'SUCCEEDED' });
    expect(await runsOf()).toMatchObject([
      { status: 'SUCCEEDED', attempt: 2, finishedAt: at },
    ]);
  });

  it('works through more than one batch', async () => {
    const at = nextDay();
    const files = await Promise.all(
      Array.from({ length: 230 }, () => insertFile({ status: 'REJECTED' })),
    );
    await expect(
      runFilesCleanup(appDb(), clockAt(at), storage),
    ).resolves.toMatchObject({
      status: 'SUCCEEDED',
      stats: { removedObjects: 230 },
    });
    expect(files.every((file) => !has(file))).toBe(true);
  });

  it('stops inside a batch when the time budget is spent and resumes on the retry', async () => {
    const at = nextDay();
    const files = await Promise.all(
      Array.from({ length: 230 }, () => insertFile({ status: 'REJECTED' })),
    );
    const slow: Clock = {
      now: () => new Date(at.getTime() + storage.removed.length * 1000),
    };
    const first = await runFilesCleanup(appDb(), slow, storage);
    expect(first).toMatchObject({ status: 'FAILED' });
    expect(await runsOf()).toMatchObject([
      { status: 'FAILED', errorCode: 'TIME_BUDGET' },
    ]);
    const done = files.filter((file) => !has(file)).length;
    expect(done).toBeGreaterThan(0);
    expect(done).toBeLessThan(100);
    await expect(
      runFilesCleanup(appDb(), clockAt(at), storage),
    ).resolves.toMatchObject({ status: 'SUCCEEDED' });
    expect(files.every((file) => !has(file))).toBe(true);
    const open = await db.admin`select count(*)::int as n from app.file_object
      where status = 'REJECTED' and storage_deleted_at is null`;
    expect(open[0]?.n).toBe(0);
  });

  it('stops the batch at the first storage outage instead of trying every object', async () => {
    const at = nextDay();
    const files = await Promise.all(
      Array.from({ length: 5 }, () => insertFile({ status: 'REJECTED' })),
    );
    storage.failRemoves = true;
    await expect(
      runFilesCleanup(appDb(), clockAt(at), storage),
    ).resolves.toEqual({
      status: 'FAILED',
      stats: {
        expiredPending: 0,
        unusedResultFiles: 0,
        unusedOfferFiles: 0,
        removedObjects: 0,
        failedObjects: 1,
      },
    });
    expect(await runsOf()).toMatchObject([
      { status: 'FAILED', errorCode: 'STORAGE_UNAVAILABLE' },
    ]);
    storage.failRemoves = false;
    await expect(
      runFilesCleanup(appDb(), clockAt(at), storage),
    ).resolves.toMatchObject({
      status: 'SUCCEEDED',
      stats: { removedObjects: 5 },
    });
    expect(files.every((file) => !has(file))).toBe(true);
  });

  it('marks the run failed when the job crashes and lets the retry finish it', async () => {
    const at = nextDay();
    const rejected = await insertFile({ status: 'REJECTED' });
    let calls = 0;
    const crashing: Clock = {
      now: () => {
        calls += 1;
        if (calls === 3) throw new Error('clock failure');
        return at;
      },
    };
    await expect(runFilesCleanup(appDb(), crashing, storage)).rejects.toThrow(
      'clock failure',
    );
    expect(await runsOf()).toMatchObject([
      { status: 'FAILED', errorCode: 'UNEXPECTED', attempt: 1 },
    ]);
    expect(has(rejected)).toBe(true);
    await expect(
      runFilesCleanup(appDb(), clockAt(at), storage),
    ).resolves.toMatchObject({ status: 'SUCCEEDED' });
    expect(await runsOf()).toMatchObject([{ status: 'SUCCEEDED', attempt: 2 }]);
    expect(has(rejected)).toBe(false);
  });
});
