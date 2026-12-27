import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, useSyncExternalStore, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CalendarView } from '@/components/calendar/calendar-view';
import { queryKeys } from '@/lib/query-keys';
import type { Calendar } from '@/lib/schemas/calendar';
import messages from '@/messages/uk.json';
import { calendarEvent, IDS, polygraphEvent } from './fixtures';

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => {
  const subscribe = (changed: () => void) => {
    window.addEventListener('urlchange', changed);
    return () => window.removeEventListener('urlchange', changed);
  };
  const read = () => window.location.search;
  return {
    useRouter: () => router,
    useSearchParams: () =>
      new URLSearchParams(useSyncExternalStore(subscribe, read, read)),
  };
});
vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    prefetch,
    ...props
  }: {
    href: string;
    children?: ReactNode;
    prefetch?: boolean;
  }) =>
    createElement(
      'a',
      { href, 'data-prefetch': String(prefetch), ...props },
      children,
    ),
}));

const t = messages.calendar;
const TODAY = '2026-11-18';
const NOW = new Date('2026-11-18T08:00:00.000Z');
const WEEK = queryKeys.calendar('2026-11-16', '2026-11-22');
const nativeReplace = window.history.replaceState.bind(window.history);
const fetchMock = vi.fn<typeof fetch>();

const problem = (status: number, code: string) =>
  new Response(JSON.stringify({ code }), {
    status,
    headers: { 'Content-Type': 'application/problem+json' },
  });
const answer = (body: Calendar) =>
  new Response(JSON.stringify(body), { status: 200 });

function show({
  data,
  search = '',
  verticals = [{ id: IDS.gambling, name: 'Гемблінг' }],
  today = TODAY,
}: {
  data?: Calendar;
  search?: string;
  verticals?: { id: string; name: string }[];
  today?: string;
} = {}) {
  const query = new URLSearchParams(search);
  if (!query.has('view')) query.set('view', 'list');
  nativeReplace(null, '', `/calendar?${query.toString()}`);
  const client = new QueryClient({
    defaultOptions: { queries: { retryDelay: 0, staleTime: 30_000 } },
  });
  if (data) client.setQueryData(WEEK, data);
  const tree = (day: string, stamp: string) =>
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages,
      children: createElement(QueryClientProvider, {
        client,
        children: createElement(CalendarView, {
          today: day,
          stamp,
          verticals,
        }),
      }),
    });
  const { rerender } = render(tree(today, 'grants-a'));
  update = (next) =>
    rerender(tree(next.today ?? today, next.stamp ?? 'grants-a'));
  return client;
}
let update: (next: { today?: string; stamp?: string }) => void = () => {};
const events = (...items: Calendar['items']): Calendar => ({
  items,
  truncated: false,
});
const rows = () =>
  [...document.querySelectorAll('[data-calendar-event]')].map(
    (node) => node as HTMLElement,
  );
const rowButton = (row: HTMLElement) => row.querySelector('button')!;
const loaded = () =>
  waitFor(() =>
    expect(document.querySelector('[data-calendar-skeleton]')).toBeNull(),
  );
const params = () => new URLSearchParams(window.location.search);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(window.history, 'replaceState').mockImplementation(
    (data, unused, url) => {
      nativeReplace(data, unused, url);
      window.dispatchEvent(new Event('urlchange'));
    },
  );
  fetchMock.mockImplementation(async () => answer(events()));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
  router.refresh.mockReset();
  router.push.mockReset();
  sessionStorage.clear();
});

describe('calendar list [PIPE-04, POLY-02]', () => {
  it('groups events under the Kyiv day with time, type, candidate, vacancy and state', async () => {
    show({
      data: events(
        calendarEvent(),
        calendarEvent({
          interviewId: IDS.second,
          candidateName: 'Ірина Мельник',
          kind: 'SCREENING',
          status: 'COMPLETED',
          startsAt: '2026-11-19T08:00:00.000Z',
        }),
      ),
    });
    await loaded();
    const day = screen.getByRole('region', {
      name: 'Середа, 18 листопада 2026',
    });
    const [first, second] = rows();
    expect(day.contains(first!)).toBe(true);
    expect(rowButton(first!).textContent).toContain('11:00–12:00');
    expect(rowButton(first!).textContent).toContain('Медіабаєр — Facebook');
    expect(first!.dataset.muted).toBeUndefined();
    expect(second!.dataset.muted).toBe('true');
    expect(second!.textContent).toContain(t.state.completed);
    expect(screen.getByRole('status').textContent).toBe(
      '16 – 22 листопада 2026',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('marks a pending reschedule', async () => {
    show({
      data: events(
        calendarEvent({
          status: 'RESCHEDULE_PENDING',
          reschedulePending: true,
        }),
      ),
    });
    await loaded();
    expect(rows()[0]!.textContent).toContain(t.state.pending);
    expect(rows()[0]!.dataset.muted).toBeUndefined();
  });

  it('says the week is empty', async () => {
    show({ data: events() });
    await loaded();
    expect(screen.getByText(t.emptyWeek)).toBeTruthy();
    expect(screen.getByText(t.emptyDay)).toBeTruthy();
  });

  it('separates a filtered empty result and resets the filters', async () => {
    show({ data: events(calendarEvent()), search: '?type=SCREENING' });
    await loaded();
    expect(screen.getByText(t.emptyFiltered)).toBeTruthy();
    await userEvent.click(screen.getAllByRole('button', { name: t.reset })[0]!);
    expect(window.location.search).toBe('?view=list');
    expect(rows()).toHaveLength(1);
  });

  it('hides the vertical filter for one vertical and shows it for two', () => {
    show({ data: events(calendarEvent()) });
    expect(screen.queryByText(t.vertical, { selector: 'label' })).toBeNull();
    cleanup();
    show({
      data: events(calendarEvent()),
      verticals: [
        { id: IDS.gambling, name: 'Гемблінг' },
        { id: IDS.crypto, name: 'Крипто' },
      ],
    });
    expect(screen.getByText(t.vertical, { selector: 'label' })).toBeTruthy();
  });

  it('warns about a truncated period', () => {
    show({ data: { items: [calendarEvent()], truncated: true } });
    expect(screen.getByText(t.truncated)).toBeTruthy();
  });
});

describe('period and day navigation', () => {
  it('moves by weeks, drops the open event and returns to today', async () => {
    show({ data: events(calendarEvent()), search: `?event=${IDS.interview}` });
    await screen.findByRole('dialog');
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: t.next }));
    expect(window.location.search).toBe('?view=list&date=2026-11-25');
    await waitFor(() =>
      expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
        '/api/v1/calendar?from=2026-11-23&to=2026-11-29',
      ),
    );
    await userEvent.click(screen.getByRole('button', { name: t.previous }));
    expect(window.location.search).toBe('?view=list&date=2026-11-18');
    await userEvent.click(screen.getByRole('button', { name: t.today }));
    expect(window.location.search).toBe('?view=list');
  });

  it('marks today and the selected day in the phone strip', async () => {
    show({ data: events(calendarEvent()) });
    const strip = screen.getByRole('group', { name: t.week });
    expect(within(strip).getAllByRole('button')).toHaveLength(5);
    const today = within(strip).getByRole('button', { name: /18 листопада/ });
    expect(today.getAttribute('aria-current')).toBe('date');
    expect(today.getAttribute('aria-pressed')).toBe('true');
    await userEvent.click(
      within(strip).getByRole('button', { name: /17 листопада/ }),
    );
    expect(params().get('date')).toBe('2026-11-17');
    const day = screen.getByRole('region', {
      name: 'Вівторок, 17 листопада 2026',
    });
    expect(within(day).getByText(t.emptyDay)).toBeTruthy();
  });
});

describe('event panel [D64]', () => {
  it('opens from a row, shows what the API returned and closes back to the row', async () => {
    show({ data: events(calendarEvent()) });
    const button = rowButton(rows()[0]!);
    await userEvent.click(button);
    const panel = await screen.findByRole('dialog', { name: t.panel.title });
    expect(params().get('event')).toBe(IDS.interview);
    await waitFor(() =>
      expect(document.activeElement?.textContent).toBe(t.panel.title),
    );
    expect(panel.textContent).toContain(t.kindFull.TL_INTERVIEW);
    expect(panel.textContent).toContain('11:00 – 12:00');
    expect(panel.textContent).toContain('meet.google.com/abc-defg-hij');
    expect(panel.textContent).toContain('Гемблінг · Віддалено');
    expect(panel.textContent).toContain(
      'Оксана Кравець · Рекрутер (Організатор)',
    );
    expect(panel.textContent).toContain('Василь Петренко · Тімлід');
    expect(panel.textContent).toContain('Чотири роки з Facebook');
    const join = within(panel).getByRole('link', { name: t.panel.join });
    expect(join.getAttribute('rel')).toBe('noopener noreferrer');
    expect(
      within(panel)
        .getByRole('link', { name: t.panel.openCard })
        .getAttribute('href'),
    ).toBe(`/candidates/${IDS.candidate}?app=${IDS.application}`);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(window.location.search).toBe('?view=list');
    await waitFor(() => expect(document.activeElement).toBe(button));
  });

  it('leaves out the summary, link and join when the API sends none', async () => {
    show({
      data: events(calendarEvent({ recruiterSummary: null, meetUrl: null })),
      search: `?event=${IDS.interview}`,
    });
    const panel = await screen.findByRole('dialog');
    expect(panel.textContent).not.toContain(t.panel.summary);
    expect(panel.textContent).not.toContain(t.panel.place);
    expect(
      within(panel).queryByRole('link', { name: t.panel.join }),
    ).toBeNull();
  });

  it('drops join after the end', async () => {
    vi.setSystemTime(new Date('2026-11-18T10:00:00.000Z'));
    show({
      data: events(calendarEvent()),
      search: `?event=${IDS.interview}`,
    });
    const panel = await screen.findByRole('dialog');
    expect(
      within(panel).queryByRole('link', { name: t.panel.join }),
    ).toBeNull();
  });

  it('downloads the calendar file once per press', async () => {
    const create = vi.fn(() => 'blob:ics');
    vi.stubGlobal(
      'URL',
      Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() }),
    );
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    let release: (response: Response) => void = () => {};
    fetchMock.mockImplementation(
      () => new Promise((resolve) => (release = resolve)),
    );
    show({
      data: events(calendarEvent()),
      search: `?event=${IDS.interview}`,
    });
    const panel = await screen.findByRole('dialog');
    const add = within(panel).getByRole('button', {
      name: t.panel.addToCalendar,
    });
    await userEvent.click(add);
    await userEvent.click(add);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `/api/v1/interviews/${IDS.interview}/ics`,
    );
    release(new Response('BEGIN:VCALENDAR'));
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
  });

  it.each([
    ['a rate limit', async () => problem(429, 'RATE_LIMITED')],
    ['a network failure', async () => Promise.reject(new TypeError('offline'))],
  ])('reports %s of the download', async (_case, reply) => {
    fetchMock.mockImplementation(reply);
    show({
      data: events(calendarEvent()),
      search: `?event=${IDS.interview}`,
    });
    const panel = await screen.findByRole('dialog');
    await userEvent.click(
      within(panel).getByRole('button', { name: t.panel.addToCalendar }),
    );
    expect((await within(panel).findByRole('alert')).textContent).toBe(
      t.downloadFailed,
    );
  });

  it('offers the same three actions from the phone row menu', async () => {
    show({ data: events(calendarEvent()) });
    await userEvent.click(
      screen.getByRole('button', { name: 'Дії: Дмитро Литвин' }),
    );
    const sheet = await screen.findByRole('dialog', { name: 'Дмитро Литвин' });
    expect(
      within(sheet)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([t.panel.join, t.panel.addToCalendar, t.panel.openCard]);
    await userEvent.click(
      within(sheet).getByRole('button', { name: t.panel.openCard }),
    );
    expect(router.push).toHaveBeenCalledWith(
      `/candidates/${IDS.candidate}?app=${IDS.application}`,
    );
  });
});

describe('screen states', () => {
  it('announces loading', () => {
    fetchMock.mockImplementation(() => new Promise(() => {}));
    show();
    expect(screen.getByText(messages.states.loading)).toBeTruthy();
  });

  it.each([
    [429, 'RATE_LIMITED'],
    [500, 'INTERNAL'],
  ])('keeps the toolbar and retries after %i', async (status, code) => {
    fetchMock.mockImplementation(async () => problem(status, code));
    show();
    const alert = await screen.findByRole('alert', {}, { timeout: 8_000 });
    expect(alert.textContent).toContain(messages.states.errorTitle);
    expect(screen.getByRole('button', { name: t.next })).toBeTruthy();
    fetchMock.mockImplementation(async () => answer(events(calendarEvent())));
    await userEvent.click(
      within(alert).getByRole('button', { name: messages.common.retry }),
    );
    await waitFor(() => expect(rows()).toHaveLength(1));
  });

  it('keeps the old events with a warning when a refetch fails', async () => {
    fetchMock.mockImplementation(async () => problem(500, 'INTERNAL'));
    const client = show({ data: events(calendarEvent()) });
    await client.invalidateQueries({ queryKey: queryKeys.calendarAll() });
    const alert = await screen.findByRole('alert', {}, { timeout: 8_000 });
    expect(alert.textContent).toContain(messages.states.errorTitle);
    expect(rows()).toHaveLength(1);
  });

  it.each([
    [401, 'UNAUTHENTICATED'],
    [403, 'FORBIDDEN'],
    [404, 'NOT_FOUND'],
  ])(
    'hides cached events and asks the server again after %i',
    async (status, code) => {
      fetchMock.mockImplementation(async () => problem(status, code));
      const client = show({
        data: events(calendarEvent()),
        search: `?event=${IDS.interview}`,
      });
      await client.invalidateQueries({ queryKey: queryKeys.calendarAll() });
      await waitFor(() => expect(rows()).toHaveLength(0));
      expect(screen.queryByText('Дмитро Литвин')).toBeNull();
      await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    },
  );
});

describe('grants, clock and focus', () => {
  const nextWeek = queryKeys.calendar('2026-11-23', '2026-11-29');
  const toolbarButton = () =>
    screen.getByRole('button', { name: t.today }) as HTMLButtonElement;

  it('drops every cached week when the grants change', async () => {
    fetchMock.mockImplementation(() => new Promise(() => {}));
    const client = show({ data: events(calendarEvent()) });
    client.setQueryData(nextWeek, events(calendarEvent()));
    update({ stamp: 'grants-b' });
    await waitFor(() => expect(rows()).toHaveLength(0));
    expect(screen.queryByText('Дмитро Литвин')).toBeNull();
    expect(client.getQueryData(nextWeek)).toBeUndefined();
  });

  it('asks for the new day after Kyiv midnight from Sunday to Monday', async () => {
    vi.useFakeTimers({
      toFake: ['Date', 'setInterval', 'clearInterval'],
    });
    vi.setSystemTime(new Date('2026-11-22T21:59:50.000Z'));
    show({ data: events(), today: '2026-11-22' });
    expect(router.refresh).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(router.refresh).toHaveBeenCalledTimes(1);
    update({ today: '2026-11-23' });
    expect(screen.getByText('23 – 29 листопада')).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it.each(['participant', 'vertical'])(
    'ignores an unknown %s from the URL',
    (name) => {
      show({
        data: events(calendarEvent()),
        search: `?${name}=${IDS.head}`,
        verticals: [
          { id: IDS.gambling, name: 'Гемблінг' },
          { id: IDS.crypto, name: 'Крипто' },
        ],
      });
      expect(rows()).toHaveLength(1);
      expect(screen.queryByRole('button', { name: t.reset })).toBeNull();
      const shown = screen
        .getAllByRole('combobox')
        .map((field) => field.textContent);
      expect(shown).toEqual([t.allTypes, t.allVerticals, t.allParticipants]);
    },
  );

  it('focuses the row after closing a deep link', async () => {
    show({ data: events(calendarEvent()), search: `?event=${IDS.interview}` });
    await screen.findByRole('dialog');
    await userEvent.keyboard('{Escape}');
    await waitFor(() =>
      expect(document.activeElement).toBe(rowButton(rows()[0]!)),
    );
  });

  it('keeps the focus when a live update cancels the open event', async () => {
    const client = show({ data: events(calendarEvent()) });
    await userEvent.click(rowButton(rows()[0]!));
    await screen.findByRole('dialog');
    act(() => {
      client.setQueryData(WEEK, events());
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(toolbarButton()));
    expect(window.location.search).toBe('?view=list');
  });

  it('forgets a download failure on close and on a week change', async () => {
    fetchMock.mockImplementation(async (input) =>
      String(input).includes('/ics')
        ? problem(500, 'INTERNAL')
        : answer(events(calendarEvent())),
    );
    show({ data: events(calendarEvent()), search: `?event=${IDS.interview}` });
    const press = async () => {
      const panel = await screen.findByRole('dialog');
      await userEvent.click(
        within(panel).getByRole('button', { name: t.panel.addToCalendar }),
      );
      await within(panel).findByRole('alert');
    };
    await press();
    await userEvent.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByText(t.downloadFailed)).toBeNull(),
    );
    await userEvent.click(rowButton(rows()[0]!));
    expect(
      within(await screen.findByRole('dialog')).queryByRole('alert'),
    ).toBeNull();
    await userEvent.keyboard('{Escape}');
    await userEvent.click(
      screen.getByRole('button', {
        name: 'Дії: Дмитро Литвин',
      }),
    );
    await userEvent.click(
      await screen.findByRole('button', { name: t.panel.addToCalendar }),
    );
    await screen.findByText(t.downloadFailed);
    await userEvent.click(screen.getByRole('button', { name: t.next }));
    await waitFor(() =>
      expect(screen.queryByText(t.downloadFailed)).toBeNull(),
    );
  });

  it.each([401, 403, 404])(
    'reads the calendar again when the download answers %i',
    async (status) => {
      fetchMock.mockImplementation(async (input) =>
        String(input).includes('/ics')
          ? problem(status, 'REFUSED')
          : answer(events(calendarEvent())),
      );
      show({
        data: events(calendarEvent()),
        search: `?event=${IDS.interview}`,
      });
      const panel = await screen.findByRole('dialog');
      await userEvent.click(
        within(panel).getByRole('button', { name: t.panel.addToCalendar }),
      );
      await waitFor(() =>
        expect(
          fetchMock.mock.calls.some(([input]) =>
            String(input).startsWith('/api/v1/calendar?'),
          ),
        ).toBe(true),
      );
    },
  );

  it('waits with the phone strip until the week is known', async () => {
    let release: (response: Response) => void = () => {};
    fetchMock.mockImplementation(
      () => new Promise((resolve) => (release = resolve)),
    );
    show();
    expect(screen.queryByRole('group', { name: t.week })).toBeNull();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    release(
      answer(events(calendarEvent({ startsAt: '2026-11-21T09:00:00.000Z' }))),
    );
    const strip = await screen.findByRole('group', { name: t.week });
    expect(within(strip).getAllByRole('button')).toHaveLength(7);
  });
});

const wide = () =>
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(min-width: 1280px)',
    addEventListener: () => {},
    removeEventListener: () => {},
  }));

describe('week, day and docked panel [D64]', () => {
  const saturday = calendarEvent({
    interviewId: IDS.second,
    candidateName: 'Ірина Мельник',
    startsAt: '2026-11-21T09:00:00.000Z',
  });

  it('opens the week grid on a desktop and hides the weekend', async () => {
    show({ data: events(calendarEvent()), search: '?view=week' });
    expect(
      await screen.findByRole('list', { name: 'Середа, 18 листопада 2026' }),
    ).toBeTruthy();
    expect(screen.getAllByRole('list')).toHaveLength(5);
    await userEvent.click(screen.getByRole('checkbox', { name: t.weekends }));
    expect(params().get('weekends')).toBe('1');
    expect(screen.getAllByRole('list')).toHaveLength(7);
  });

  it('never hides a weekend which has events', async () => {
    show({ data: events(saturday), search: '?view=week' });
    await screen.findByRole('button', { name: /Ірина Мельник/ });
    expect(screen.queryByRole('checkbox', { name: t.weekends })).toBeNull();
    expect(screen.getAllByRole('list')).toHaveLength(7);
  });

  it('steps by one day in the day view and switches the view', async () => {
    show({ data: events(calendarEvent()), search: '?view=day' });
    await userEvent.click(screen.getByRole('button', { name: t.next }));
    expect(params().get('date')).toBe('2026-11-19');
    expect(screen.queryByRole('checkbox', { name: t.weekends })).toBeNull();
    await userEvent.click(screen.getByRole('radio', { name: t.list }));
    expect(params().get('view')).toBe('list');
  });

  it('docks the panel from 1280, focuses it and returns to the block', async () => {
    wide();
    show({ data: events(calendarEvent()), search: '?view=week' });
    expect(screen.getByText(t.panel.empty)).toBeTruthy();
    const open = await screen.findByRole('button', { name: /Дмитро Литвин/ });
    await userEvent.click(open);
    const panel = await screen.findByRole('region', { name: t.panel.title });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(
      within(panel).getByRole('heading', { name: t.panel.title }),
    );
    await userEvent.keyboard('{Escape}');
    expect(params().get('event')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(open));
    expect(screen.getByText(t.panel.empty)).toBeTruthy();
  });

  it('drops the open event on a view change so no sheet covers the list', async () => {
    wide();
    show({
      data: events(calendarEvent()),
      search: `?view=week&event=${IDS.interview}`,
    });
    await screen.findByRole('region', { name: t.panel.title });
    await userEvent.click(screen.getByRole('radio', { name: t.list }));
    expect(params().get('event')).toBeNull();
    await loaded();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('adds a history entry for the jump to a crowded day', async () => {
    const push = vi.spyOn(window.history, 'pushState');
    const crowd = ['1', '2', '3', '4'].map((id) =>
      calendarEvent({ interviewId: id, candidateName: `Кандидат ${id}` }),
    );
    show({ data: events(...crowd), search: '?view=week' });
    await userEvent.click(
      await screen.findByRole('button', {
        name: /^Ще 2 події, \d+ [а-яі]+\. Відкрити день$/,
      }),
    );
    expect(push).toHaveBeenCalledOnce();
    expect(String(push.mock.calls[0]![2])).toContain('view=day');
  });
});

describe('polygraph session [UI-04, D249, D253]', () => {
  const open = `?event=${IDS.head}`;

  it('shows the list row with its type, one hour and the subtitle', async () => {
    show({ data: events(polygraphEvent()) });
    await loaded();
    const [row] = rows();
    expect(row!.dataset.calendarEvent).toBe(IDS.head);
    expect(rowButton(row!).textContent).toContain('13:00–14:00');
    expect(rowButton(row!).textContent).toContain(t.kind.POLYGRAPH);
    expect(screen.getByText(t.subtitle)).toBeTruthy();
    expect(row!.dataset.muted).toBeUndefined();
  });

  it.each(['COMPLETED', 'NO_SHOW_CANDIDATE'] as const)(
    'mutes a %s session',
    async (status) => {
      show({ data: events(polygraphEvent({ status })) });
      await loaded();
      expect(rows()[0]!.dataset.muted).toBe('true');
    },
  );

  it.each(['week', 'day'])('draws the block in the %s grid', async (view) => {
    show({ data: events(polygraphEvent()), search: `?view=${view}` });
    const block = await screen.findByRole('button', {
      name: /13:00–14:00, Поліграф, Марія Ткачук/,
    });
    expect(block.dataset.calendarEvent).toBe(IDS.head);
  });

  it('shows the place and the HR instead of Meet and participants', async () => {
    show({
      data: events(
        polygraphEvent({
          participants: [
            ...polygraphEvent().participants,
            {
              userId: IDS.recruiter,
              name: 'Наталія Бондар',
              role: 'HEAD_HR',
              organiser: false,
            },
          ],
        }),
      ),
      search: open,
    });
    const panel = await screen.findByRole('dialog', { name: t.panel.title });
    expect(panel.textContent).toContain(t.panel.venue);
    expect(panel.textContent).toContain('Київ, вул. Хрещатик, 1');
    expect(panel.textContent).toContain(t.panel.participants);
    expect(panel.textContent).toContain(
      `Ганна Савчук · ${messages.common.roles.HR}`,
    );
    expect(panel.textContent).toContain(
      `Наталія Бондар · ${messages.common.roles.HEAD_HR}`,
    );
    expect(panel.textContent).not.toContain(t.panel.place);
    expect(
      within(panel).queryByRole('link', { name: t.panel.join }),
    ).toBeNull();
    expect(
      within(panel)
        .getByRole('link', { name: t.panel.openCard })
        .getAttribute('href'),
    ).toBe(`/candidates/${IDS.candidate}?app=${IDS.application}`);
  });

  it('downloads the file of the session, not of an interview', async () => {
    fetchMock.mockImplementation(async () => problem(429, 'RATE_LIMITED'));
    show({ data: events(polygraphEvent()), search: open });
    const panel = await screen.findByRole('dialog');
    await userEvent.click(
      within(panel).getByRole('button', { name: t.panel.addToCalendar }),
    );
    expect((await within(panel).findByRole('alert')).textContent).toBe(
      t.downloadFailed,
    );
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `/api/v1/polygraphs/${IDS.head}/ics`,
    );
  });

  it('offers two actions from the phone row menu', async () => {
    show({ data: events(polygraphEvent()) });
    await userEvent.click(
      screen.getByRole('button', { name: 'Дії: Марія Ткачук' }),
    );
    const sheet = await screen.findByRole('dialog', { name: 'Марія Ткачук' });
    expect(
      within(sheet)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([t.panel.addToCalendar, t.panel.openCard]);
  });
});

describe('calendar file name [D253]', () => {
  it.each([
    ['interview.ics', calendarEvent(), IDS.interview],
    ['polygraph.ics', polygraphEvent(), IDS.head],
  ])('saves %s', async (fileName, event, id) => {
    vi.stubGlobal(
      'URL',
      Object.assign(URL, {
        createObjectURL: vi.fn(() => 'blob:ics'),
        revokeObjectURL: vi.fn(),
      }),
    );
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    fetchMock.mockImplementation(async () => new Response('BEGIN:VCALENDAR'));
    show({ data: events(event), search: `?event=${id}` });
    const panel = await screen.findByRole('dialog');
    await userEvent.click(
      within(panel).getByRole('button', { name: t.panel.addToCalendar }),
    );
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe(
      fileName,
    );
  });
});
