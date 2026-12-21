import { describe, expect, it } from 'vitest';
import { APPLICATION_STAGES } from '../../../lib/candidate-options';
import {
  closeRefusal,
  rejectReasonRefusal,
  tlDeclineReasonRefusal,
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

describe('Team Lead decline reasons [D194 Q4]', () => {
  const active = { exists: true, active: true, requiresComment: false };
  it.each(['TL_DECLINED_PROFILE', 'SALARY_MISMATCH'])(
    'allows %s without a comment',
    (code) => {
      expect(tlDeclineReasonRefusal(code, active, undefined)).toBeNull();
    },
  );
  it('requires a comment for OTHER independently of stored reason metadata', () => {
    expect(tlDeclineReasonRefusal('OTHER', active, undefined)).toEqual({
      path: 'body.comment',
      code: 'required',
    });
    expect(tlDeclineReasonRefusal('OTHER', active, 'Reason')).toBeNull();
  });
  it('rejects inactive, missing or non-TL reasons', () => {
    for (const reason of [
      { ...active, active: false },
      { ...active, exists: false },
    ])
      expect(
        tlDeclineReasonRefusal('TL_DECLINED_PROFILE', reason, undefined),
      ).toEqual({ path: 'body.reasonCode', code: 'unknown_reason' });
    expect(tlDeclineReasonRefusal('HR_REJECTED', active, 'Reason')).toEqual({
      path: 'body.reasonCode',
      code: 'unknown_reason',
    });
  });
});
