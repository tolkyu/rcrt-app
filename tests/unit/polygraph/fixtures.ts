import { fixedClock } from '@/server/domain/clock';
import type { PolygraphAttemptFacts } from '@/server/domain/polygraph/attempt';

export const NOW = new Date('2027-01-14T09:00:00Z');
export const clock = fixedClock(NOW);
export const at = (ms: number) => new Date(NOW.getTime() + ms);
export const PAST = at(-60_000);
export const FUTURE = at(60_000);

export const attempt = (
  overrides: Partial<PolygraphAttemptFacts> = {},
): PolygraphAttemptFacts => ({
  status: 'ASSIGNED',
  hrUserId: 'hr-1',
  locationId: 'place-1',
  city: 'Київ',
  address: 'вул. Тестова, 1',
  directions: 'Другий поверх',
  scheduledAt: null,
  cancelledAt: null,
  result: null,
  ...overrides,
});
