import { describe, expect, it } from 'vitest';
import {
  ACTIVE_APPLICATION_STAGES,
  APPLICATION_STAGES,
} from '../../../lib/candidate-options';
import {
  activeStageOf,
  rejectReasonRefusal,
  tlDeclineReasonRefusal,
} from '../../../server/domain/pipeline/close-application';

describe('activeStageOf [T23, T24, closed_from_stage]', () => {
  it('returns the stage for every active stage', () => {
    for (const stage of ACTIVE_APPLICATION_STAGES)
      expect(activeStageOf(stage), stage).toBe(stage);
  });

  it('returns null for every closed stage', () => {
    for (const stage of APPLICATION_STAGES.filter(
      (stage) => !ACTIVE_APPLICATION_STAGES.some((active) => active === stage),
    ))
      expect(activeStageOf(stage), stage).toBeNull();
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
