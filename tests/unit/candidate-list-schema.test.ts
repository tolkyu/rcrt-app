import { describe, expect, it } from 'vitest';
import {
  candidateListQuerySchema,
  candidateSearchBodySchema,
} from '@/lib/schemas/candidate';
import {
  openCandidateCursor,
  sealCandidateCursor,
} from '@/server/security/candidate-cursor';
import { fixedClock } from '@/server/domain/clock';
import { stageEntryProgress } from '@/server/domain/probation/stage-entry';

const ID = '3f2c1d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
const SECRET = 'unit-test-cursor-secret-0123456789abcdef';
const AT = new Date('2026-11-16T08:00:00.123Z');
const cursor = sealCandidateCursor({ lastActivityAt: AT, id: ID }, SECRET);
const seal = (at: string) =>
  sealCandidateCursor({ lastActivityAt: new Date(at), id: ID }, SECRET);
const flip = (value: string, index: number) =>
  value.slice(0, index) +
  (value[index] === 'A' ? 'B' : 'A') +
  value.slice(index + 1);

describe('candidate cursor [ADR-021 §C1 read endpoints, SEC-ADR-021 A]', () => {
  it('round-trips the position', () => {
    expect(openCandidateCursor(cursor, SECRET)).toEqual({
      lastActivityAt: AT,
      id: ID,
    });
  });

  it('is opaque: neither the time nor the id is readable, and each seal differs', () => {
    const bytes = Buffer.from(cursor, 'base64url');
    expect(bytes.toString('latin1')).not.toContain('2026');
    expect(bytes.toString('hex')).not.toContain(ID.replaceAll('-', ''));
    expect(seal(AT.toISOString())).not.toBe(cursor);
    expect(cursor).toMatch(/^[A-Za-z0-9_-]{70}$/);
  });

  it('is refused under another secret and when any part is altered', () => {
    expect(openCandidateCursor(cursor, `${SECRET}x`)).toBeNull();
    for (const index of [0, 5, 12, 30, 50, 69])
      expect(
        openCandidateCursor(flip(cursor, index), SECRET),
        `${index}`,
      ).toBeNull();
  });

  it.each([
    ['empty', ''],
    ['not base64', '%%%'],
    ['padding added', `${cursor}==`],
    ['plain text', Buffer.from('hello').toString('base64url')],
    [
      'the old readable format',
      Buffer.from(JSON.stringify({ t: AT.toISOString(), id: ID })).toString(
        'base64url',
      ),
    ],
    ['truncated', cursor.slice(0, -4)],
    ['extended', `${cursor}AAAA`],
  ])('refuses %s', (_, value) => {
    expect(openCandidateCursor(value, SECRET)).toBeNull();
  });

  it.each([
    ['year 0000', '0000-06-01T00:00:00.000Z'],
    ['year before 0001', '-000001-01-01T00:00:00.000Z'],
    ['year after 9999', '+010000-01-01T00:00:00.000Z'],
  ])(
    'refuses an authentic cursor with %s: PostgreSQL would reject it [E]',
    (_, at) => {
      expect(openCandidateCursor(seal(at), SECRET)).toBeNull();
    },
  );

  it('accepts the bounds PostgreSQL accepts', () => {
    for (const at of ['0001-01-01T00:00:00.000Z', '9999-12-31T23:59:59.999Z'])
      expect(
        openCandidateCursor(seal(at), SECRET)?.lastActivityAt.toISOString(),
      ).toBe(at);
  });

  it('keeps the schema client-safe: it checks only the shape and the length', () => {
    for (const value of ['', '%%%', 'A'.repeat(161), 'a b'])
      expect(
        candidateListQuerySchema.safeParse({ cursor: value }).success,
      ).toBe(false);
    expect(candidateListQuerySchema.safeParse({ cursor }).success).toBe(true);
    expect(
      candidateSearchBodySchema.safeParse({ q: 'Іван', cursor: '%%%' }).success,
    ).toBe(false);
  });
});

describe('candidate list filters [ADR-021 §Filters, D147]', () => {
  it('reads one value or a repeated key as a list', () => {
    expect(
      candidateListQuerySchema.parse({
        stage: 'NEW',
        source: ['LINKEDIN', 'DJINNI'],
        tags: 'Facebook',
        poolOnly: 'true',
      }),
    ).toEqual({
      stage: ['NEW'],
      source: ['LINKEDIN', 'DJINNI'],
      tags: ['Facebook'],
      poolOnly: true,
    });
  });

  it.each([
    { stage: 'ARCHIVED' },
    { source: 'FACEBOOK' },
    { vacancyId: 'not-a-uuid' },
    { ownerId: '' },
    { tags: 'x'.repeat(31) },
    { tags: Array.from({ length: 21 }, (_, i) => `t${i}`) },
    { tags: 'a\u0000b' },
    { poolOnly: 'false' },
    { poolOnly: false },
  ])('refuses %j', (query) => {
    expect(candidateListQuerySchema.safeParse(query).success).toBe(false);
  });
});

describe('candidate search body [ADR-021 B-6, N-4]', () => {
  it('trims the text and defaults the filters', () => {
    expect(candidateSearchBodySchema.parse({ q: '  Ігор ' })).toEqual({
      q: 'Ігор',
      filters: {},
    });
  });

  it.each([
    { q: 'a\u0000b' },
    { q: 'я'.repeat(101) },
    { q: 'Ігор', mode: 'PALETTE' },
    { q: 'Ігор', filters: { q: 'Ігор' } },
    { q: 'Ігор', filters: { stage: 'ARCHIVED' } },
    { q: 'Ігор', cursor: 'x y' },
    {},
  ])('refuses %j', (body) => {
    expect(candidateSearchBodySchema.safeParse(body).success).toBe(false);
  });
});

describe('probation marker [D64, ADR-021 decision 9]', () => {
  const clock = fixedClock(new Date('2026-11-16T08:00:00.000Z'));

  it.each([
    ['2026-10-13T07:00:00.000Z', 90, { day: 35, length: 90, daysLeft: 55 }],
    ['2026-11-16T06:00:00.000Z', 90, { day: 1, length: 90, daysLeft: 89 }],
    ['2026-08-18T08:00:00.000Z', 90, { day: 91, length: 90, daysLeft: 0 }],
    // 22:30 UTC on 15.11 is already 16.11 in Kyiv
    ['2026-11-15T22:30:00.000Z', 30, { day: 1, length: 30, daysLeft: 29 }],
    ['2026-11-15T21:30:00.000Z', 30, { day: 2, length: 30, daysLeft: 28 }],
  ])('counts Kyiv calendar days from %s', (startedAt, lengthDays, expected) => {
    expect(
      stageEntryProgress({ startedAt: new Date(startedAt), lengthDays }, clock),
    ).toEqual(expected);
  });
});
