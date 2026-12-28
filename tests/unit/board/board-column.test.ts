import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BoardClockProvider } from '@/components/applications/board/board-card';
import { BoardColumnView } from '@/components/applications/board/board-column';
import { BoardStageTabs } from '@/components/applications/board/board-stage-tabs';
import type { BoardCard, BoardColumn } from '@/lib/schemas/application-board';
import messages from '@/messages/uk.json';
import { polygraphState } from '@/server/domain/polygraph/state';

const t = messages.candidates.board;
const pipeline = messages.applications.pipeline;
const ID = '5b0f7c1a-2a53-4c55-9d7e-0c6a1f2b3c4d';

const card = (overrides: Partial<BoardCard> = {}): BoardCard => ({
  id: ID,
  version: 3,
  stage: 'NEW',
  candidate: { id: ID, fullName: 'Соломія Гриценко', initials: 'СГ' },
  vacancy: { id: ID, number: '9', title: 'Медіабаєр — Facebook' },
  owner: { id: ID, fullName: 'Олена Коваль' },
  stageEnteredAt: '2026-11-13T09:00:00.000Z',
  tlDecision: null,
  isOwner: true,
  teamLeadName: null,
  screeningAt: null,
  interview: null,
  polygraph: null,
  offerState: null,
  blocked: [],
  actions: [],
  ...overrides,
});
const column = (overrides: Partial<BoardColumn> = {}): BoardColumn => ({
  stage: 'NEW',
  count: 1,
  countCapped: false,
  items: [card()],
  nextCursor: null,
  ...overrides,
});

function show(
  props: Partial<Parameters<typeof BoardColumnView>[0]> = {},
  onOpen = vi.fn<Parameters<typeof BoardColumnView>[0]['onOpen']>(() =>
    Promise.resolve(true),
  ),
) {
  const onLoadMore = vi.fn();
  render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages,
      children: createElement(BoardColumnView, {
        column: column(),
        hidden: false,
        now: new Date('2026-11-16T09:00:00.000Z'),
        drop: 'idle',
        reason: null,
        ghost: null,
        draggingId: null,
        pending: null,
        page: 'idle',
        onOpen,
        onLoadMore,
        ...props,
      }),
    }),
  );
  return { onOpen, onLoadMore };
}

afterEach(cleanup);

describe('board column and card [D138, UI-01]', () => {
  it('shows the card facts and links to the candidate with the application', () => {
    show({
      column: column({
        items: [card({ teamLeadName: 'Василь Шевченко' })],
      }),
    });
    const link = screen.getByRole('link');
    expect(link.getAttribute('href')).toBe(`/candidates/${ID}?app=${ID}`);
    const item = link.closest('li')!;
    expect(item.textContent).toContain('V-0009 · Медіабаєр — Facebook');
    expect(item.textContent).toContain('Василь Шевченко');
    expect(item.textContent).toContain('3 дн.');
    expect(link.getAttribute('aria-label')).toContain('Соломія Гриценко');
  });

  it('gives a card without server actions no menu and no decision buttons', () => {
    show();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('gives the Team Lead the two decisions from actions[] and opens the matching dialog', () => {
    const item = card({
      stage: 'SUBMITTED_TO_TL',
      tlDecision: 'PENDING',
      actions: [
        { action: 'TL_ACCEPT', to: 'TL_INTERVIEW', onBehalf: false },
        { action: 'TL_DECLINE', to: 'REJECTED', onBehalf: false },
      ],
    });
    const { onOpen } = show({
      column: column({ stage: 'SUBMITTED_TO_TL', items: [item] }),
    });
    fireEvent.click(
      screen.getByRole('button', { name: pipeline.actions.accept }),
    );
    expect(onOpen).toHaveBeenCalledWith({
      kind: 'accept',
      card: item,
      ghost: false,
    });
    expect(
      screen.getByRole('button', { name: pipeline.actions.decline }),
    ).toBeTruthy();
  });

  it('writes counts over the cap as 1000+ in the pill and in the heading label', () => {
    show({ column: column({ count: 1000, countCapped: true }) });
    const heading = screen.getByRole('heading', { level: 2 });
    expect(heading.textContent).toContain('1000+');
    expect(heading.getAttribute('aria-label')).toContain('1000');
  });

  it('offers the next page, keeps the button focusable while loading, and offers retry after a failure', () => {
    const { onLoadMore } = show({ column: column({ nextCursor: 'next' }) });
    fireEvent.click(
      screen.getByRole('button', { name: messages.candidates.list.loadMore }),
    );
    expect(onLoadMore).toHaveBeenCalledWith('NEW');
    cleanup();
    show({ column: column({ nextCursor: 'next' }), page: 'loading' });
    expect(screen.getByRole('button').getAttribute('aria-disabled')).toBe(
      'true',
    );
    cleanup();
    show({ column: column({ nextCursor: 'next' }), page: 'error' });
    expect(screen.getByRole('alert').textContent).toBe(t.pageFailed);
    expect(
      screen.getByRole('button', { name: messages.common.retry }),
    ).toBeTruthy();
  });

  it('says the column is empty and shows the drop reason chip', () => {
    show({
      column: column({ count: 0, items: [] }),
      drop: 'forbidden',
      reason: t.drop.back,
    });
    expect(screen.getByText(t.columnEmpty)).toBeTruthy();
    expect(screen.getByText(t.drop.back)).toBeTruthy();
  });
});

describe('mobile stage tabs', () => {
  const tabs = [
    { stage: 'NEW' as const, label: 'Нові', count: '2' },
    { stage: 'IN_WORK' as const, label: 'В роботі', count: '0' },
  ];

  it('keeps one tab in the tab order and moves with the arrow keys', () => {
    Element.prototype.scrollIntoView = vi.fn();
    const onSelect = vi.fn();
    render(
      createElement(NextIntlClientProvider, {
        locale: 'uk',
        messages,
        children: createElement(BoardStageTabs, {
          tabs,
          active: 'NEW',
          onSelect,
        }),
      }),
    );
    const [first, second] = screen.getAllByRole('tab');
    expect(first?.getAttribute('aria-selected')).toBe('true');
    expect(second?.getAttribute('tabindex')).toBe('-1');
    fireEvent.keyDown(first!, { key: 'ArrowRight' });
    expect(onSelect).toHaveBeenCalledWith('IN_WORK');
    expect(document.activeElement).toBe(second);
  });
});

describe('interview on the board [PIPE-08, RESCH-01..05]', () => {
  const planned = {
    status: 'SCHEDULED' as const,
    scheduledAt: '2026-11-20T13:00:00.000Z',
    reschedule: null,
  };
  const at = (overrides: Partial<BoardCard>) =>
    show({
      column: column({
        stage: 'TL_INTERVIEW',
        items: [card({ stage: 'TL_INTERVIEW', ...overrides })],
      }),
    });
  const line = () =>
    document.querySelector('[data-board-interview]')?.textContent;

  it.each([
    ['the planned time', planned, '20.11, 15:00'],
    [
      'a request without an answer',
      { ...planned, reschedule: 'PENDING_RECRUITER' as const },
      pipeline.interview.pendingReschedule,
    ],
    [
      'a missed interview',
      { ...planned, status: 'NO_SHOW_TL' as const },
      pipeline.interview.needsNewTime,
    ],
    [
      'a time long past',
      { ...planned, scheduledAt: '2020-01-10T13:00:00.000Z' },
      `10.01, 15:00 · ${pipeline.status.overdue}`,
    ],
  ])('shows %s', (_name, interview, text) => {
    vi.useFakeTimers({
      toFake: ['Date'],
      now: new Date('2026-11-16T09:00:00Z'),
    });
    at({ interview });
    expect(line()).toBe(text);
    vi.useRealTimers();
  });

  it('marks the interview overdue on a board left open', async () => {
    vi.useFakeTimers({ now: new Date('2026-11-20T14:59:30Z') });
    render(
      createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages,
        children: createElement(BoardClockProvider, {
          children: createElement(BoardColumnView, {
            column: column({
              stage: 'TL_INTERVIEW',
              items: [card({ stage: 'TL_INTERVIEW', interview: planned })],
            }),
            hidden: false,
            now: new Date(),
            drop: 'idle',
            reason: null,
            ghost: null,
            draggingId: null,
            pending: null,
            page: 'idle',
            onOpen: () => Promise.resolve(true),
            onLoadMore: () => undefined,
          }),
        }),
      }),
    );
    expect(line()).toBe('20.11, 15:00');
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(line()).toBe(`20.11, 15:00 · ${pipeline.status.overdue}`);
    vi.useRealTimers();
  });

  it('offers the Team Lead the result and the new time, not on behalf', () => {
    const own = (action: 'TL_INTERVIEW_PASS' | 'TL_CONFIRM_COUNTER') => ({
      action,
      to: 'TL_INTERVIEW' as const,
      onBehalf: false,
    });
    const { onOpen } = at({
      interview: planned,
      actions: [own('TL_INTERVIEW_PASS'), own('TL_CONFIRM_COUNTER')],
    });
    fireEvent.click(
      screen.getByRole('button', { name: pipeline.interview.confirmTime }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: pipeline.interview.pass }),
    );
    expect(onOpen.mock.calls.map(([opening]) => opening.kind)).toEqual([
      'acceptCounter',
      'pass',
    ]);
  });
});

describe('offer chip [HIST-02, D278]', () => {
  const t = messages.applications.offer.board;
  const at = (stage: BoardCard['stage'], offerState: BoardCard['offerState']) =>
    show({
      column: column({ stage, items: [card({ stage, offerState })] }),
    });
  const chip = () =>
    document.querySelector('[data-board-interview]')?.textContent;

  it.each([
    ['NONE', 'Немає оферу'],
    ['PREPARING', t.PREPARING],
    ['DRAFT', t.DRAFT],
    ['SENT', 'Чекаємо відповідь'],
    ['ACCEPTED', t.ACCEPTED],
    ['DECLINED', t.DECLINED],
    ['EXPIRED', 'Термін минув'],
    ['SUPERSEDED', 'Немає оферу'],
  ] as const)('shows %s', (state, text) => {
    at('OFFER', { state });
    expect(chip()).toBe(text);
    expect(screen.getByRole('link').getAttribute('aria-label')).toContain(text);
  });

  it('shows no chip off the offer stage', () => {
    at('PROBATION', { state: 'ACCEPTED' });
    expect(chip()).toBeUndefined();
  });
});

describe('polygraph chip [POLY-05, D242, D258]', () => {
  const t = messages.applications.polygraph;
  const scheduledAt = '2026-12-07T10:00:00.000Z';
  const at = (polygraph: BoardCard['polygraph']) =>
    show({
      column: column({
        stage: 'POLYGRAPH',
        items: [card({ stage: 'POLYGRAPH', polygraph })],
      }),
    });
  const chip = () =>
    document.querySelector('[data-board-interview]')?.textContent;

  it.each([
    ['UNASSIGNED', null, t.states.UNASSIGNED],
    ['ASSIGNED', null, t.states.ASSIGNED],
    ['SCHEDULED', scheduledAt, '07.12, 12:00'],
    ['AWAITING_RESULT', scheduledAt, t.states.AWAITING_RESULT],
    ['NEEDS_NEW_TIME', scheduledAt, t.states.NEEDS_NEW_TIME],
    ['AWAITING_REVIEW', scheduledAt, t.boardAwaitingReview],
    ['RETURNED', scheduledAt, t.states.RETURNED],
    ['CANCELLED', null, t.states.CANCELLED],
  ] as const)('shows %s', (state, time, text) => {
    at({ state, scheduledAt: time });
    expect(chip()).toBe(text);
    expect(screen.getByRole('link').getAttribute('aria-label')).toContain(text);
  });

  it('shows no chip after the decision or without an attempt', () => {
    at({ state: 'DECIDED', scheduledAt });
    expect(chip()).toBeUndefined();
    cleanup();
    at(null);
    expect(chip()).toBeUndefined();
  });

  it.each([
    [true, t.states.RETURNED],
    [false, t.states.AWAITING_RESULT],
  ])(
    'words a returned result by the right to see the return: %s',
    (canReadReturn, text) => {
      at({
        state: polygraphState(
          { status: 'RESULT_RETURNED', scheduledAt: new Date(scheduledAt) },
          { now: () => new Date('2026-12-08T09:00:00.000Z') },
          canReadReturn,
        ),
        scheduledAt,
      });
      expect(chip()).toBe(text);
    },
  );
});

describe('probation on the board [PROB-07, D289]', () => {
  const running = {
    day: 43,
    length: 90,
    daysLeft: 47,
    phase: 'RUNNING' as const,
  };
  const onProbation = (overrides: Partial<BoardCard> = {}) =>
    card({ stage: 'PROBATION', probation: running, ...overrides });
  const showCard = (item: BoardCard) =>
    show({ column: column({ stage: item.stage, items: [item] }) });
  const chip = () => document.querySelector('[data-board-probation]');
  const label = () => screen.getByRole('link').getAttribute('aria-label');

  it.each([
    [running, 'Випробування · 47 дн.', 'Залишилось 47 дн.'],
    [
      { day: 90, length: 90, daysLeft: 0, phase: 'LAST_DAY' as const },
      'Випробування · останній день',
      'Останній день',
    ],
    [
      { day: 95, length: 90, daysLeft: 0, phase: 'OVERDUE' as const },
      'Випробування · термін минув',
      'Термін минув, чекає підтвердження',
    ],
  ])('shows and reads the %o chip', (probation, visible, spoken) => {
    showCard(onProbation({ probation }));
    expect(chip()?.querySelector('[aria-hidden="true"]')?.textContent).toBe(
      visible,
    );
    expect(chip()?.querySelector('.sr-only')?.textContent).toBe(spoken);
    expect(label()).toContain(spoken);
    expect(chip()?.className).toContain(
      probation.phase === 'OVERDUE'
        ? 'text-destructive-text'
        : 'text-stage-probation-fg',
    );
  });

  it('draws no chip without a probation row or on another stage', () => {
    showCard(card({ stage: 'PROBATION' }));
    expect(chip()).toBeNull();
    cleanup();
    showCard(card({ stage: 'OFFER' }));
    expect(chip()).toBeNull();
    expect(document.body.textContent).not.toContain('Випробування ·');
  });

  it('offers no menu, button or keyboard move on a probation card', () => {
    showCard(
      onProbation({
        candidate: {
          id: ID,
          fullName: 'ДовгеНеподільнеІмʼя'.repeat(10),
          initials: 'Д',
        },
      }),
    );
    fireEvent.keyDown(screen.getByRole('link'), { key: 'm' });
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
