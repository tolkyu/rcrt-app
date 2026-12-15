import { kyivDate } from '@/lib/kyiv-date';

export type HistoryDayGroup<T> = {
  key: string;
  at: string;
  events: T[];
};

export type HistoryMonthGroup<T> = {
  key: string;
  at: string;
  days: HistoryDayGroup<T>[];
};

export function groupHistoryEvents<
  T extends { id: string; occurredAt: string },
>(events: readonly T[]): HistoryMonthGroup<T>[] {
  const seen = new Set<string>();
  const months = new Map<string, HistoryMonthGroup<T>>();
  const days = new Map<string, HistoryDayGroup<T>>();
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
