const day = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('uk-UA', { timeZone: 'UTC', ...options });

const weekdayLong = day({ weekday: 'long' });
const weekdayShort = day({ weekday: 'short' });
const dayMonth = day({ day: 'numeric', month: 'long' });
const clock = new Intl.DateTimeFormat('uk-UA', {
  timeZone: 'Europe/Kyiv',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const capitalize = (text: string) =>
  text.charAt(0).toLocaleUpperCase('uk') + text.slice(1);

export const dayTitle = (value: string) => {
  const date = new Date(value);
  return `${capitalize(weekdayLong.format(date))}, ${dayMonth.format(date)} ${value.slice(0, 4)}`;
};

export const dayAndMonth = (value: string) => dayMonth.format(new Date(value));

export const shortWeekday = (value: string) =>
  capitalize(weekdayShort.format(new Date(value)));

export const dayNumber = (value: string) => String(Number(value.slice(8)));

export function rangeTitle(from: string, to: string) {
  const start = new Date(from);
  const end = new Date(to);
  const startYear = from.slice(0, 4);
  const endYear = to.slice(0, 4);
  if (startYear !== endYear)
    return {
      text: `${dayMonth.format(start)} ${startYear} – ${dayMonth.format(end)}`,
      year: endYear,
    };
  const first =
    from.slice(0, 7) === to.slice(0, 7)
      ? dayNumber(from)
      : dayMonth.format(start);
  return { text: `${first} – ${dayMonth.format(end)}`, year: endYear };
}

export const clockTime = (instant: number | string) =>
  clock.format(new Date(instant));

export const timeRange = (start: string, end: number, gap = '') =>
  `${clockTime(start)}${gap}–${gap}${clockTime(end)}`;

export const toolbarTitle = (
  selected: string,
  days: readonly string[],
  single: boolean,
) =>
  single
    ? { text: dayTitle(selected).slice(0, -5), year: selected.slice(0, 4) }
    : rangeTitle(days[0]!, days[6]!);
