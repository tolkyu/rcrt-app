const KYIV = 'Europe/Kyiv';
const INPUT =
  /^(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})T(?<hour>\d{2}):(?<minute>\d{2})$/;
const HOUR_MS = 3_600_000;

const wallFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: KYIV,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

function wall(at: Date) {
  const parts = Object.fromEntries(
    wallFormat.formatToParts(at).map((part) => [part.type, part.value]),
  );
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
  };
}

const offsetMs = (at: Date) => {
  const { year, month, day, hour, minute } = wall(at);
  return Date.UTC(year, month - 1, day, hour, minute) - at.getTime();
};

const pad = (value: number) => String(value).padStart(2, '0');

export function toKyivInput(at: Date): string {
  const { year, month, day, hour, minute } = wall(at);
  return `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}`;
}

/** Kyiv offsets are whole hours, so the next UTC hour boundary is also the next Kyiv one. */
export function nextFullHourInput(now: Date): string {
  const next = Math.floor(now.getTime() / HOUR_MS + 1) * HOUR_MS;
  return toKyivInput(new Date(next));
}

/** A `datetime-local` value is a Kyiv wall time; returns the UTC instant, or null for a malformed value or a wall time that does not exist (spring-forward gap). */
export function kyivInputToIso(value: string): string | null {
  const match = INPUT.exec(value);
  if (!match) return null;
  const part = (name: string) => Number(match.groups?.[name]);
  const asUtc = Date.UTC(
    part('year'),
    part('month') - 1,
    part('day'),
    part('hour'),
    part('minute'),
  );
  const first = asUtc - offsetMs(new Date(asUtc));
  const instant = new Date(asUtc - offsetMs(new Date(first)));
  return Number.isNaN(instant.getTime()) || toKyivInput(instant) !== value
    ? null
    : instant.toISOString();
}
