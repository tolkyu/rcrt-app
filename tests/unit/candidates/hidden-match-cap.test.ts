import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DbExecutor } from '@/server/db';
import { logger } from '@/server/observability/logger';
import {
  decrementRateLimitBucket,
  incrementRateLimitBuckets,
  readRateLimitBucket,
} from '@/server/repositories/rate-limit';
import { reserveHiddenMatch } from '@/server/security/rate-limit';
import { releaseSlot } from '@/server/services/candidate-duplicate';

vi.mock('@/server/repositories/rate-limit', () => ({
  decrementRateLimitBucket: vi.fn(),
  incrementRateLimitBuckets: vi.fn(),
  readRateLimitBucket: vi.fn(),
}));

const db = {} as DbExecutor;
const secret = 'a'.repeat(40);
const now = new Date('2026-11-16T08:00:00Z');
const userId = '00000000-0000-4000-8000-000000000001';

const counts = (hidden: number, capped = 1) =>
  vi
    .mocked(incrementRateLimitBuckets)
    .mockResolvedValueOnce([{ key: 'hidden', count: hidden }])
    .mockResolvedValueOnce([{ key: 'capped', count: capped }]);

beforeEach(() => {
  vi.resetAllMocks();
});

describe('cap audit follows the kept count [CAND-02-1, D140]', () => {
  it('reports the first cap when the refund leaves the bucket at the limit', async () => {
    counts(21);
    vi.mocked(readRateLimitBucket).mockResolvedValue(20);
    const result = await reserveHiddenMatch(db, now, secret, userId);
    expect(result).toMatchObject({ firstCapped: true });
    expect(decrementRateLimitBucket).toHaveBeenCalledTimes(1);
    expect(incrementRateLimitBuckets).toHaveBeenCalledTimes(2);
  });

  it('does not report the cap again once it was counted', async () => {
    counts(21, 2);
    vi.mocked(readRateLimitBucket).mockResolvedValue(20);
    const result = await reserveHiddenMatch(db, now, secret, userId);
    expect(result).toMatchObject({ firstCapped: false });
  });

  it('refuses without a cap audit when a burst left fewer than 20 slots kept', async () => {
    counts(21);
    vi.mocked(readRateLimitBucket).mockResolvedValue(19);
    const result = await reserveHiddenMatch(db, now, secret, userId);
    expect(result).toMatchObject({ firstCapped: false });
    expect(incrementRateLimitBuckets).toHaveBeenCalledTimes(1);
  });

  it('hands out a slot below the limit without reading the bucket again', async () => {
    counts(19);
    const result = await reserveHiddenMatch(db, now, secret, userId);
    expect(result).toHaveProperty('slot');
    expect(readRateLimitBucket).not.toHaveBeenCalled();
  });
});

describe('slot refund is best effort [CAND-02-1]', () => {
  it('swallows a failed refund and logs a constant message without the error text', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {});
    const failure = new Error('refund for olena@example.com failed');
    await expect(
      releaseSlot({ release: () => Promise.reject(failure) }),
    ).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledWith(
      { err: { name: 'Error' } },
      'Duplicate slot refund failed',
    );
    expect(JSON.stringify(error.mock.calls)).not.toContain('olena');
  });

  it('refunds a held slot once and ignores a missing one', async () => {
    const release = vi.fn().mockResolvedValue(undefined);
    await releaseSlot({ release });
    await releaseSlot(null);
    expect(release).toHaveBeenCalledTimes(1);
  });
});
