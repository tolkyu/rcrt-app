import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CandidateCancellationNotice from '@/components/candidates/candidate-cancellation-notice';
import { candidatesClientMessages } from '@/lib/i18n/candidates-messages';
import messages from '../../../../messages/uk.json' with { type: 'json' };

const copy = {
  ...messages.applications.pipeline.message,
  title: messages.applications.pipeline.cancellation.title,
};
const APPLICATION = '00000000-0000-4000-8000-000000000011';
const TEXT =
  'Добрий день! Співбесіду 20.11.2026 о 15:00 (за Києвом) скасовано.';
const fetchMock = vi.fn<typeof fetch>();

const show = (telegram?: string) =>
  render(
    createElement(QueryClientProvider, {
      client: new QueryClient({
        defaultOptions: { queries: { retryDelay: 0 } },
      }),
      children: createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages: candidatesClientMessages(messages),
        children: createElement(CandidateCancellationNotice, {
          applicationId: APPLICATION,
          telegram,
        }),
      }),
    }),
  );
const answer = (text: string | null) =>
  fetchMock.mockImplementation(async () => Response.json({ text }));
const refuse = (status: number, code: string) =>
  fetchMock.mockImplementation(async () => Response.json({ code }, { status }));

beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe('ready text after a cancellation [PIPE-05, D202]', () => {
  it('shows the text of the server and copies it', async () => {
    answer(TEXT);
    const user = userEvent.setup();
    show();
    expect(await screen.findByText(TEXT)).toBeTruthy();
    expect(screen.getByRole('heading', { name: copy.title })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: copy.copy }));
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe(copy.copied),
    );
    expect(await navigator.clipboard.readText()).toBe(TEXT);
    expect(String(fetchMock.mock.calls[0]![0])).toBe(
      `/api/v1/applications/${APPLICATION}/cancellation-text`,
    );
  });

  it('offers Telegram only when the card has the handle', async () => {
    answer(TEXT);
    show('@ihor_b');
    const link = await screen.findByRole('link', { name: copy.openTelegram });
    expect(link.getAttribute('href')).toBe('https://t.me/ihor_b');
    cleanup();
    show();
    await screen.findByText(TEXT);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('keeps the text when the clipboard refuses', async () => {
    answer(TEXT);
    const user = userEvent.setup();
    show();
    await screen.findByText(TEXT);
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(
      new Error('denied'),
    );
    await user.click(screen.getByRole('button', { name: copy.copy }));
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe(copy.copyFailed),
    );
    expect(screen.getByText(TEXT)).toBeTruthy();
  });

  it.each([
    ['there is no text', () => answer(null)],
    ['the reader is refused', () => refuse(403, 'FORBIDDEN')],
  ])('renders nothing when %s', async (_case, prepare) => {
    prepare();
    const { container } = show();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await waitFor(() => expect(container.textContent).toBe(''));
  });

  it('offers a retry after a server failure', async () => {
    refuse(500, 'INTERNAL');
    show();
    const retry = await screen.findByRole('button', {
      name: messages.common.retry,
    });
    answer(TEXT);
    await userEvent.click(retry);
    expect(await screen.findByText(TEXT)).toBeTruthy();
  });
});
