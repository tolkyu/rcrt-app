import { describe, expect, it } from 'vitest';
import { APPLICATION_STAGES } from '../../lib/candidate-options';
import { isStageMove } from '../../server/domain/pipeline/stage-moves';
import { appendEvent } from '../../server/events';

const moves: Record<(typeof APPLICATION_STAGES)[number], string[]> = {
  NEW: ['IN_WORK', 'REJECTED', 'WITHDRAWN'],
  IN_WORK: ['SUBMITTED_TO_TL', 'REJECTED', 'WITHDRAWN'],
  SUBMITTED_TO_TL: ['IN_WORK', 'TL_INTERVIEW', 'REJECTED', 'WITHDRAWN'],
  TL_INTERVIEW: ['SUBMITTED_TO_TL', 'POLYGRAPH', 'REJECTED', 'WITHDRAWN'],
  POLYGRAPH: ['TL_INTERVIEW', 'OFFER', 'REJECTED', 'WITHDRAWN'],
  OFFER: ['POLYGRAPH', 'PROBATION', 'REJECTED', 'WITHDRAWN'],
  PROBATION: ['PROBATION_PASSED', 'PROBATION_FAILED'],
  PROBATION_PASSED: ['PROBATION'],
  PROBATION_FAILED: ['PROBATION'],
  REJECTED: [
    'NEW',
    'IN_WORK',
    'SUBMITTED_TO_TL',
    'TL_INTERVIEW',
    'POLYGRAPH',
    'OFFER',
  ],
  WITHDRAWN: [],
};

describe('stage moves of the state machine', () => {
  it.each(APPLICATION_STAGES)('allows exactly the moves from %s', (from) => {
    expect(APPLICATION_STAGES.filter((to) => isStageMove(from, to))).toEqual(
      APPLICATION_STAGES.filter((to) => moves[from].includes(to)),
    );
  });

  it.each([
    ['WITHDRAWN', 'NEW'],
    ['REJECTED', 'PROBATION'],
    ['PROBATION', 'OFFER'],
    ['NEW', 'NEW'],
  ] as const)('refuses to write the event %s to %s', async (from, to) => {
    await expect(
      appendEvent(undefined as never, undefined as never, {
        type: 'application.stage_changed',
        subjectType: 'application',
        subjectId: '00000000-0000-4000-8000-000000000001',
        payload: { from, to },
      }),
    ).rejects.toThrow();
  });
});
