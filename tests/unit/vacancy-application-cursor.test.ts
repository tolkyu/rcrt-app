import { describe, expect, it } from 'vitest';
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
const id = '11111111-1111-4111-8111-111111111111';
const otherId = '22222222-2222-4222-8222-222222222222';
const position = { lastActivityAt: at, id };
const context: ApplicationCursorContext = {
  vacancyId: id,
  state: 'active',
  auth: roleContext('RECRUITER'),
};
const token = sealApplicationCursor(position, context, secret);

describe('vacancy application cursor context and compatibility', () => {
  it('roundtrips each ID at a tied timestamp without exposing position bytes', () => {
    for (const rowId of [id, otherId]) {
      const row = { lastActivityAt: at, id: rowId };
      expect(
        openApplicationCursor(
          sealApplicationCursor(row, context, secret),
          context,
          secret,
        ),
      ).toEqual(row);
    }
    const plain = Buffer.alloc(24);
    plain.writeBigInt64BE(BigInt(at.getTime()), 0);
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
    const list = sealCandidateCursor(position, secret);
    const history = sealHistoryCursor(
      { occurredAt: at, eventId: 12n },
      'candidate:all',
      secret,
    );
    expect(openCandidateCursor(list, secret)).toEqual(position);
    expect(openHistoryCursor(history, 'candidate:all', secret)).toEqual({
      occurredAt: at,
      eventId: 12n,
    });
    expect(openCandidateCursor(token, secret)).toBeNull();
    expect(openHistoryCursor(token, 'candidate:all', secret)).toBeNull();
    for (const old of [list, history])
      expect(openApplicationCursor(old, context, secret)).toBeNull();
  });
  it.each(['0000-01-01T00:00:00.000Z', '+010000-01-01T00:00:00.000Z'])(
    'refuses an authentic out-of-range position %s',
    (value) => {
      expect(
        openApplicationCursor(
          sealApplicationCursor(
            { ...position, lastActivityAt: new Date(value) },
            context,
            secret,
          ),
          context,
          secret,
        ),
      ).toBeNull();
    },
  );
});
