import { describe, expect, it } from 'vitest';
import {
  kyivInputToIso,
  nextFullHourInput,
  toKyivInput,
} from '@/lib/kyiv-datetime';

describe('nextFullHourInput', () => {
  it.each([
    ['2026-11-16T08:00:00Z', '2026-11-16T11:00'],
    ['2026-11-16T08:00:01Z', '2026-11-16T11:00'],
    ['2026-11-16T08:59:59Z', '2026-11-16T11:00'],
    ['2026-11-16T21:30:00Z', '2026-11-17T00:00'],
    ['2026-07-01T08:30:00Z', '2026-07-01T12:00'],
    ['2026-12-31T21:10:00Z', '2027-01-01T00:00'],
  ])('%s gives %s', (now, expected) => {
    expect(nextFullHourInput(new Date(now))).toBe(expected);
  });
});

describe('kyivInputToIso', () => {
  it.each([
    ['2026-11-16T11:00', '2026-11-16T09:00:00.000Z'],
    ['2026-07-01T12:00', '2026-07-01T09:00:00.000Z'],
    ['2026-03-29T02:30', '2026-03-29T00:30:00.000Z'],
    ['2026-03-29T04:00', '2026-03-29T01:00:00.000Z'],
    ['2026-10-25T02:30', '2026-10-24T23:30:00.000Z'],
    ['2026-10-25T05:00', '2026-10-25T03:00:00.000Z'],
    ['2026-01-01T00:00', '2025-12-31T22:00:00.000Z'],
  ])('%s is %s', (value, expected) => {
    expect(kyivInputToIso(value)).toBe(expected);
  });

  it.each([
    '',
    '2026-11-16',
    '2026-11-16T11:00:00',
    '2026-11-16 11:00',
    '2026-13-16T11:00',
    '2026-02-31T11:00',
    '2026-03-29T03:30',
  ])('refuses %j', (value) => {
    expect(kyivInputToIso(value)).toBeNull();
  });

  it('round-trips every wall time of a day around a DST change', () => {
    for (let hour = 0; hour < 24; hour += 1) {
      const value = `2026-10-25T${String(hour).padStart(2, '0')}:00`;
      const iso = kyivInputToIso(value);
      if (iso !== null) expect(toKyivInput(new Date(iso))).toBe(value);
    }
  });
});
