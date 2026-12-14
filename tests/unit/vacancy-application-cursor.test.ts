import { describe, expect, it } from 'vitest';
import { createCipheriv, createHmac } from 'node:crypto';
import {
  openApplicationCursor,
  sealApplicationCursor,
  openCandidateCursor,
  sealCandidateCursor,
  openHistoryCursor,
  sealHistoryCursor,
  type ApplicationCursorContext,
} from '@/server/security/candidate-cursor';
import {
  contextFor,
  roleContext,
  ME,
  OTHER,
  GAMBLING,
  CRYPTO,
} from './authz/fixtures';

const secret = 'unit-test-cursor-secret-0123456789abcdef';
const at = new Date('2026-12-12T12:00:00.123Z');
const exactAt = '2026-12-12T12:00:00.123975Z';
const id = '11111111-1111-4111-8111-111111111111';
const otherId = '22222222-2222-4222-8222-222222222222';
const position = { lastActivityAt: exactAt, id };
const context: ApplicationCursorContext = {
  vacancyId: id,
  state: 'active',
  auth: roleContext('RECRUITER'),
};
const token = sealApplicationCursor(position, context, secret);

describe('vacancy application cursor context and compatibility', () => {
  it('roundtrips each ID at a tied timestamp without exposing position bytes', () => {
    for (const rowId of [id, otherId]) {
      const row = { lastActivityAt: exactAt, id: rowId };
      expect(
        openApplicationCursor(
          sealApplicationCursor(row, context, secret),
          context,
          secret,
        ),
      ).toEqual(row);
    }
    const plain = Buffer.alloc(24);
    plain.writeBigInt64BE(BigInt(at.getTime()) * 1000n + 975n, 0);
    Buffer.from(id.replaceAll('-', ''), 'hex').copy(plain, 8);
    expect(Buffer.from(token, 'base64url').includes(plain)).toBe(false);
    expect(sealApplicationCursor(position, context, secret)).not.toBe(token);
  });
  it('refuses other vacancy, state, viewer, effective grants, stage floor and role verticals', () => {
    const changed = [
      { ...context, vacancyId: otherId },
      { ...context, state: 'closed' } satisfies ApplicationCursorContext,
      { ...context, auth: { ...context.auth, userId: OTHER } },
      { ...context, auth: contextFor([]) },
      { ...context, auth: roleContext('HR') },
      {
        ...context,
        auth: contextFor([{ role: 'RECRUITER', verticalId: CRYPTO }]),
      },
      { ...context, auth: roleContext('ADMIN', 'aal1') },
    ];
    expect(context.auth.userId).toBe(ME);
    for (const value of changed)
      expect(openApplicationCursor(token, value, secret)).toBeNull();
    expect(openApplicationCursor(token, context, `${secret}x`)).toBeNull();
  });
  it('canonicalizes effective grant and vertical ordering', () => {
    const roles: Parameters<typeof contextFor>[0] = [
      { role: 'RECRUITER', verticalId: GAMBLING },
      { role: 'RECRUITER', verticalId: CRYPTO },
      { role: 'HR', verticalId: GAMBLING },
    ];
    const original = { ...context, auth: contextFor(roles) };
    const reordered = { ...context, auth: contextFor([...roles].reverse()) };
    expect(
      openApplicationCursor(
        sealApplicationCursor(position, original, secret),
        reordered,
        secret,
      ),
    ).toEqual(position);
  });
  it('refuses every flipped byte, padding, extension and truncation', () => {
    const raw = Buffer.from(token, 'base64url');
    for (const [index, byte] of raw.entries()) {
      const copy = Buffer.from(raw);
      copy[index] = byte ^ 1;
      expect(
        openApplicationCursor(copy.toString('base64url'), context, secret),
      ).toBeNull();
    }
    for (const bad of [
      '',
      'a b',
      `${token}=`,
      token.slice(0, -4),
      `${token}AAAA`,
    ])
      expect(openApplicationCursor(bad, context, secret)).toBeNull();
  });
  it('keeps existing list and history purposes and refuses cross-purpose reuse', () => {
    const legacyPosition = { lastActivityAt: at, id };
    const list = sealCandidateCursor(legacyPosition, secret);
    const history = sealHistoryCursor(
      { occurredAt: at, eventId: 12n },
      'candidate:all',
      secret,
    );
    expect(openCandidateCursor(list, secret)).toEqual(legacyPosition);
    expect(openHistoryCursor(history, 'candidate:all', secret)).toEqual({
      occurredAt: at,
      eventId: 12n,
    });
    expect(openCandidateCursor(token, secret)).toBeNull();
    expect(openHistoryCursor(token, 'candidate:all', secret)).toBeNull();
    for (const old of [list, history])
      expect(openApplicationCursor(old, context, secret)).toBeNull();
  });
  it.each([
    '0001-01-01T00:00:00.000000Z',
    '9999-12-31T23:59:59.999999Z',
    '1969-12-31T23:59:59.999999Z',
    '1969-12-31T23:59:59.123001Z',
    '1970-01-01T00:00:00.000000Z',
    '2000-02-29T00:00:00.000001Z',
    '2026-12-12T12:00:00.123974Z',
    exactAt,
  ])('preserves exact microseconds at %s', (lastActivityAt) => {
    const row = { lastActivityAt, id };
    expect(
      openApplicationCursor(
        sealApplicationCursor(row, context, secret),
        context,
        secret,
      ),
    ).toEqual(row);
  });
  it.each([
    '0000-01-01T00:00:00.000000Z',
    '+010000-01-01T00:00:00.000000Z',
    '2026-02-29T00:00:00.000000Z',
    '1900-02-29T00:00:00.000000Z',
    '2026-04-31T00:00:00.000000Z',
    '2026-13-01T00:00:00.000000Z',
    '2026-01-00T00:00:00.000000Z',
    '2026-01-01T24:00:00.000000Z',
    '2026-01-01T00:00:60.000000Z',
    '2026-01-01T00:00:00.123Z',
    '2026-01-01T00:00:00.1234567Z',
    '2026-01-01T00:00:00.123456+00:00',
    '2026-01-01t00:00:00.123456z',
    '2026-01-01T00:00:00.123456Z\n',
  ])('refuses a noncanonical or invalid position %s', (value) => {
    expect(() =>
      sealApplicationCursor(
        { ...position, lastActivityAt: value },
        context,
        secret,
      ),
    ).toThrow(RangeError);
  });
  it.each([
    '',
    id.toUpperCase().replace('1', 'A'),
    id.slice(0, -1),
    `${id}\n`,
    id.replaceAll('-', ''),
  ])('refuses an invalid UUID %s', (value) => {
    expect(() =>
      sealApplicationCursor({ ...position, id: value }, context, secret),
    ).toThrow(RangeError);
  });
  it.each([
    -62_135_596_800_000_001n,
    253_402_300_800_000_000n,
    -(2n ** 63n),
    2n ** 63n - 1n,
    0n,
    -1n,
    -62_135_596_800_000_000n,
    253_402_300_799_999_999n,
  ])('validates authenticated microsecond bounds at %s', (time) => {
    const label = 'hiring:vacancy-application-cursor:v2';
    const emptyContext = { ...context, auth: contextFor([]) };
    const aad = `${label}:${JSON.stringify([id, 'active', ME, [[], [], []]])}`;
    const nonce = Buffer.alloc(12);
    const body = Buffer.alloc(24);
    body.writeBigInt64BE(time);
    Buffer.from(id.replaceAll('-', ''), 'hex').copy(body, 8);
    const cipher = createCipheriv(
      'aes-256-gcm',
      createHmac('sha256', secret).update(label).digest(),
      nonce,
    );
    cipher.setAAD(Buffer.from(aad));
    const sealed = Buffer.concat([
      nonce,
      cipher.update(body),
      cipher.final(),
      cipher.getAuthTag(),
    ]).toString('base64url');
    const expected = new Map([
      [0n, '1970-01-01T00:00:00.000000Z'],
      [-1n, '1969-12-31T23:59:59.999999Z'],
      [-62_135_596_800_000_000n, '0001-01-01T00:00:00.000000Z'],
      [253_402_300_799_999_999n, '9999-12-31T23:59:59.999999Z'],
    ]).get(time);
    expect(openApplicationCursor(sealed, emptyContext, secret)).toEqual(
      expected ? { lastActivityAt: expected, id } : null,
    );
  });
});
