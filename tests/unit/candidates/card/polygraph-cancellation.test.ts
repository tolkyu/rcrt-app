import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { candidatePolygraphPlanningQuery } from '@/lib/queries/candidate-polygraph';
import { queryKeys } from '@/lib/query-keys';
import messages from '@/messages/uk.json';
import {
  APPLICATION,
  applicationResponse,
  AT,
  client,
  close,
  dialog,
  ID,
  CARD_KINDS,
  mount,
  noNotice,
  open,
  refresh,
  resetServer,
  server,
  settled,
  share,
  TEXT,
  TITLE,
  WAIT,
} from './polygraph-cancellation-harness';
import { toast } from '@/lib/toast';

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/candidates',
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

const closeCard = async () => {
  server.cardGone = true;
  await act(() =>
    client.invalidateQueries({ queryKey: queryKeys.candidate(ID) }),
  );
  await screen.findByText(messages.errors.notFoundTitle, {}, WAIT);
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
};
const offline = () => Promise.reject(new TypeError('offline'));
const held = () => {
  const answer: {
    resolve?: (response: Response) => void;
    reject?: (error: Error) => void;
  } = {};
  const write = () =>
    new Promise<Response>((resolve, reject) => {
      Object.assign(answer, { resolve, reject });
    });
  return { answer, write };
};

describe('polygraph cancellation text [POLY-02, D244]', () => {
  it.each(CARD_KINDS)(
    'offers the text to the actor after %s',
    async (kind) => {
      mount();
      fireEvent.click(await open(kind));
      await screen.findByText(TEXT, {}, WAIT);
      expect(screen.getByRole('heading', { name: TITLE })).toBeTruthy();
      expect(screen.getByRole('button', { name: share.copy })).toBeTruthy();
      expect(
        screen
          .getByRole('link', { name: share.openTelegram })
          .getAttribute('href'),
      ).toBe('https://t.me/test_handle');
      expect(router.push).not.toHaveBeenCalled();
    },
    30_000,
  );

  it.each(CARD_KINDS)(
    'shows nothing after %s without the permission or a session',
    async (kind) => {
      mount({ session: null });
      fireEvent.click(await open(kind));
      await settled();
      noNotice();
    },
    30_000,
  );

  it.each(CARD_KINDS)(
    'shows nothing after %s of a past session',
    async (kind) => {
      mount({ session: '2026-01-14T09:00:00.000Z' });
      fireEvent.click(await open(kind));
      await settled();
      noNotice();
    },
    30_000,
  );

  it.each(CARD_KINDS)(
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

  it.each(CARD_KINDS)(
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
      expect(
        await (kind === 'forceMove'
          ? screen.findByRole('dialog', {}, WAIT)
          : dialog()),
      ).toBeTruthy();
    },
    30_000,
  );

  it('keeps the text after the move back removed the access, then leaves', async () => {
    mount({ losesAccess: true });
    fireEvent.click(await open('moveBack'));
    await screen.findByText(TEXT, {}, WAIT);
    await screen.findByText(messages.errors.notFoundTitle, {}, WAIT);
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(screen.getByText(TEXT)).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    fireEvent.click(
      within(screen.getByRole('dialog')).getAllByRole('button', {
        name: messages.common.close,
      })[0]!,
    );
    expect(router.push).toHaveBeenCalledWith('/candidates');
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(screen.getByRole('dialog', { name: TITLE })).toBeTruthy();
    expect(screen.getByText(TEXT)).toBeTruthy();
  }, 30_000);

  it('keeps the text when the card closes before the write answers', async () => {
    let answer: ((response: Response) => void) | undefined;
    mount({
      losesAccess: true,
      write: () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    });
    fireEvent.click(await open('moveBack'));
    await waitFor(() => expect(answer).toBeDefined(), WAIT);
    server.written = true;
    server.cardGone = true;
    await act(() =>
      client.invalidateQueries({ queryKey: queryKeys.candidate(ID) }),
    );
    await screen.findByText(messages.errors.notFoundTitle, {}, WAIT);
    expect(refresh).not.toHaveBeenCalled();
    act(() => answer?.(applicationResponse('TL_INTERVIEW')));
    expect(await screen.findByText(TEXT, {}, WAIT)).toBeTruthy();
  }, 30_000);

  it.each(['reject', 'withdraw'] as const)(
    'keeps the closed application selected after %s when another is open',
    async (kind) => {
      mount({ second: true });
      fireEvent.click(await open(kind));
      expect(await screen.findByText(TEXT, {}, WAIT)).toBeTruthy();
      await settled();
      expect(screen.getByText(TEXT)).toBeTruthy();
    },
    30_000,
  );

  it('keeps the card usable after a failed write with two applications', async () => {
    mount({ second: true, write: offline });
    fireEvent.click(await open('withdraw'));
    await settled();
    noNotice();
    fireEvent.click(
      within(await dialog()).getByRole('button', {
        name: messages.common.cancel,
      }),
    );
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(
      screen.getAllByRole('button', { name: close.withdraw }).length,
    ).toBeGreaterThan(0);
  }, 30_000);

  it('refreshes the route on access loss after a failed move back', async () => {
    mount({ losesAccess: true, write: offline });
    fireEvent.click(await open('moveBack'));
    await settled();
    expect(refresh).not.toHaveBeenCalled();
    await closeCard();
    expect(refresh).toHaveBeenCalledTimes(1);
    noNotice();
  }, 30_000);

  it('replays the held refresh when the response of a move back is lost', async () => {
    const { answer, write } = held();
    mount({ losesAccess: true, write });
    fireEvent.click(await open('moveBack'));
    await waitFor(() => expect(answer.reject).toBeDefined(), WAIT);
    server.written = true;
    await closeCard();
    expect(refresh).not.toHaveBeenCalled();
    await act(async () => {
      answer.reject?.(new TypeError('offline'));
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(refresh).toHaveBeenCalledTimes(1);
    noNotice();
  }, 30_000);

  it('keeps the text for the retry of a lost response', async () => {
    let attempts = 0;
    mount({
      write: () => {
        attempts += 1;
        if (attempts > 1)
          return Promise.resolve(applicationResponse('REJECTED'));
        server.written = true;
        return offline();
      },
    });
    const confirm = await open('withdraw');
    fireEvent.click(confirm);
    await settled();
    const planning = candidatePolygraphPlanningQuery(ID, APPLICATION).queryKey;
    await act(() => client.refetchQueries({ queryKey: planning }));
    expect(client.getQueryData(planning)?.cancellation).toBeUndefined();
    fireEvent.click(confirm);
    expect(await screen.findByText(TEXT, {}, WAIT)).toBeTruthy();
  }, 30_000);

  it.each(CARD_KINDS)(
    'shows no time after %s when the planning read names another session',
    async (kind) => {
      mount({ permitted: '2099-01-15T09:00:00.000Z' });
      expect(AT).not.toBe('2099-01-15T09:00:00.000Z');
      fireEvent.click(await open(kind));
      await settled();
      noNotice();
      expect(screen.queryByText(/скасовано\./)).toBeNull();
    },
    30_000,
  );
});
