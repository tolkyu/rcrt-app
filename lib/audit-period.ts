import { kyivDate } from './kyiv-date';

export const AUDIT_PERIODS = ['today', '7d', '30d', '365d'] as const;
export type AuditPeriod = (typeof AUDIT_PERIODS)[number];

const DAY_MS = 86_400_000;

const PERIOD_DAYS: Record<AuditPeriod, number> = {
  today: 0,
  '7d': 6,
  '30d': 29,
  '365d': 364,
};

/** Preset → inclusive Kyiv calendar dates; «Останні 7 днів» = today and the six days before. */
export function auditPeriodRange(period: AuditPeriod, now: Date) {
  const to = kyivDate(now);
  const from = new Date(
    Date.parse(`${to}T00:00:00Z`) - PERIOD_DAYS[period] * DAY_MS,
  )
    .toISOString()
    .slice(0, 10);
  return { from, to };
}
