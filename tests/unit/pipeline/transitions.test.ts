import { describe, expect, it } from 'vitest';
import { STAGES } from '../../../server/authz/types';
import {
  PIPELINE_ACTIONS,
  PIPELINE_TRANSITIONS,
  transitionFor,
} from '../../../server/domain/pipeline/transitions';

describe('pipeline state machine, Phase 2 table [T01, D142, ARCH-03]', () => {
  it('holds only ADD_TO_VACANCY, which creates a DIRECT application at NEW under application.create', () => {
    expect(PIPELINE_ACTIONS).toEqual(['ADD_TO_VACANCY']);
    expect(PIPELINE_TRANSITIONS.ADD_TO_VACANCY).toEqual({
      id: 'T01',
      from: [null],
      to: 'NEW',
      permission: 'application.create',
      sourceType: 'DIRECT',
    });
  });

  it('starts from no application only', () => {
    expect(transitionFor('ADD_TO_VACANCY', null)?.to).toBe('NEW');
    for (const stage of STAGES)
      expect(transitionFor('ADD_TO_VACANCY', stage), stage).toBeNull();
  });
});
