const FILLERS = '\\u2800\\u115F\\u1160\\u3164\\uFFA0';
const BLANK_ALONE =
  '\\u034F\\u17B4\\u17B5\\u180B-\\u180D\\u180F\\uFE00-\\uFE0F\\uFFFC';

export const LINE_BREAKING_CHARS = '\\p{Cc}\\p{Zl}\\p{Zp}';

const FORBIDDEN_CHARS = new RegExp(
  `[${LINE_BREAKING_CHARS}\\p{Cf}\\p{Co}\\p{Cs}${FILLERS}]`,
  'u',
);
const VISIBLE_CHAR = new RegExp(`[^${BLANK_ALONE}\\s\\p{Cf}${FILLERS}]`, 'u');
const HAS_BLANK_ALONE = new RegExp(`[${BLANK_ALONE}]`, 'u');

export const hasVisibleChar = (value: string): boolean =>
  VISIBLE_CHAR.test(value);

export const hasNoForbiddenChars = (value: string): boolean =>
  !FORBIDDEN_CHARS.test(value);

export const hasOnlyVisibleChars = (value: string): boolean =>
  hasNoForbiddenChars(value) &&
  !(HAS_BLANK_ALONE.test(value) && !hasVisibleChar(value));
