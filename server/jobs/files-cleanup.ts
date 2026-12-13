import { kyivDate } from '../../lib/kyiv-date';
import { getDb, type DbExecutor } from '../db';
import { systemClock, type Clock } from '../domain/clock';
import { StorageUnavailableError } from '../http/errors';
import { describeError, logger } from '../observability/logger';
import {
  fileStorage,
  UPLOAD_TOKEN_TTL_SECONDS,
  type FileStorage,
} from '../integrations/storage';
import {
  listObjectsToRemove,
  markStorageDeleted,
  purgeExpiredPending,
} from '../repositories/file-cleanup';
import { runJob, type JobOutcome, type JobResult } from './run-job';

export const FILES_CLEANUP_JOB = 'files-cleanup';
const BATCH = 100;
const TIME_BUDGET_MS = 45_000;

async function cleanFiles(
  db: DbExecutor,
  clock: Clock,
  storage: FileStorage,
): Promise<JobOutcome> {
  const deadline = clock.now().getTime() + TIME_BUDGET_MS;
  const createdBefore = new Date(
    clock.now().getTime() - UPLOAD_TOKEN_TTL_SECONDS * 1000,
  );
  let expiredPending = 0;
  let removedObjects = 0;
  let failedObjects = 0;
  const outOfTime = () => clock.now().getTime() >= deadline;
  const timeBudgetFailure = (): JobOutcome => ({
    complete: false,
    stats: { expiredPending, removedObjects, failedObjects },
    errorCode: 'TIME_BUDGET',
  });
  for (;;) {
    if (outOfTime()) return timeBudgetFailure();
    const expired = await purgeExpiredPending(
      db,
      createdBefore,
      clock.now(),
      BATCH,
    );
    expiredPending += expired;
    if (expired < BATCH) break;
  }
  let afterId: string | null = null;
  for (;;) {
    if (outOfTime()) return timeBudgetFailure();
    const batch = await listObjectsToRemove(db, afterId, BATCH);
    for (const file of batch) {
      if (outOfTime()) return timeBudgetFailure();
      try {
        await storage.remove(file.bucket, file.storageKey);
        if (await markStorageDeleted(db, file.id, clock.now()))
          removedObjects += 1;
      } catch (error) {
        failedObjects += 1;
        logger.warn(
          {
            jobName: FILES_CLEANUP_JOB,
            fileId: file.id,
            err: describeError(error),
          },
          'object removal failed',
        );
        if (error instanceof StorageUnavailableError)
          return {
            complete: false,
            stats: { expiredPending, removedObjects, failedObjects },
            errorCode: 'STORAGE_UNAVAILABLE',
          };
      }
    }
    afterId = batch.at(-1)?.id ?? null;
    if (batch.length < BATCH) break;
  }
  const stats = { expiredPending, removedObjects, failedObjects };
  return failedObjects > 0
    ? { complete: false, stats, errorCode: 'STORAGE_UNAVAILABLE' }
    : { complete: true, stats };
}

export function runFilesCleanup(
  db: DbExecutor,
  clock: Clock,
  storage: FileStorage,
): Promise<JobResult> {
  return runJob(db, clock, FILES_CLEANUP_JOB, kyivDate(clock.now()), () =>
    cleanFiles(db, clock, storage),
  );
}

export const runFilesCleanupNow = () =>
  runFilesCleanup(getDb(), systemClock, fileStorage());
