import { describe, expect, it } from 'vitest';
import { kyivInputToIso } from '@/lib/kyiv-datetime';
import {
  assignPolygraphSchema,
  polygraphNoShowSchema,
  schedulePolygraphSchema,
} from '@/lib/schemas/polygraph';

const id = '00000000-0000-4000-8000-000000000001';
const session = {
  expectedVersion: 1,
  city: 'Київ',
  address: 'вул. Перша, 1',
  scheduledAt: '2027-01-14T11:00:00+02:00',
};

describe('polygraph write contracts [POLY-01, POLY-02]', () => {
  it('keeps the wire instant and normalises the place to one line', () => {
    expect(
      schedulePolygraphSchema.parse({
        ...session,
        city: '  Нове   місто ',
      }),
    ).toEqual({ ...session, city: 'Нове місто' });
  });

  it.each([
    ['empty city', { city: '   ' }],
    ['long city', { city: 'м'.repeat(101) }],
    ['long address', { address: 'а'.repeat(201) }],
    ['line break', { address: 'вул. Перша\n1' }],
    ['zero width', { city: 'Ки\u200Bїв' }],
    ['NUL', { city: 'Київ\u0000' }],
    ['no offset', { scheduledAt: '2027-01-14T11:00:00' }],
    ['year', { scheduledAt: '2101-01-14T11:00:00Z' }],
    ['unknown key', { note: 'x' }],
    ['bad place id', { locationId: 'x' }],
  ])('refuses %s', (_, change) => {
    expect(
      schedulePolygraphSchema.safeParse({ ...session, ...change }).success,
    ).toBe(false);
  });

  it('bounds the no-show comment to 1..2000', () => {
    const parse = (comment: string) =>
      polygraphNoShowSchema.safeParse({ expectedVersion: 1, comment }).success;
    expect(parse('а')).toBe(true);
    expect(parse('а'.repeat(2000))).toBe(true);
    expect(parse('  ')).toBe(false);
    expect(parse('а'.repeat(2001))).toBe(false);
  });

  it('needs a person and a version for an assignment', () => {
    expect(
      assignPolygraphSchema.safeParse({ expectedVersion: 1, hrUserId: id })
        .success,
    ).toBe(true);
    expect(assignPolygraphSchema.safeParse({ hrUserId: id }).success).toBe(
      false,
    );
  });

  it('has no instant for a skipped Kyiv time and one for a repeated one', () => {
    expect(kyivInputToIso('2027-03-28T03:30')).toBeNull();
    expect(kyivInputToIso('2027-03-29T10:00')).toBe('2027-03-29T07:00:00.000Z');
    expect(kyivInputToIso('2027-10-31T03:30')).toMatch(
      /^2027-10-31T0[01]:30:00\.000Z$/,
    );
  });
});
