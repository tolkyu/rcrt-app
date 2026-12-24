import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BoardColumnView } from '@/components/applications/board/board-column';
import { BoardStageTabs } from '@/components/applications/board/board-stage-tabs';
import type { BoardCard, BoardColumn } from '@/lib/schemas/application-board';
import messages from '@/messages/uk.json';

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
  onOpen = vi.fn(() => Promise.resolve(true)),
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
