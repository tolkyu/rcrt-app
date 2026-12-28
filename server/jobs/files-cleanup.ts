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
  purgeUnusedOfferFiles,
  purgeUnusedResultFiles,
} from '../repositories/file-cleanup';
import { runJob, type JobOutcome, type JobResult } from './run-job';

export const FILES_CLEANUP_JOB = 'files-cleanup';
const BATCH = 100;
const UNUSED_FILE_MS = 24 * 60 * 60 * 1000;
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
  let unusedResultFiles = 0;
  let unusedOfferFiles = 0;
  let removedObjects = 0;
  let failedObjects = 0;
  const stats = () => ({
    expiredPending,
    unusedResultFiles,
    unusedOfferFiles,
    removedObjects,
    failedObjects,
  });
  const outOfTime = () => clock.now().getTime() >= deadline;
  const timeBudgetFailure = (): JobOutcome => ({
    complete: false,
    stats: stats(),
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
  const unusedBefore = new Date(clock.now().getTime() - UNUSED_FILE_MS);
  for (;;) {
    if (outOfTime()) return timeBudgetFailure();
    const unused = await purgeUnusedResultFiles(
      db,
      unusedBefore,
      clock.now(),
      BATCH,
    );
    unusedResultFiles += unused;
    if (unused < BATCH) break;
  }
  for (;;) {
    if (outOfTime()) return timeBudgetFailure();
    const unused = await purgeUnusedOfferFiles(
      db,
      unusedBefore,
      clock.now(),
      BATCH,
    );
    unusedOfferFiles += unused;
    if (unused < BATCH) break;
  }
  let afterId: string | null = null;
  for (;;) {
    if (outOfTime()) return timeBudgetFailure();
    const batch = await listObjectsToRemove(db, createdBefore, afterId, BATCH);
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
            stats: stats(),
            errorCode: 'STORAGE_UNAVAILABLE',
          };
      }
    }
    afterId = batch.at(-1)?.id ?? null;
    if (batch.length < BATCH) break;
  }
  return failedObjects > 0
    ? { complete: false, stats: stats(), errorCode: 'STORAGE_UNAVAILABLE' }
    : { complete: true, stats: stats() };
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
