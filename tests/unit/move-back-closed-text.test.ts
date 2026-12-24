import { describe, expect, it } from 'vitest';
import { blockTextKey } from '@/lib/application-actions';
import { pipelineFailureKey } from '@/lib/application-pipeline';
import messages from '@/messages/uk.json';

const errors: Record<string, string> = messages.applications.pipeline.error;
const text = (key: string) => errors[key.slice('error.'.length)];
const BACK = 'Вакансію закрито. Повернути кандидата не можна.';
const FORWARD = 'Вакансію закрито. Просувати кандидатів не можна.';

describe('closed vacancy reasons [D204]', () => {
  it('uses the move back text for a blocked «Повернути…» only', () => {
    expect(text(blockTextKey('MOVE_BACK', 'VACANCY_CLOSED'))).toBe(BACK);
    for (const action of [
      'START_SCREENING',
      'SUBMIT_TO_TL',
      'TL_ACCEPT',
    ] as const)
      expect(text(blockTextKey(action, 'VACANCY_CLOSED'))).toBe(FORWARD);
  });

  it('uses the move back text for the 409 of a move back only', () => {
    expect(text(pipelineFailureKey('notOpen', false, true))).toBe(BACK);
    expect(text(pipelineFailureKey('notOpen', false))).toBe(FORWARD);
  });
});
