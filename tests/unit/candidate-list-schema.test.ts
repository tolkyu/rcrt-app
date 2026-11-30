import { describe, expect, it } from 'vitest';
import {
  candidateListQuerySchema,
  candidateSearchBodySchema,
  decodeCandidateCursor,
  encodeCandidateCursor,
} from '@/lib/schemas/candidate';
import { fixedClock } from '@/server/domain/clock';
import { probationProgress } from '@/server/domain/probation';

const ID = '3f2c1d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
const cursor = encodeCandidateCursor({
  lastActivityAt: new Date('2026-11-16T08:00:00.123Z'),
  id: ID,
});
const raw = (value: unknown) =>
  btoa(JSON.stringify(value))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');

describe('candidate cursor [ADR-021 §C1 read endpoints]', () => {
  it('round-trips the position and carries nothing else', () => {
    expect(decodeCandidateCursor(cursor)).toEqual({
      lastActivityAt: new Date('2026-11-16T08:00:00.123Z'),
      id: ID,
    });
    expect(
      JSON.parse(atob(cursor.replaceAll('-', '+').replaceAll('_', '/'))),
    ).toEqual({
      t: '2026-11-16T08:00:00.123Z',
      id: ID,
    });
  });

  it.each([
    ['not base64', '%%%'],
    ['empty', ''],
    ['padding added', `${cursor}==`],
    ['plain text', btoa('hello')],
    ['extra key', raw({ t: '2026-11-16T08:00:00.123Z', id: ID, x: 1 })],
    ['missing id', raw({ t: '2026-11-16T08:00:00.123Z' })],
    ['impossible date', raw({ t: '2026-02-31T08:00:00.000Z', id: ID })],
    ['no milliseconds', raw({ t: '2026-11-16T08:00:00Z', id: ID })],
    ['id not a uuid', raw({ t: '2026-11-16T08:00:00.123Z', id: '1 or 1=1' })],
    [
      'upper-case id (non-canonical)',
      raw({ t: '2026-11-16T08:00:00.123Z', id: ID.toUpperCase() }),
    ],
    ['too long', 'A'.repeat(161)],
  ])('refuses %s', (_, value) => {
    expect(decodeCandidateCursor(value)).toBeNull();
    expect(candidateListQuerySchema.safeParse({ cursor: value }).success).toBe(
      false,
    );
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
    { q: 'Ігор', cursor: 'x' },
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
      probationProgress({ startedAt: new Date(startedAt), lengthDays }, clock),
    ).toEqual(expected);
  });
});
