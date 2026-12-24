import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CandidateInterviewMessage from '@/components/candidates/candidate-interview-message';
import { candidatesClientMessages } from '@/lib/i18n/candidates-messages';
import messages from '../../../../messages/uk.json' with { type: 'json' };

const copy = messages.applications.pipeline.message;
const URL = 'https://meet.google.com/abc-defg-hij';

const show = (
  props: Partial<Parameters<typeof CandidateInterviewMessage>[0]> = {},
) =>
  render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages: candidatesClientMessages(messages),
      children: createElement(CandidateInterviewMessage, {
        canManageInterview: true,
        kind: 'TL_INTERVIEW',
        change: 'invite',
        startsAt: '2099-01-12T13:00:00.000Z',
        durationMinutes: 45,
        meetUrl: URL,
        telegram: '@olena_k',
        ...props,
      }),
    }),
  );

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ready message block [D211]', () => {
  it('copies the text and opens Telegram in a new tab', async () => {
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole('button', { name: copy.copy }));
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe(copy.copied),
    );
    expect(await navigator.clipboard.readText()).toContain(URL);
    const link = screen.getByRole('link', { name: copy.openTelegram });
    expect(link.getAttribute('href')).toBe('https://t.me/olena_k');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
  });

  it('keeps the text when the clipboard refuses', async () => {
    const user = userEvent.setup();
    show();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(
      new Error('denied'),
    );
    await user.click(screen.getByRole('button', { name: copy.copy }));
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe(copy.copyFailed),
    );
    expect(screen.getByText(/Запрошуємо на співбесіду/)).toBeTruthy();
  });

  it.each([
    ['no handle', null],
    ['an unusable handle', 'https://example.com/x'],
  ])('has no Telegram link with %s', (_name, telegram) => {
    show({ telegram });
    expect(screen.getByRole('button', { name: copy.copy })).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it.each([
    [
      'a reader who does not manage the interview',
      { canManageInterview: false },
    ],
    ['no link', { meetUrl: null }],
    ['a past time', { startsAt: '2020-01-01T10:00:00.000Z' }],
    ['a cancelled vacancy', { vacancyWarning: 'CANCELLED' as const }],
  ])('renders nothing for %s', (_name, props) => {
    expect(show(props).container.textContent).toBe('');
  });

  it('stays for a vacancy on hold', () => {
    show({ vacancyWarning: 'ON_HOLD' });
    expect(screen.getByRole('button', { name: copy.copy })).toBeTruthy();
  });
});
