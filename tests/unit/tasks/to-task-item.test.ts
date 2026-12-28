import { describe, expect, it } from 'vitest';
import { taskItemSchema } from '../../../lib/schemas/tasks';
import type { TaskRow } from '../../../server/repositories/tasks';
import { toTaskItem } from '../../../server/services/tasks';

const row = (overrides: Partial<TaskRow>): TaskRow => ({
  kind: 'START_SCREENING',
  application_id: '5d1d1b7a-1f47-4b8c-9d3f-0a4f0f2c1111',
  candidate_id: '5d1d1b7a-1f47-4b8c-9d3f-0a4f0f2c2222',
  candidate_name: 'Катерина Бойко',
  vacancy_id: '5d1d1b7a-1f47-4b8c-9d3f-0a4f0f2c3333',
  vacancy_title: 'Медіабаєр — Facebook',
  at: '2026-11-16T09:00:00.000Z',
  overdue: false,
  outcome: null,
  person_name: null,
  meet_missing: null,
  summary: null,
  days_left: null,
  total: 1,
  ...overrides,
});

describe('toTaskItem [UI-01]', () => {
  it.each([
    [
      {
        kind: 'TL_DECISION',
        overdue: true,
        person_name: 'Олена',
        summary: 'Досвід три роки',
      },
      {
        kind: 'TL_DECISION',
        overdue: true,
        recruiterName: 'Олена',
        recruiterSummary: 'Досвід три роки',
      },
    ],
    [
      { kind: 'HAND_OVER', at: null, meet_missing: true },
      { kind: 'HAND_OVER', at: null, meetMissing: true },
    ],
    [
      { kind: 'TL_RECORDED', outcome: 'DECLINED', person_name: 'Ірина' },
      { kind: 'TL_RECORDED', outcome: 'DECLINED', actorName: 'Ірина' },
    ],
    [{ kind: 'START_SCREENING' }, { kind: 'START_SCREENING' }],
    [{ kind: 'CHOOSE_NEXT_TL' }, { kind: 'CHOOSE_NEXT_TL' }],
    [{ kind: 'MENTION' }, { kind: 'MENTION' }],
    [{ kind: 'PROBATION_FIRST_DAY' }, { kind: 'PROBATION_FIRST_DAY' }],
    [{ kind: 'VACANCY_REOPEN' }, { kind: 'VACANCY_REOPEN' }],
    [{ kind: 'VACANCY_FILLED_CHECK' }, { kind: 'VACANCY_FILLED_CHECK' }],
    [
      { kind: 'PROBATION_OVERDUE', overdue: true },
      { kind: 'PROBATION_OVERDUE', overdue: true },
    ],
    [
      { kind: 'PROBATION_ENDING', days_left: 0 },
      { kind: 'PROBATION_ENDING', daysLeft: 0 },
    ],
    [
      { kind: 'OFFER_ACCEPTED_ELSEWHERE' },
      { kind: 'OFFER_ACCEPTED_ELSEWHERE' },
    ],
    ...(
      [
        'POLYGRAPH_ASSIGN',
        'POLYGRAPH_SCHEDULE',
        'POLYGRAPH_UPLOAD',
        'POLYGRAPH_RESCHEDULE',
        'POLYGRAPH_REVIEW',
        'POLYGRAPH_AFTER_FAIL',
        'OFFER_CREATE',
        'OFFER_SEND',
        'OFFER_ANSWER',
        'OFFER_RENEW',
      ] as const
    ).map((kind): [Partial<TaskRow>, Record<string, unknown>] => [
      { kind },
      { kind },
    ]),
    [
      { kind: 'HAND_OVER', meet_missing: false },
      { kind: 'HAND_OVER', meetMissing: false },
    ],
    [
      { kind: 'HAND_OVER', meet_missing: true },
      { kind: 'HAND_OVER', meetMissing: true },
    ],
    [
      { kind: 'TL_SILENT', person_name: 'Василь' },
      { kind: 'TL_SILENT', teamLeadName: 'Василь' },
    ],
    [
      { kind: 'REAPPOINT', outcome: 'TL' },
      { kind: 'REAPPOINT', noShowBy: 'TL' },
    ],
    [
      { kind: 'REAPPOINT', outcome: 'CANDIDATE' },
      { kind: 'REAPPOINT', noShowBy: 'CANDIDATE' },
    ],
    [
      { kind: 'ENTER_RESULT', overdue: true },
      { kind: 'ENTER_RESULT', overdue: true },
    ],
    [{ kind: 'REVIEW_TIME' }, { kind: 'REVIEW_TIME' }],
    [
      { kind: 'RESULT_RECORDED', outcome: 'PASS', person_name: 'Ірина' },
      { kind: 'RESULT_RECORDED', outcome: 'PASS', actorName: 'Ірина' },
    ],
    [
      { kind: 'RESULT_RECORDED', outcome: 'REJECT' },
      { kind: 'RESULT_RECORDED', outcome: 'REJECT', actorName: null },
    ],
  ] satisfies [Partial<TaskRow>, Record<string, unknown>][])(
    'maps %o to the strict public item',
    (input, expected) => {
      const item = toTaskItem(row(input));
      expect(item).toMatchObject({ ...expected, source: 'SYSTEM' });
      expect(taskItemSchema.safeParse(item).success).toBe(true);
    },
  );

  it('never leaks the row total or raw column names', () => {
    const item = toTaskItem(row({ kind: 'TL_SILENT', person_name: 'Василь' }));
    expect(Object.keys(item).sort()).toEqual([
      'applicationId',
      'at',
      'candidateId',
      'candidateName',
      'kind',
      'source',
      'teamLeadName',
      'vacancyId',
      'vacancyTitle',
    ]);
  });
});
