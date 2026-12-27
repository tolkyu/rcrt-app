import { describe, expect, it } from 'vitest';
import {
  isUnfinishedPolygraph,
  POLYGRAPH_STATUSES,
} from '@/lib/polygraph-options';
import { isOpenAttempt } from '@/server/domain/polygraph/attempt';
import { polygraphState } from '@/server/domain/polygraph/state';

const clock = { now: () => new Date('2026-12-08T09:00:00.000Z') };

describe('unfinished polygraph [PIPE-06]', () => {
  it.each(
    POLYGRAPH_STATUSES.flatMap((status) =>
      [true, false].map((canReadReturn) => [status, canReadReturn] as const),
    ),
  )('agrees with the open statuses for %s', (status, canReadReturn) => {
    const state = polygraphState(
      { status, scheduledAt: null },
      clock,
      canReadReturn,
    );
    expect(isUnfinishedPolygraph({ state })).toBe(isOpenAttempt(status));
  });

  it('is false without an attempt', () => {
    expect(isUnfinishedPolygraph(undefined)).toBe(false);
    expect(isUnfinishedPolygraph(null)).toBe(false);
  });
});
