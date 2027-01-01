import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { BonusPositionsView } from '@/components/bonus/bonus-positions-view';
import { bonusClientMessages } from '@/lib/i18n/bonus-messages';
import { bonusPositionsQuery } from '@/lib/queries/bonus';
import messages from '@/messages/uk.json';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/components/bonus/bonus-position-dialog', () => {
  throw new Error('chunk');
});
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/lib/toast', () => ({ toast }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('keeps the page and says so when the dialog chunk fails to load', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: true,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  const verticalId = '11111111-1111-4111-8111-111111111111';
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  client.setQueryData(bonusPositionsQuery().queryKey, {
    items: [
      {
        id: '00000000-0000-4000-8000-000000000001',
        verticalId,
        name: 'Дизайнер',
        isActive: true,
        amountMinor: null,
        scheme: null,
      },
    ],
  });
  render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      messages: bonusClientMessages(messages),
      children: createElement(QueryClientProvider, {
        client,
        children: createElement(BonusPositionsView, {
          managedVerticals: [{ id: verticalId, name: 'Гемблінг' }],
          defaultVertical: 'all',
          initialLayout: 'table',
          canEdit: true,
          requestMode: null,
        }),
      }),
    }),
  );
  await userEvent.click(
    screen.getByRole('button', {
      name: `${messages.settings.polygraphPlaces.edit}: Дизайнер`,
    }),
  );
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(messages.states.errorTitle),
  );
  expect(screen.getByRole('rowheader', { name: 'Дизайнер' })).toBeTruthy();
});
