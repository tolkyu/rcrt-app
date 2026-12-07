import { kyivDate } from '@/lib/audit-period';
import type { CandidateHistoryEvent } from '@/lib/schemas/candidate-card';

export type HistoryDayGroup = {
  key: string;
  at: string;
  events: CandidateHistoryEvent[];
};

export type HistoryMonthGroup = {
  key: string;
  at: string;
  days: HistoryDayGroup[];
};

export function groupHistoryEvents(
  events: readonly CandidateHistoryEvent[],
): HistoryMonthGroup[] {
  const seen = new Set<string>();
  const months = new Map<string, HistoryMonthGroup>();
  const days = new Map<string, HistoryDayGroup>();
  for (const event of events) {
    if (seen.has(event.id)) continue;
    seen.add(event.id);
    const dayKey = kyivDate(new Date(event.occurredAt));
    const monthKey = dayKey.slice(0, 7);
    let month = months.get(monthKey);
    if (!month) {
      month = { key: monthKey, at: event.occurredAt, days: [] };
      months.set(monthKey, month);
    }
    let day = days.get(dayKey);
    if (!day) {
      day = { key: dayKey, at: event.occurredAt, events: [] };
      days.set(dayKey, day);
      month.days.push(day);
    }
    day.events.push(event);
  }
  return [...months.values()];
}
