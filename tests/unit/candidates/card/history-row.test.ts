import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { groupHistoryEvents } from '@/components/candidates/candidate-history-groups';
import { CandidateHistoryRow } from '@/components/candidates/candidate-history-row';
import {
  candidateHistoryEventSchema,
  type CandidateHistoryEvent,
} from '@/lib/schemas/candidate-card';
import messages from '../../../../messages/uk.json' with { type: 'json' };

const copy = messages.candidates;
const ACTOR = '00000000-0000-4000-8000-000000000001';
let counter = 0;

function event(
  occurredAt: string,
  overrides: Record<string, unknown> = {},
): CandidateHistoryEvent {
  counter += 1;
  return candidateHistoryEventSchema.parse({
    id: String(counter),
    type: 'candidate.created',
    occurredAt,
    actor: null,
    applicationId: null,
    ...overrides,
  });
}

function mountRow(value: CandidateHistoryEvent) {
  const children: ReactNode = createElement(
    'ul',
    null,
    createElement(CandidateHistoryRow, { event: value }),
  );
  return render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages: { candidates: copy },
      children,
    }),
  );
}

function summary(events: readonly CandidateHistoryEvent[]) {
  return groupHistoryEvents(events).map((month) => [
    month.key,
    month.days.map((day) => [day.key, day.events.map((item) => item.id)]),
  ]);
}

afterEach(cleanup);

describe('history grouping in Europe/Kyiv [CAND-04-2]', () => {
  it.each([
    [
      'UTC midnight is 02:00 in winter',
      '2026-12-07T00:00:00.000Z',
      '2026-12-07',
    ],
    [
      '22:00Z is already the next Kyiv day in winter',
      '2026-12-06T22:00:00.000Z',
      '2026-12-07',
    ],
    [
      '21:59:59Z is still the previous Kyiv day in winter',
      '2026-12-06T21:59:59.999Z',
      '2026-12-06',
    ],
    [
      '21:00Z is the next Kyiv day in summer',
      '2026-06-30T21:00:00.000Z',
      '2026-07-01',
    ],
    [
      '20:59:59Z is still the previous Kyiv day in summer',
      '2026-06-30T20:59:59.999Z',
      '2026-06-30',
    ],
    ['year rollover in winter', '2026-12-31T22:00:00.000Z', '2027-01-01'],
    [
      'spring forward: first instant of the short day',
      '2026-03-28T22:00:00.000Z',
      '2026-03-29',
    ],
    [
      'spring forward: last instant of the short day',
      '2026-03-29T20:59:59.999Z',
      '2026-03-29',
    ],
    ['spring forward: next day', '2026-03-29T21:00:00.000Z', '2026-03-30'],
    [
      'autumn back: first instant of the long day',
      '2026-10-24T21:00:00.000Z',
      '2026-10-25',
    ],
    [
      'autumn back: last instant of the long day',
      '2026-10-25T21:59:59.999Z',
      '2026-10-25',
    ],
    ['autumn back: next day', '2026-10-25T22:00:00.000Z', '2026-10-26'],
  ])('%s', (_name, occurredAt, day) => {
    const [month] = groupHistoryEvents([event(occurredAt)]);
    expect(month?.days.map((item) => item.key)).toEqual([day]);
    expect(month?.key).toBe(day.slice(0, 7));
  });

  it('groups by month then day and keeps newest-first input order', () => {
    const [a, b, c, d, e] = [
      event('2026-12-07T10:00:00.000Z'),
      event('2026-12-07T08:00:00.000Z'),
      event('2026-12-01T10:00:00.000Z'),
      event('2026-11-30T22:30:00.000Z'),
      event('2026-11-30T10:00:00.000Z'),
    ];
    const all = [a, b, c, d, e].flatMap((item) => (item ? [item] : []));
    expect(summary(all)).toEqual([
      [
        '2026-12',
        [
          ['2026-12-07', [a?.id, b?.id]],
          ['2026-12-01', [c?.id, d?.id]],
        ],
      ],
      ['2026-11', [['2026-11-30', [e?.id]]]],
    ]);
  });

  it('keeps the first occurrence of a repeated event id and drops later copies', () => {
    const first = event('2026-12-07T10:00:00.000Z');
    const repeated = candidateHistoryEventSchema.parse({
      ...first,
      occurredAt: '2026-11-01T10:00:00.000Z',
    });
    const other = event('2026-12-07T09:00:00.000Z');
    expect(summary([first, other, repeated, first])).toEqual([
      ['2026-12', [['2026-12-07', [first.id, other.id]]]],
    ]);
  });

  it('merges a day that reappears later into its first group without reordering', () => {
    const a = event('2026-12-07T10:00:00.000Z');
    const b = event('2026-12-06T10:00:00.000Z');
    const c = event('2026-12-07T08:00:00.000Z');
    expect(summary([a, b, c])).toEqual([
      [
        '2026-12',
        [
          ['2026-12-07', [a.id, c.id]],
          ['2026-12-06', [b.id]],
        ],
      ],
    ]);
  });

  it('is empty for no events and does not mutate its input', () => {
    expect(groupHistoryEvents([])).toEqual([]);
    const input = [event('2026-12-07T10:00:00.000Z')];
    const copyOfInput = structuredClone(input);
    groupHistoryEvents(input);
    expect(input).toEqual(copyOfInput);
  });

  it('infers nothing beyond the supplied events', () => {
    const [month] = groupHistoryEvents([
      event('2026-12-07T10:00:00.000Z', {
        type: 'application.stage_changed',
        applicationId: ACTOR,
        data: { from: 'NEW', to: 'POLYGRAPH' },
      }),
    ]);
    expect(month?.days[0]?.events).toHaveLength(1);
    expect(JSON.stringify(month)).not.toContain('IN_WORK');
  });
});

describe('history row [CAND-04-2, D139]', () => {
  it('renders sentence, actor, Kyiv winter time and a stable id', () => {
    const { container } = mountRow(
      event('2026-12-07T10:00:00.000Z', {
        id: '9007199254740993',
        type: 'application.stage_changed',
        actor: { id: ACTOR, fullName: 'Іван Петренко', isActive: true },
        data: { from: 'NEW', to: 'IN_WORK' },
      }),
    );
    expect(screen.getByText('Змінено етап: Новий → В роботі')).toBeTruthy();
    expect(screen.getByText('Іван Петренко')).toBeTruthy();
    expect(container.querySelector('[data-slot="avatar"]')?.textContent).toBe(
      'ІП',
    );
    const time = container.querySelector('time');
    expect(time?.textContent).toBe('12:00');
    expect(time?.getAttribute('datetime')).toBe('2026-12-07T10:00:00.000Z');
    expect(container.querySelector('li')?.getAttribute('data-event-id')).toBe(
      '9007199254740993',
    );
  });

  it('shows summer Kyiv time', () => {
    const { container } = mountRow(event('2026-07-01T10:00:00.000Z'));
    expect(container.querySelector('time')?.textContent).toBe('13:00');
  });

  it('shows the system actor with a neutral initial', () => {
    const { container } = mountRow(event('2026-12-07T10:00:00.000Z'));
    expect(screen.getByText(copy.history.system)).toBeTruthy();
    expect(container.querySelector('[data-slot="avatar"]')?.textContent).toBe(
      'С',
    );
  });

  it('marks an inactive actor and keeps initials from the name only', () => {
    const { container } = mountRow(
      event('2026-12-07T10:00:00.000Z', {
        actor: { id: ACTOR, fullName: 'Олена Коваль', isActive: false },
      }),
    );
    expect(screen.getByText(`Олена Коваль ${copy.list.inactive}`)).toBeTruthy();
    expect(container.querySelector('[data-slot="avatar"]')?.textContent).toBe(
      'ОК',
    );
  });

  it('names changed fields only and never renders old or new values', () => {
    const { container } = mountRow(
      event('2026-12-07T10:00:00.000Z', {
        type: 'candidate.updated',
        data: {
          fields: ['phone', 'phone', 'zzUnknown'],
          old: '+380501234567',
          new: '+380509999999',
          value: 'secret',
        },
      }),
    );
    expect(screen.getByText('Змінено: Телефон, Інше поле')).toBeTruthy();
    expect(container.textContent).not.toMatch(/380|secret|zzUnknown/);
  });

  it('falls back to neutral text for missing or unknown payload parts', () => {
    const { container } = mountRow(
      event('2026-12-07T10:00:00.000Z', {
        type: 'candidate.file_uploaded',
        data: { kind: 'SECRET_KIND' },
      }),
    );
    expect(screen.getByText(copy.history.events.fileUploaded)).toBeTruthy();
    expect(container.textContent).not.toContain('SECRET_KIND');
    cleanup();
    mountRow(event('2026-12-07T10:00:00.000Z', { type: 'candidate.updated' }));
    expect(screen.getByText(copy.history.events.updatedBare)).toBeTruthy();
  });

  it('does not render raw reason codes or application ids', () => {
    const { container } = mountRow(
      event('2026-12-07T10:00:00.000Z', {
        type: 'application.stage_changed',
        applicationId: ACTOR,
        data: { from: 'NEW', to: 'REJECTED', reasonCode: 'internal_reason' },
      }),
    );
    expect(container.textContent).not.toContain('internal_reason');
    expect(container.innerHTML).not.toContain(ACTOR);
  });

  it('renders no controls', () => {
    const { container } = mountRow(event('2026-12-07T10:00:00.000Z'));
    expect(
      container.querySelector('a, button, input, select, [role="button"]'),
    ).toBeNull();
  });
});
