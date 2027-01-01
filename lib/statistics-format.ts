export function countChange(
  value: number,
  previous: number | null,
): number | null {
  if (previous === null || previous === 0) return null;
  const change =
    Math.round(Math.abs(((value - previous) / previous) * 100) * 10) / 10;
  return change === 0 ? 0 : value < previous ? -change : change;
}

export function formatCountChange(change: number): string {
  if (change === 0) return '0';
  return `${change > 0 ? '+' : '−'}${Math.abs(change).toLocaleString('uk-UA', { maximumFractionDigits: 1 })} %`;
}

export function formatStatisticsDay(day: string): string {
  return `${day.slice(8, 10)}.${day.slice(5, 7)}.${day.slice(0, 4)}`;
}
