import { describe, expect, it } from 'vitest';
import {
  openCandidateCursor,
  openHistoryCursor,
  sealCandidateCursor,
  sealHistoryCursor,
} from '@/server/security/candidate-cursor';

const SECRET = 'unit-test-cursor-secret-0123456789abcdef';
const AT = new Date('2026-11-14T09:30:00.123Z');
const ID = '11111111-1111-4111-8111-111111111111';
const CONTEXT = `${ID}:all`;
const seal = (eventId = 4242n, context = CONTEXT, occurredAt = AT) =>
  sealHistoryCursor({ occurredAt, eventId }, context, SECRET);
const token = seal();

describe('history cursor [ADR-021 C1-API-2, SEC-ADR-021 A]', () => {
  it('round-trips the position and shows neither the time nor the event id', () => {
    expect(openHistoryCursor(token, CONTEXT, SECRET)).toEqual({
      occurredAt: AT,
      eventId: 4242n,
    });
    expect(token).toMatch(/^[A-Za-z0-9_-]{59}$/);
    const plain = Buffer.alloc(16);
    plain.writeBigInt64BE(BigInt(AT.getTime()), 0);
    plain.writeBigInt64BE(4242n, 8);
    expect(Buffer.from(token, 'base64url').includes(plain)).toBe(false);
  });

  it('uses a random nonce', () => {
    expect(seal()).not.toBe(token);
  });

  it('refuses another candidate, another filter and another secret', () => {
    expect(openHistoryCursor(token, `${ID}:stages`, SECRET)).toBeNull();
    expect(
      openHistoryCursor(
        token,
        `22222222-2222-4222-8222-222222222222:all`,
        SECRET,
      ),
    ).toBeNull();
    expect(openHistoryCursor(token, CONTEXT, `${SECRET}x`)).toBeNull();
  });

  it('refuses every flipped byte, padding, truncation and extension', () => {
    const raw = Buffer.from(token, 'base64url');
    for (let index = 0; index < raw.length; index += 1) {
      const copy = Buffer.from(raw);
      copy[index] = copy[index]! ^ 1;
      expect(
        openHistoryCursor(copy.toString('base64url'), CONTEXT, SECRET),
        `${index}`,
      ).toBeNull();
    }
    for (const bad of [
      `${token}==`,
      token.slice(0, -4),
      `${token}AAAA`,
      '',
      'a b',
    ])
      expect(openHistoryCursor(bad, CONTEXT, SECRET), bad).toBeNull();
  });

  it('is not interchangeable with the list cursor', () => {
    const list = sealCandidateCursor({ lastActivityAt: AT, id: ID }, SECRET);
    expect(openHistoryCursor(list, '', SECRET)).toBeNull();
    expect(openCandidateCursor(token, SECRET)).toBeNull();
  });

  it.each([
    ['year 0000', new Date('0000-06-01T00:00:00.000Z'), 1n],
    ['year 10000', new Date('+010000-01-01T00:00:00.000Z'), 1n],
    ['event id 0', AT, 0n],
    ['negative event id', AT, -5n],
  ])('refuses an authentic cursor with %s', (_label, occurredAt, eventId) => {
    expect(
      openHistoryCursor(seal(eventId, CONTEXT, occurredAt), CONTEXT, SECRET),
    ).toBeNull();
  });
});
