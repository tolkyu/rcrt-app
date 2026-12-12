import { afterEach, describe, expect, it, vi } from 'vitest';
import { FIXED_CLOCK_ISO } from '../../../lib/fixed-clock';
import { ageCaches } from '../../e2e/support/vacancy-gallery';

function galleryPage(initialTime: number) {
  let browserTime = initialTime;
  const advances: number[] = [];
  const alignments: number[] = [];
  return {
    advances,
    alignments,
    now: () => browserTime,
    evaluate: async () => browserTime,
    clock: {
      async setSystemTime(time: number | Date) {
        browserTime = time instanceof Date ? time.getTime() : time;
        alignments.push(browserTime);
      },
      async fastForward(duration: number | string) {
        if (typeof duration !== 'number')
          throw new Error('Numeric duration required');
        advances.push(duration);
        browserTime += duration;
      },
    },
  };
}

afterEach(() => vi.useRealTimers());

describe('gallery cache aging without signed int32 overflow [CLOCK-INT32]', () => {
  it.each(['2026-12-12T08:00:00.000Z', '2030-12-12T08:00:00.000Z'])(
    'uses a bounded timer advance and ages current hydrated data on %s',
    async (iso) => {
      const hydratedAt = Date.parse(iso);
      vi.useFakeTimers();
      vi.setSystemTime(hydratedAt);
      const page = galleryPage(Date.parse(FIXED_CLOCK_ISO));

      await ageCaches(page);

      expect(page.advances).toEqual([61_000]);
      expect(page.alignments).toEqual([hydratedAt]);
      expect(page.now() - hydratedAt).toBeGreaterThan(60_000);
    },
  );

  it('ages data fetched in each theme without moving an already advanced clock backwards', async () => {
    const wallTime = Date.parse('2030-12-12T08:00:00.000Z');
    vi.useFakeTimers();
    vi.setSystemTime(wallTime);
    const page = galleryPage(Date.parse(FIXED_CLOCK_ISO));

    for (const theme of ['light', 'dark', 'light']) {
      const hydratedAt = Math.max(wallTime, page.now());
      await ageCaches(page);
      expect(page.now() - hydratedAt, theme).toBeGreaterThan(60_000);
    }

    expect(page.advances).toEqual([61_000, 61_000, 61_000]);
    expect(page.alignments).toEqual([
      wallTime,
      wallTime + 61_000,
      wallTime + 122_000,
    ]);
  });
});
