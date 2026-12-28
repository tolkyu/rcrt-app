import { QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardView } from '@/components/applications/board/board-view';
import { columnHeadingId } from '@/components/applications/board/board-stage-meta';
import { queryKeys } from '@/lib/query-keys';
import messages from '@/messages/uk.json';
import {
  APPLICATION,
  AT,
  ID,
  moveLabel,
  noNotice,
  TEXT,
  TITLE,
  WAIT,
} from '../candidates/card/polygraph-cancellation-harness';
import { boardOf, column, filters, ID as VERTICAL } from './fixtures';
import {
  boardCard,
  client,
  mount,
  resetServer,
} from './polygraph-cancellation-harness';

const navigation = vi.hoisted(() => ({
  router: { push: vi.fn(), refresh: vi.fn() },
  params: new URLSearchParams(),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => navigation.router,
  usePathname: () => '/candidates/board',
  useSearchParams: () => navigation.params,
}));
vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

type Grants = Parameters<typeof BoardView>[0]['grants'];
const grant = (permission: string) =>
  ({
    permission,
    scope: 'GLOBAL',
    stage: null,
    verticalIds: null,
  }) as Grants[number];
const grants: Grants = [grant('application.read')];
const key = queryKeys.applicationBoard(filters);
const board = boardOf(
  column('POLYGRAPH', [
    {
      ...boardCard(APPLICATION, ID, AT),
      actions: [
        { action: 'WITHDRAW', to: 'WITHDRAWN', onBehalf: false },
        { action: 'MOVE_BACK', to: 'TL_INTERVIEW', onBehalf: false },
      ],
    },
  ]),
);

function show() {
  mount({ losesAccess: true }).unmount();
  client.setQueryData(key, board, { updatedAt: Date.now() });
  const fetched = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation((input, init) => {
    const path = new URL(String(input), 'https://example.org').pathname;
    return path.endsWith('/applications/board')
      ? Promise.resolve(Response.json(board))
      : fetched(input, init);
  });
  const tree = (granted: Grants) =>
    createElement(
      QueryClientProvider,
      { client },
      createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages,
        children: createElement(BoardView, {
          actorId: ID,
          grants: granted,
          verticals: [{ id: VERTICAL, name: 'Гемблінг' }],
          defaultVerticalId: VERTICAL,
          viewSwitch: null,
        }),
      }),
    );
  const view = render(tree(grants));
  return { rerender: (granted = grants) => view.rerender(tree(granted)) };
}

async function moveBack() {
  const card = document.querySelector<HTMLElement>(
    `[data-board-card="${APPLICATION}"]`,
  )!;
  fireEvent.keyDown(
    within(card.querySelector<HTMLElement>('[data-card-more]')!).getByRole(
      'button',
    ),
    { key: 'Enter' },
  );
  fireEvent.click(
    await screen.findByRole(
      'menuitem',
      { name: messages.candidates.stages.TL_INTERVIEW },
      WAIT,
    ),
  );
  const box = await screen.findByRole('alertdialog', {}, WAIT);
  fireEvent.change(within(box).getByRole('textbox'), {
    target: { value: 'Причина' },
  });
  fireEvent.click(within(box).getByRole('button', { name: moveLabel }));
  return screen.findByRole('dialog', { name: TITLE }, WAIT);
}

beforeEach(() => {
  resetServer();
  navigation.params = new URLSearchParams();
  window.matchMedia = vi.fn().mockReturnValue({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
});
afterEach(() => {
  cleanup();
  client.clear();
  window.history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('board view cancellation text [POLY-02, D244]', () => {
  it('removes the text when the grants of the board change', async () => {
    const view = show();
    await moveBack();
    expect(screen.getByText(TEXT)).toBeTruthy();
    view.rerender([...grants, grant('candidate.create')]);
    await waitFor(() => expect(screen.queryByText(TEXT)).toBeNull());
    view.rerender();
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    noNotice();
  }, 30_000);

  it('removes the text when the board access is lost', async () => {
    show();
    await moveBack();
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    const replace = vi.spyOn(window.history, 'replaceState');
    vi.mocked(fetch).mockImplementation(() =>
      Promise.resolve(Response.json({ code: 'FORBIDDEN' }, { status: 403 })),
    );
    await act(() =>
      client.refetchQueries({ queryKey: key }).catch(() => undefined),
    );
    await waitFor(() => expect(screen.queryByText(TEXT)).toBeNull());
    expect(screen.queryByRole('dialog')).toBeNull();
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(replace).not.toHaveBeenCalled();
  }, 30_000);

  it('keeps the current filters when the focus returns', async () => {
    const view = show();
    const notice = await moveBack();
    navigation.params = new URLSearchParams({ mine: 'true' });
    client.setQueryData(
      queryKeys.applicationBoard({ ...filters, mine: true }),
      board,
      { updatedAt: Date.now() },
    );
    view.rerender();
    const replace = vi.spyOn(window.history, 'replaceState');
    fireEvent.click(
      within(notice).getAllByRole('button', {
        name: messages.common.close,
      })[0]!,
    );
    await waitFor(() => expect(replace).toHaveBeenCalled());
    for (const [, , url] of replace.mock.calls)
      expect(String(url)).toContain('mine=true');
    await waitFor(() =>
      expect(document.activeElement?.id).toBe(columnHeadingId('POLYGRAPH')),
    );
  }, 30_000);
});
