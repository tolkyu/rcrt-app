import { describe, expect, it } from 'vitest';
import { isRehireBlocked } from '@/server/domain/bonus/rehire';

describe('isRehireBlocked [BONUS-11]', () => {
  it.each<[boolean, string | null, string, boolean]>([
    [false, null, '2026-11-01', false],
    [false, '2026-10-01', '2026-11-01', false],
    [true, null, '2026-11-01', true],
    [true, '2025-11-02', '2026-11-01', true],
    [true, '2025-11-02', '2026-11-02', false],
    [true, '2025-11-02', '2027-01-01', false],
    [true, '2024-02-29', '2025-02-27', true],
    [true, '2024-02-29', '2025-02-28', false],
  ])('flag %s, left %s, added %s → %s', (flag, leftOn, addedOn, blocked) => {
    expect(isRehireBlocked(flag, leftOn, addedOn)).toBe(blocked);
  });
});
