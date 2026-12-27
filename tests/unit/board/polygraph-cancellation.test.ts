import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findBoardCard } from '@/lib/application-board';
import { queryKeys } from '@/lib/query-keys';
import type { ApplicationBoard } from '@/lib/schemas/application-board';
import { toast } from '@/lib/toast';
import messages from '@/messages/uk.json';
import {
  APPLICATION,
  applicationResponse,
  AT,
  KINDS,
  noNotice,
  share,
  TEXT,
  TITLE,
  WAIT,
} from '../candidates/card/polygraph-cancellation-harness';
import { filters } from './fixtures';
import {
  client,
  mount,
  open,
  planningAnswer,
  resetServer,
  server,
  settled,
} from './polygraph-cancellation-harness';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/candidates/board',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

beforeEach(resetServer);
afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

const notice = () => screen.findByRole('dialog', { name: TITLE }, WAIT);
const closeNotice = async () =>
  fireEvent.click(
    within(await notice()).getAllByRole('button', {
      name: messages.common.close,
    })[0]!,
  );
const planningReads = () =>
  server.requests.filter((item) => item.endsWith('/polygraph'));
const held = () => {
  const answer: { resolve?: (response: Response) => void } = {};
  const request = () =>
    new Promise<Response>((resolve) => {
      answer.resolve = resolve;
    });
  return { answer, request };
};

describe('board polygraph cancellation text [POLY-02, D244]', () => {
  it.each(KINDS)(
    'offers the text after %s and returns the focus',
    async (kind) => {
      mount({ candidate: true });
      fireEvent.click(await open(kind));
      const box = await notice();
      expect(within(box).getByText(TEXT)).toBeTruthy();
      expect(
        within(box)
          .getByRole('link', { name: share.openTelegram })
          .getAttribute('href'),
      ).toBe('https://t.me/test_handle');
      expect(
        within(box).getByRole('button', { name: share.copy }),
      ).toBeTruthy();
      expect(planningReads()).toHaveLength(1);
      expect(server.requests.indexOf(planningReads()[0]!)).toBeLessThan(
        server.requests.findIndex((item) => item.startsWith('POST')),
      );
      await closeNotice();
      await waitFor(() => expect(screen.queryByText(TEXT)).toBeNull());
      await waitFor(() =>
        expect(document.activeElement).not.toBe(document.body),
      );
    },
    30_000,
  );

  it.each(['withdraw', 'moveBack'] as const)(
    'keeps the success toast off the text after %s',
    async (kind) => {
      mount();
      const confirm = await open(kind);
      await waitFor(() => expect(planningReads()).toHaveLength(1), WAIT);
      await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
      fireEvent.click(confirm);
      await notice();
      expect(toast.success).not.toHaveBeenCalled();
    },
    30_000,
  );

  it('offers the text of the stored time when the board card lags', async () => {
    mount({ session: '2099-01-10T09:00:00.000Z', stored: AT });
    fireEvent.click(await open('withdraw'));
    expect(within(await notice()).getByText(TEXT)).toBeTruthy();
  }, 30_000);

  it.each(KINDS)(
    'shows nothing after %s without the permission',
    async (kind) => {
      mount({ permitted: null });
      fireEvent.click(await open(kind));
      await settled();
      noNotice();
    },
    30_000,
  );

  it.each([
    ['no', null],
    ['a past', '2026-01-14T09:00:00.000Z'],
  ])(
    'reads nothing for a card with %s session',
    async (_, session) => {
      mount({ session });
      fireEvent.click(await open('withdraw'));
      await settled();
      expect(planningReads()).toEqual([]);
      noNotice();
      expect(toast.success).toHaveBeenCalledTimes(1);
    },
    30_000,
  );

  it.each(KINDS)(
    'shows nothing after %s when the read names another time',
    async (kind) => {
      mount({ permitted: '2099-01-15T09:00:00.000Z' });
      fireEvent.click(await open(kind));
      await settled();
      noNotice();
    },
    30_000,
  );

  it.each(KINDS)(
    'shows nothing after %s when the session starts while the dialog is open',
    async (kind) => {
      mount();
      const confirm = await open(kind);
      vi.spyOn(Date, 'now').mockReturnValue(Date.parse(AT));
      fireEvent.click(confirm);
      await settled();
      noNotice();
    },
    30_000,
  );

  it.each(KINDS)(
    'does not lose the %s write when the read fails',
    async (kind) => {
      mount({
        planning: () =>
          Promise.resolve(
            Response.json({ code: 'INTERNAL_ERROR' }, { status: 500 }),
          ),
      });
      fireEvent.click(await open(kind));
      await settled();
      noNotice();
      expect(screen.queryByRole('alertdialog')).toBeNull();
    },
    30_000,
  );

  it.each(KINDS)(
    'shows nothing when %s fails',
    async (kind) => {
      mount({
        write: () =>
          Promise.resolve(
            Response.json({ code: 'INTERNAL_ERROR' }, { status: 500 }),
          ),
      });
      fireEvent.click(await open(kind));
      await settled();
      noNotice();
      expect(screen.getByRole('alertdialog')).toBeTruthy();
    },
    30_000,
  );

  it('shows the text once after the retry of a lost response', async () => {
    let attempts = 0;
    mount({
      write: () => {
        attempts += 1;
        if (attempts > 1)
          return Promise.resolve(applicationResponse('REJECTED'));
        return Promise.reject(new TypeError('offline'));
      },
    });
    const confirm = await open('withdraw');
    fireEvent.click(confirm);
    await settled();
    noNotice();
    fireEvent.click(confirm);
    await notice();
    expect(planningReads()).toHaveLength(1);
  }, 30_000);

  it('does not block the write and shows the text of a slow read', async () => {
    const { answer, request } = held();
    mount({ planning: request });
    fireEvent.click(await open('reject'));
    await settled();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    noNotice();
    act(() => answer.resolve?.(planningAnswer(AT)));
    expect(within(await notice()).getByText(TEXT)).toBeTruthy();
  }, 30_000);

  it('does not open a late text while another dialog loads', async () => {
    const { answer, request } = held();
    mount({ planning: request });
    fireEvent.click(await open('reject'));
    await settled();
    vi.mocked(fetch).mockImplementation(() => new Promise(() => undefined));
    fireEvent.click(screen.getByText('second withdraw'));
    await act(async () => {
      answer.resolve?.(planningAnswer(AT));
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    noNotice();
  }, 30_000);

  it('keeps the text when the move back removes the access and the card', async () => {
    mount({ losesAccess: true });
    fireEvent.click(await open('moveBack'));
    await notice();
    const board = client.getQueryData<ApplicationBoard>(
      queryKeys.applicationBoard(filters),
    );
    expect(findBoardCard(board, APPLICATION)).toBeUndefined();
    act(() => {
      client.setQueryData(queryKeys.applicationBoard(filters), {
        columns: board!.columns.map((item) => ({ ...item, items: [] })),
      });
    });
    expect(screen.getByText(TEXT)).toBeTruthy();
  }, 30_000);

  it('drops the text when the session is back on the board after an undo', async () => {
    mount();
    const before = client.getQueryData<ApplicationBoard>(
      queryKeys.applicationBoard(filters),
    )!;
    fireEvent.click(await open('reject'));
    await notice();
    act(() => {
      client.setQueryData<ApplicationBoard>(
        queryKeys.applicationBoard(filters),
        {
          columns: before.columns.map((item) => ({
            ...item,
            items: item.items.map((entry) => ({ ...entry, version: 6 })),
          })),
        },
      );
    });
    await waitFor(() => expect(screen.queryByText(TEXT)).toBeNull());
  }, 30_000);

  it('forgets a text that an undo made stale', async () => {
    mount();
    const key = queryKeys.applicationBoard(filters);
    const before = client.getQueryData<ApplicationBoard>(key)!;
    fireEvent.click(await open('reject'));
    await notice();
    act(() => {
      client.setQueryData<ApplicationBoard>(key, {
        columns: before.columns.map((item) => ({
          ...item,
          items: item.items.map((entry) => ({ ...entry, version: 6 })),
        })),
      });
    });
    await waitFor(() => expect(screen.queryByText(TEXT)).toBeNull());
    act(() => {
      client.setQueryData<ApplicationBoard>(key, {
        columns: before.columns.map((item) => ({ ...item, items: [] })),
      });
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    noNotice();
  }, 30_000);

  it('holds a second text while the first is open', async () => {
    mount();
    fireEvent.click(await open('withdraw'));
    await notice();
    server.written = false;
    fireEvent.click(screen.getByText('second withdraw'));
    const second = await screen.findByRole('alertdialog', {}, WAIT);
    expect(screen.queryByText(TEXT)).toBeNull();
    fireEvent.click(
      within(second).getByRole('button', {
        name: messages.candidates.close.withdrawConfirm,
      }),
    );
    await closeNotice();
    expect(within(await notice()).getByText(TEXT)).toBeTruthy();
    await closeNotice();
    await waitFor(() => expect(screen.queryByText(TEXT)).toBeNull());
  }, 30_000);
});
