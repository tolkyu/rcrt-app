import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  rejectAfterPolygraphSchema,
  retakePolygraphSchema,
  reviewPolygraphSchema,
} from '../../../lib/schemas/polygraph';

const expectedVersion = 1;

describe('review commands [POLY-05]', () => {
  it('needs a comment only to refuse a result', () => {
    for (const comment of [undefined, '', '   ']) {
      expect(
        reviewPolygraphSchema.parse({
          expectedVersion,
          decision: 'CONFIRM',
          comment,
        }).comment,
      ).toBeUndefined();
      expect(
        reviewPolygraphSchema.safeParse({
          expectedVersion,
          decision: 'NOT_CONFIRM',
          comment,
        }).error?.issues,
      ).toMatchObject([{ path: ['comment'] }]);
    }
  });

  it.each([
    [{ decision: 'PASS' }],
    [{ decision: 'CONFIRM', outcome: 'PASS' }],
    [{ decision: 'CONFIRM', comment: 'a'.repeat(2001) }],
  ])('refuses %o', (body) => {
    expect(
      reviewPolygraphSchema.safeParse({ expectedVersion, ...body }).success,
    ).toBe(false);
  });

  it('keeps line breaks and requires a person and a comment for a retake', () => {
    const body = { expectedVersion, hrUserId: randomUUID(), comment: 'а\nб' };
    expect(retakePolygraphSchema.parse(body)).toEqual(body);
    for (const patch of [
      { comment: ' ' },
      { comment: undefined },
      { hrUserId: undefined },
    ])
      expect(
        retakePolygraphSchema.safeParse({ ...body, ...patch }).success,
      ).toBe(false);
  });

  it('requires a reason code and a comment to reject', () => {
    const body = {
      expectedVersion,
      reasonCode: 'POLYGRAPH_FAILED',
      comment: 'причина',
    };
    expect(rejectAfterPolygraphSchema.parse(body)).toEqual(body);
    for (const patch of [
      { comment: '' },
      { comment: 'a'.repeat(501) },
      { reasonCode: 'bad code' },
      { stage: 'REJECTED' },
    ])
      expect(
        rejectAfterPolygraphSchema.safeParse({ ...body, ...patch }).success,
      ).toBe(false);
  });
});
