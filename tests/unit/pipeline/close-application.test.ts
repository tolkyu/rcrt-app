import { describe, expect, it } from 'vitest';
import { APPLICATION_STAGES } from '../../../lib/candidate-options';
import {
  closeRefusal,
  rejectReasonRefusal,
} from '../../../server/domain/pipeline/close-application';

describe('closeRefusal [T23, T24, ADR-021 write order step 5]', () => {
  it('lets a current version at NEW through', () => {
    expect(
      closeRefusal({ storedVersion: 3, expectedVersion: 3, stage: 'NEW' }),
    ).toBeNull();
  });

  it('answers STALE_STATE for another version at any stage, before the stage guard', () => {
    for (const stage of APPLICATION_STAGES)
      expect(
        closeRefusal({ storedVersion: 4, expectedVersion: 3, stage }),
        stage,
      ).toBe('STALE_STATE');
  });

  it('answers INVALID_TRANSITION for the current version at every stage but NEW', () => {
    for (const stage of APPLICATION_STAGES.filter((stage) => stage !== 'NEW'))
      expect(
        closeRefusal({ storedVersion: 2, expectedVersion: 2, stage }),
        stage,
      ).toBe('INVALID_TRANSITION');
  });
});

describe('rejectReasonRefusal [Q-69, Q-118, D158]', () => {
  const active = { exists: true, active: true, requiresComment: false };

  it('accepts an active reason with or without a comment', () => {
    expect(rejectReasonRefusal(active, undefined)).toBeNull();
    expect(rejectReasonRefusal(active, 'Помилково додали')).toBeNull();
  });

  it('refuses an unknown or inactive code on reasonCode', () => {
    const expected = { path: 'body.reasonCode', code: 'unknown_reason' };
    expect(
      rejectReasonRefusal({ ...active, exists: false }, 'Коментар'),
    ).toEqual(expected);
    expect(
      rejectReasonRefusal({ ...active, active: false }, 'Коментар'),
    ).toEqual(expected);
  });

  it('requires a comment only for a reason that asks for one', () => {
    const other = { ...active, requiresComment: true };
    expect(rejectReasonRefusal(other, undefined)).toEqual({
      path: 'body.comment',
      code: 'required',
    });
    expect(rejectReasonRefusal(other, '')).toEqual({
      path: 'body.comment',
      code: 'required',
    });
    expect(rejectReasonRefusal(other, 'Пояснення')).toBeNull();
  });
});
