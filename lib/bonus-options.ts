export const BONUS_SCHEMES = ['SPLIT_30_70', 'FULL'] as const;
export const BONUS_PART_KINDS = ['DAY_30', 'PASS'] as const;
export const BONUS_PART_STATES = [
  'PLANNED',
  'EARNED',
  'PAID',
  'CANCELLED',
] as const;
export const BONUS_CHANGE_MODES = ['SET', 'REMOVE', 'INHERIT'] as const;
export const BONUS_TARGETS = ['POSITION', 'VACANCY'] as const;
