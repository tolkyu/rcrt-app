import { describe, expect, it } from 'vitest';
import { STAGES } from '../../../server/authz/types';
import {
  PIPELINE_ACTIONS,
  PIPELINE_TRANSITIONS,
  transitionFor,
} from '../../../server/domain/pipeline/transitions';

describe('pipeline state machine, Phase 2 table [T01, T23, T24, D142, ARCH-03]', () => {
  it('holds ADD_TO_VACANCY, REJECT and WITHDRAW only', () => {
    expect(PIPELINE_ACTIONS).toEqual(['ADD_TO_VACANCY', 'REJECT', 'WITHDRAW']);
  });

  it('ADD_TO_VACANCY creates a DIRECT application at NEW under application.create', () => {
    expect(PIPELINE_TRANSITIONS.ADD_TO_VACANCY).toEqual({
      id: 'T01',
      from: [null],
      to: 'NEW',
      permission: 'application.create',
      sourceType: 'DIRECT',
    });
  });

  it('REJECT and WITHDRAW leave NEW only, under the recruiting reject and withdraw permissions', () => {
    expect(PIPELINE_TRANSITIONS.REJECT).toEqual({
      id: 'T23',
      from: ['NEW'],
      to: 'REJECTED',
      permission: 'application.reject.recruiting',
    });
    expect(PIPELINE_TRANSITIONS.WITHDRAW).toEqual({
      id: 'T24',
      from: ['NEW'],
      to: 'WITHDRAWN',
      permission: 'application.withdraw',
    });
  });

  it('ADD_TO_VACANCY starts from no application only', () => {
    expect(transitionFor('ADD_TO_VACANCY', null)?.to).toBe('NEW');
    for (const stage of STAGES)
      expect(transitionFor('ADD_TO_VACANCY', stage), stage).toBeNull();
  });

  it.each(['REJECT', 'WITHDRAW'] as const)(
    '%s applies at NEW and at no other stage nor without an application',
    (action) => {
      expect(transitionFor(action, 'NEW')).not.toBeNull();
      expect(transitionFor(action, null)).toBeNull();
      for (const stage of STAGES.filter((stage) => stage !== 'NEW'))
        expect(transitionFor(action, stage), stage).toBeNull();
    },
  );
});
