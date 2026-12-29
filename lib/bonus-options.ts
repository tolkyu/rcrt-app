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
export const BONUS_CHANGE_STATUSES = [
  'PENDING',
  'APPROVED',
  'DECLINED',
  'WITHDRAWN',
  'SUPERSEDED',
] as const;
export const BONUS_REASON_MAX = 500;
export const BONUS_CHANGE_PAGE = 50;
export const BONUS_PART_PAGE = 50;
export const BONUS_PART_SORTS = ['date', 'recipient'] as const;
export const BONUS_PART_SHARES = [30, 70, 100] as const;
export const BONUS_AMOUNT_MAX_MINOR = 100_000_000n;

export const isBonusAmount = (value: string): boolean =>
  /^[1-9]\d{0,8}$/.test(value) &&
  BigInt(value) % 100n === 0n &&
  BigInt(value) <= BONUS_AMOUNT_MAX_MINOR;
