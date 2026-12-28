export const APPLICATION_ACTIONS = [
  'REJECT',
  'WITHDRAW',
  'START_SCREENING',
  'SUBMIT_TO_TL',
  'TL_ACCEPT',
  'TL_DECLINE',
  'MOVE_BACK',
  'UNDO_REJECT',
  'SCHEDULE_TL_INTERVIEW',
  'TL_INTERVIEW_PASS',
  'TL_INTERVIEW_REJECT',
  'CHANGE_SCREENING',
  'MARK_NO_SHOW',
  'REQUEST_RESCHEDULE',
  'COUNTER_PROPOSE',
  'INTERVIEW_UPDATE',
  'CONFIRM_RESCHEDULE',
  'TL_CONFIRM_COUNTER',
] as const;
export type ApplicationActionCode = (typeof APPLICATION_ACTIONS)[number];

export const BOARD_ACTIONS = [
  'ADD_TO_VACANCY',
  ...APPLICATION_ACTIONS,
] as const;

export const APPLICATION_SUB_STATES = ['TL_PENDING', 'TL_ACCEPTED'] as const;
export type ApplicationSubState = (typeof APPLICATION_SUB_STATES)[number];

export const UNDO_WINDOWS = ['5S', '7D'] as const;

export const BLOCKED_ACTIONS = [
  'START_SCREENING',
  'SUBMIT_TO_TL',
  'TL_ACCEPT',
  'MOVE_BACK',
  'UNDO_REJECT',
  'SCHEDULE_TL_INTERVIEW',
  'TL_INTERVIEW_PASS',
  'INTERVIEW_UPDATE',
  'REQUEST_RESCHEDULE',
  'CONFIRM_RESCHEDULE',
  'COUNTER_PROPOSE',
  'TL_CONFIRM_COUNTER',
] as const;
export const VACANCY_WARNINGS = ['ON_HOLD', 'CANCELLED'] as const;
export const BLOCK_REASONS = [
  'VACANCY_ON_HOLD',
  'VACANCY_CLOSED',
  'NO_TEAM_LEAD',
  'OTHER_OWNER',
  'UNDO_WINDOW_EXPIRED',
] as const;
export type BlockReasonCode = (typeof BLOCK_REASONS)[number];

export const STAGE_CHANGE_VIA = [
  'START_SCREENING',
  'SUBMIT_TO_TL',
  'TL_DECLINE',
  'MOVE_BACK',
  'UNDO_REJECT',
  'SCHEDULE_TL_INTERVIEW',
  'TL_INTERVIEW_PASS',
  'TL_INTERVIEW_REJECT',
  'POLYGRAPH_REVIEW',
  'CONFIRM_FIRST_DAY',
  'FIRST_DAY_NO_SHOW',
  'PROBATION_PASS',
  'PROBATION_FAIL',
  'PROBATION_UNDO',
] as const;

export const BLOCK_TEXT = {
  VACANCY_ON_HOLD: 'error.onHold',
  VACANCY_CLOSED: 'error.notOpen',
  NO_TEAM_LEAD: 'error.noTeamLead',
} as const satisfies Partial<Record<BlockReasonCode, string>>;

export const blockTextKey = (
  action: (typeof BLOCKED_ACTIONS)[number],
  reason: keyof typeof BLOCK_TEXT,
) =>
  action === 'MOVE_BACK' && reason === 'VACANCY_CLOSED'
    ? ('error.moveBackClosed' as const)
    : BLOCK_TEXT[reason];
