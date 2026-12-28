import { drizzle } from 'drizzle-orm/postgres-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runFilesCleanup } from '../../../server/jobs/files-cleanup';
import * as schema from '../../../server/db/schema';
import {
  claimJobRun,
  finishJobRun,
} from '../../../server/repositories/job-run';
import {
  listObjectsToRemove,
  markStorageDeleted,
  purgeExpiredPending,
  purgeUnusedOfferFiles,
  purgeUnusedResultFiles,
} from '../../../server/repositories/file-cleanup';
import { FakeFileStorage } from '../../support/file-storage-fake';

vi.mock('../../../server/repositories/job-run', () => ({
  claimJobRun: vi.fn(),
  finishJobRun: vi.fn(),
}));
vi.mock('../../../server/repositories/file-cleanup', () => ({
  listObjectsToRemove: vi.fn(),
  markStorageDeleted: vi.fn(),
  purgeExpiredPending: vi.fn(),
  purgeUnusedOfferFiles: vi.fn(),
  purgeUnusedResultFiles: vi.fn(),
}));

const db = drizzle.mock({ schema });
const base = Date.UTC(2026, 11, 12, 8);
let elapsed = 0;
const clock = { now: () => new Date(base + elapsed) };
let storage: FakeFileStorage;

beforeEach(() => {
  vi.resetAllMocks();
  elapsed = 0;
  storage = new FakeFileStorage();
  vi.mocked(claimJobRun).mockResolvedValue(1n);
  vi.mocked(finishJobRun).mockResolvedValue(undefined);
  vi.mocked(purgeExpiredPending).mockResolvedValue(0);
  vi.mocked(purgeUnusedResultFiles).mockResolvedValue(0);
  vi.mocked(purgeUnusedOfferFiles).mockResolvedValue(0);
  vi.mocked(listObjectsToRemove).mockResolvedValue([]);
  vi.mocked(markStorageDeleted).mockResolvedValue(true);
});

const stats = (expiredPending: number, removedObjects = 0) => ({
  expiredPending,
  unusedResultFiles: 0,
  unusedOfferFiles: 0,
  removedObjects,
  failedObjects: 0,
});

describe('actual cleanup job budget with repository ports [ADR-004]', () => {
  it.each([45000, 46000])(
    'stops after a full expiry batch consumes %i ms',
    async (duration) => {
      vi.mocked(purgeExpiredPending).mockImplementationOnce(async () => {
        elapsed += duration;
        return 100;
      });
      expect(await runFilesCleanup(db, clock, storage)).toEqual({
        status: 'FAILED',
        stats: stats(100),
      });
      expect(purgeExpiredPending).toHaveBeenCalledTimes(1);
      expect(listObjectsToRemove).not.toHaveBeenCalled();
      expect(markStorageDeleted).not.toHaveBeenCalled();
      expect(storage.removed).toEqual([]);
      expect(finishJobRun).toHaveBeenCalledWith(
        db,
        1n,
        expect.objectContaining({
          status: 'FAILED',
          errorCode: 'TIME_BUDGET',
          stats: stats(100),
        }),
      );
    },
  );

  it('does not fetch removal rows after a short expiry batch exhausts the budget', async () => {
    vi.mocked(purgeExpiredPending).mockImplementationOnce(async () => {
      elapsed += 45000;
      return 7;
    });
    expect(await runFilesCleanup(db, clock, storage)).toEqual({
      status: 'FAILED',
      stats: stats(7),
    });
    expect(listObjectsToRemove).not.toHaveBeenCalled();
  });

  it('stops before another removal fetch when a full removal batch consumes the budget', async () => {
    const rows = Array.from(
      { length: 100 },
      (_, index): Awaited<ReturnType<typeof listObjectsToRemove>>[number] => ({
        id: `file-${index}`,
        bucket: 'photo',
        storageKey: `v/${index}`,
      }),
    );
    vi.mocked(listObjectsToRemove).mockResolvedValueOnce(rows);
    let marked = 0;
    vi.mocked(markStorageDeleted).mockImplementation(async () => {
      if (++marked === 100) elapsed += 45000;
      return true;
    });
    expect(await runFilesCleanup(db, clock, storage)).toEqual({
      status: 'FAILED',
      stats: stats(0, 100),
    });
    expect(listObjectsToRemove).toHaveBeenCalledTimes(1);
    expect(storage.removed).toHaveLength(100);
    expect(finishJobRun).toHaveBeenCalledWith(
      db,
      1n,
      expect.objectContaining({
        errorCode: 'TIME_BUDGET',
        stats: stats(0, 100),
      }),
    );
  });

  it('finishes bounded batches successfully and preserves accumulated counts', async () => {
    vi.mocked(purgeExpiredPending).mockImplementationOnce(async () => {
      elapsed += 1000;
      return 100;
    });
    vi.mocked(purgeExpiredPending).mockImplementationOnce(async () => {
      elapsed += 1000;
      return 7;
    });
    vi.mocked(listObjectsToRemove).mockResolvedValueOnce([
      { id: 'file-1', bucket: 'photo', storageKey: 'v/1' },
    ]);
    expect(await runFilesCleanup(db, clock, storage)).toEqual({
      status: 'SUCCEEDED',
      stats: stats(107, 1),
    });
    expect(purgeExpiredPending).toHaveBeenCalledTimes(2);
    expect(listObjectsToRemove).toHaveBeenCalledTimes(1);
    expect(finishJobRun).toHaveBeenCalledWith(
      db,
      1n,
      expect.objectContaining({
        status: 'SUCCEEDED',
        errorCode: null,
        stats: stats(107, 1),
      }),
    );
  });
});
