import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, type ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CalendarGrid } from '@/components/calendar/calendar-grid';
import { eventsByDay } from '@/components/calendar/calendar-model';
import messages from '@/messages/uk.json';
import { calendarEvent, IDS } from './fixtures';

const t = messages.calendar;
const DAYS = ['2026-11-18', '2026-11-19'];
const EVENTS = [
  calendarEvent(),
  calendarEvent({
    interviewId: IDS.second,
    candidateName: 'Ірина Мельник',
    status: 'RESCHEDULE_PENDING',
    reschedulePending: true,
    startsAt: '2026-11-18T12:00:00.000Z',
  }),
  calendarEvent({
    interviewId: IDS.application,
    candidateName: 'Тарас Шевчук',
    status: 'COMPLETED',
    startsAt: '2026-11-19T07:00:00.000Z',
  }),
];

function show(props: Partial<ComponentProps<typeof CalendarGrid>> = {}) {
  const handlers = {
    onOpen: vi.fn(),
    onClose: vi.fn(),
    onShowDay: vi.fn(),
  };
  render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages,
      children: createElement(CalendarGrid, {
        days: DAYS,
        byDay: eventsByDay(EVENTS),
        single: false,
        today: DAYS[0]!,
        focusDay: DAYS[0]!,
        now: Date.parse('2026-11-18T08:00:00.000Z'),
        openId: undefined,
        dialog: false,
        emptyText: t.emptyWeek,
        ...handlers,
        ...props,
      }),
    }),
  );
  return handlers;
}
const block = (name: RegExp) => screen.getByRole('button', { name });

afterEach(cleanup);

describe('hour grid [D64]', () => {
  it('names each day list and each block', () => {
    show();
    const day = screen.getByRole('list', {
      name: 'Середа, 18 листопада 2026',
    });
    expect(within(day).getAllByRole('button')).toHaveLength(2);
    expect(
      screen.getByRole('button', {
        name: `Середа, 18 листопада 2026, 14:00–15:00, ${t.kindFull.TL_INTERVIEW}, Ірина Мельник, ${t.state.pending}`,
      }),
    ).toBeTruthy();
    expect(screen.queryByRole('grid')).toBeNull();
    expect(block(/Тарас Шевчук/).dataset.muted).toBe('true');
    expect(document.querySelector('[data-now-line]')).toBeTruthy();
  });

  it('has one tab stop and moves with the arrows', async () => {
    const handlers = show();
    const stops = () =>
      screen.getAllByRole('button').filter((node) => node.tabIndex === 0);
    expect(stops()).toEqual([block(/Дмитро/)]);
    await userEvent.tab();
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(block(/Ірина/));
    await userEvent.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(block(/Тарас/));
    await userEvent.keyboard('{Home}');
    expect(document.activeElement).toBe(block(/Дмитро/));
    await userEvent.keyboard('{End}');
    expect(stops()).toEqual([block(/Тарас/)]);
    await userEvent.keyboard('{Enter}');
    expect(handlers.onOpen).toHaveBeenCalledWith(IDS.application);
  });

  it('closes the open event with Escape', async () => {
    const handlers = show({ openId: IDS.interview });
    expect(block(/Дмитро/).getAttribute('aria-current')).toBe('true');
    act(() => block(/Дмитро/).focus());
    await userEvent.keyboard('{Escape}');
    expect(handlers.onClose).toHaveBeenCalled();
  });

  it('sends a crowded slot to the day view', async () => {
    const crowd = ['1', '2', '3', '4'].map((id) =>
      calendarEvent({ interviewId: id, candidateName: `Кандидат ${id}` }),
    );
    const handlers = show({ byDay: eventsByDay(crowd) });
    await userEvent.click(block(/^\+2, Середа/));
    expect(handlers.onShowDay).toHaveBeenCalledWith(DAYS[0]);
  });

  it('shows the participants in the day view', () => {
    show({ single: true, days: [DAYS[0]!] });
    expect(block(/Дмитро/).textContent).toContain('Василь Петренко');
  });

  it('keeps the grid and says why it is empty', () => {
    show({ byDay: new Map() });
    expect(screen.getByText(t.emptyWeek)).toBeTruthy();
    expect(screen.getAllByRole('list')).toHaveLength(2);
  });
});
