export const PROBATION_PHASES = ['RUNNING', 'LAST_DAY', 'OVERDUE'] as const;
export const PROBATION_STATUSES = ['ACTIVE', 'PASSED', 'FAILED'] as const;
export const PROBATION_ACTIONS = [
  'confirmFirstDay',
  'noShow',
  'pass',
  'fail',
  'correct',
  'undo',
] as const;
export const PROBATION_WARN_DAYS_LEFT = 14;
