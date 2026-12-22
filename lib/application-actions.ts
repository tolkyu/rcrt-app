export const APPLICATION_ACTIONS = [
  'REJECT',
  'WITHDRAW',
  'START_SCREENING',
  'SUBMIT_TO_TL',
  'TL_ACCEPT',
  'TL_DECLINE',
  'MOVE_BACK',
  'UNDO_REJECT',
] as const;
export type ApplicationActionCode = (typeof APPLICATION_ACTIONS)[number];

export const APPLICATION_SUB_STATES = ['TL_PENDING', 'TL_ACCEPTED'] as const;
export type ApplicationSubState = (typeof APPLICATION_SUB_STATES)[number];

export const UNDO_WINDOWS = ['5S', '7D'] as const;

export const STAGE_CHANGE_VIA = [
  'START_SCREENING',
  'SUBMIT_TO_TL',
  'TL_DECLINE',
  'MOVE_BACK',
  'UNDO_REJECT',
] as const;
