/** «31.10.2026, 14:05» in uk-UA; the time zone (Europe/Kyiv) comes from the next-intl provider. */
export const DATE_TIME = {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
} as const;

export const DATE_ONLY = {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
} as const;

export const DAY_MONTH_TIME = {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
} as const;
