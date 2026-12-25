import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { uploadIntentSchema } from '../../../lib/schemas/candidate-file';
import { polygraphResultSchema } from '../../../lib/schemas/polygraph';
import { resultRefusal } from '../../../server/domain/polygraph/plan';

const body = { expectedVersion: 1, outcome: 'PASS', comment: 'Без зауважень' };

describe('result body [POLY-03, ADR-028 §10]', () => {
  it('accepts a body with or without a file', () => {
    expect(polygraphResultSchema.safeParse(body).success).toBe(true);
    expect(
      polygraphResultSchema.safeParse({ ...body, fileId: randomUUID() })
        .success,
    ).toBe(true);
  });

  it.each([
    ['another outcome', { outcome: 'NOT_CONFIRMED' }],
    ['an empty comment', { comment: '  ' }],
    ['a long comment', { comment: 'а'.repeat(2001) }],
    ['a malformed file id', { fileId: 'x' }],
    ['an unknown field', { status: 'PASSED' }],
    ['no version', { expectedVersion: undefined }],
  ])('refuses %s', (_, over) => {
    expect(polygraphResultSchema.safeParse({ ...body, ...over }).success).toBe(
      false,
    );
  });

  it('takes a conclusion intent for an application only', () => {
    const intent = {
      purpose: 'polygraph',
      entityType: 'application',
      entityId: randomUUID(),
      filename: 'a.pdf',
      size: 1,
      mime: 'application/pdf',
    };
    expect(uploadIntentSchema.safeParse(intent).success).toBe(true);
    expect(
      uploadIntentSchema.safeParse({ ...intent, entityType: 'candidate' })
        .success,
    ).toBe(false);
  });
});

describe('when an attempt takes a result [ADR-028 §4]', () => {
  const now = new Date('2026-12-01T10:00:00Z');

  it.each([
    ['SCHEDULED', now, null],
    ['SCHEDULED', new Date(now.getTime() + 1), 'POLYGRAPH_NOT_STARTED'],
    ['RESULT_RETURNED', now, null],
    ['ASSIGNED', null, 'INVALID_TRANSITION'],
    ['NO_SHOW', now, 'INVALID_TRANSITION'],
    ['PENDING_REVIEW', now, 'INVALID_TRANSITION'],
    ['CANCELLED', now, 'INVALID_TRANSITION'],
  ] as const)('%s at %s', (status, scheduledAt, expected) => {
    expect(resultRefusal({ status, scheduledAt }, now)).toBe(expected);
  });
});
