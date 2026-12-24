import { describe, expect, it } from 'vitest';
import {
  gridHours,
  layoutDay,
  nextBlockId,
  wallMinutes,
} from '@/components/calendar/calendar-grid-model';
import {
  calendarUrlSearch,
  eventsByDay,
  hasWeekendEvents,
  parseCalendarUrl,
} from '@/components/calendar/calendar-model';
import { calendarEvent } from './fixtures';

const DAY = '2026-11-18';
const at = (
  id: string,
  startsAt: string,
  durationMinutes = 60,
  candidateName = id,
) =>
  calendarEvent({
    interviewId: id,
    startsAt,
    durationMinutes,
    candidateName,
  });
const shape = (blocks: ReturnType<typeof layoutDay>) =>
  blocks.map((block) => [block.id, block.column, block.columns]);

describe('wall clock and DST [ADR-025 §10]', () => {
  it.each([
    ['2026-03-28T07:00:00.000Z', 9 * 60],
    ['2026-03-29T06:00:00.000Z', 9 * 60],
    ['2026-10-24T06:00:00.000Z', 9 * 60],
    ['2026-10-25T07:00:00.000Z', 9 * 60],
  ])('places %s at the Kyiv hour', (instant, minutes) => {
    expect(wallMinutes(instant)).toBe(minutes);
  });

  it('follows the wall clock across the spring gap', () => {
    const [block] = layoutDay(
      '2026-03-29',
      [at('a', '2026-03-29T00:30:00.000Z')],
      true,
    );
    expect([block!.top, block!.end]).toEqual([150, 270]);
  });

  it('keeps the duration when the autumn hour repeats', () => {
    const [block] = layoutDay(
      '2026-10-25',
      [at('a', '2026-10-25T00:30:00.000Z')],
      true,
    );
    expect([block!.top, block!.end]).toEqual([210, 270]);
  });

  it('cuts an event which passes midnight', () => {
    const [block] = layoutDay(DAY, [at('a', `${DAY}T21:30:00.000Z`, 90)], true);
    expect([block!.top, block!.end]).toEqual([1410, 1440]);
  });
});

describe('overlaps', () => {
  const four = ['a', 'b', 'c', 'd'].map((id) => at(id, `${DAY}T09:00:00.000Z`));

  it('splits two and three into equal columns ordered by start then name', () => {
    expect(
      shape(
        layoutDay(
          DAY,
          [four[2]!, four[0]!, at('late', `${DAY}T09:30:00.000Z`)],
          true,
        ),
      ),
    ).toEqual([
      ['a', 0, 3],
      ['c', 1, 3],
      ['late', 2, 3],
    ]);
  });

  it('collapses four into two blocks and a counter in the week only', () => {
    const week = layoutDay(DAY, four, true);
    expect(shape(week)).toEqual([
      ['a', 0, 3],
      ['b', 1, 3],
      [`more:${DAY}:0`, 2, 3],
    ]);
    expect(week[2]!.hidden).toBe(2);
    expect(layoutDay(DAY, four, false).map((block) => block.columns)).toEqual([
      4, 4, 4, 4,
    ]);
  });

  it('keeps short neighbours apart because a block has a minimum height', () => {
    expect(
      shape(
        layoutDay(
          DAY,
          [
            at('a', `${DAY}T09:00:00.000Z`, 15),
            at('b', `${DAY}T09:30:00.000Z`, 15),
            at('c', `${DAY}T10:30:00.000Z`, 15),
          ],
          true,
        ),
      ),
    ).toEqual([
      ['a', 0, 2],
      ['b', 1, 2],
      ['c', 0, 1],
    ]);
  });

  it('counts every one of 500 events', () => {
    const many = Array.from({ length: 500 }, (_, index) =>
      at(`e${index}`, `${DAY}T09:00:00.000Z`),
    );
    const blocks = layoutDay(DAY, many, true);
    expect(blocks).toHaveLength(3);
    expect(blocks[2]!.hidden).toBe(498);
  });
});

describe('grid range and keys', () => {
  it('shows 08-20 and grows for events outside', () => {
    expect(gridHours([[]])).toEqual({ first: 8, last: 20 });
    expect(
      gridHours([
        layoutDay(
          DAY,
          [
            at('a', `${DAY}T04:30:00.000Z`),
            at('b', `${DAY}T19:00:00.000Z`, 240),
          ],
          true,
        ),
      ]),
    ).toEqual({ first: 6, last: 24 });
  });

  it('reports weekend events', () => {
    const week = ['2026-11-18', '2026-11-21'];
    const byDay = eventsByDay([at('a', '2026-11-21T09:00:00.000Z')]);
    expect(hasWeekendEvents(week, byDay)).toBe(true);
    expect(hasWeekendEvents(week, new Map())).toBe(false);
  });

  it('moves inside a day, between days with events and to the edges', () => {
    const days = [
      layoutDay(
        DAY,
        [at('a', `${DAY}T07:00:00.000Z`), at('b', `${DAY}T10:00:00.000Z`)],
        true,
      ),
      [],
      layoutDay(DAY, [at('c', `${DAY}T07:00:00.000Z`)], true),
    ];
    expect(nextBlockId(days, 'a', 'ArrowDown')).toBe('b');
    expect(nextBlockId(days, 'a', 'ArrowUp')).toBeUndefined();
    expect(nextBlockId(days, 'b', 'ArrowRight')).toBe('c');
    expect(nextBlockId(days, 'c', 'ArrowLeft')).toBe('a');
    expect(nextBlockId(days, 'c', 'Home')).toBe('a');
    expect(nextBlockId(days, 'a', 'End')).toBe('c');
  });
});

describe('view in the URL', () => {
  it('reads and writes the view and the weekends, and drops unknown values', () => {
    const read = (search: string) => {
      const params = new URLSearchParams(search);
      return parseCalendarUrl((name) => params.get(name));
    };
    expect(calendarUrlSearch(read('view=day&weekends=1'))).toBe(
      'view=day&weekends=1',
    );
    expect(calendarUrlSearch(read('view=month&weekends=yes'))).toBe('');
  });
});
