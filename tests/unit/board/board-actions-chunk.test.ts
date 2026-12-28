import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, type ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { useBoardActions } from '@/components/applications/board/use-board-actions';
import { toast } from '@/lib/toast';
import messages from '@/messages/uk.json';
import { card, filters } from './fixtures';

vi.mock('@/lib/toast', () => ({ toast: { error: vi.fn() } }));
vi.mock('@/lib/load-or-reload', () => ({
  loadOrReload: () => Promise.reject(new Error('chunk')),
}));

const opening = {
  kind: 'withdraw',
  card: card(1, 'POLYGRAPH'),
  ghost: false,
} as const;

const wrapper = ({ children }: { children: ReactNode }) =>
  createElement(NextIntlClientProvider, {
    locale: 'uk',
    timeZone: 'Europe/Kyiv',
    messages,
    children: createElement(QueryClientProvider, {
      client: new QueryClient(),
      children,
    }),
  });

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it.each([
  [true, 1],
  [false, 0],
])(
  'a failed action chunk opens nothing; still wanted: %s, messages: %i [PERF-04]',
  async (wanted, shown) => {
    const { result } = renderHook(
      () => useBoardActions(filters, vi.fn(), vi.fn(), false),
      { wrapper },
    );
    const opened = await act(() => result.current.open(opening, () => wanted));
    expect(opened).toBe(false);
    expect(result.current.pending).toBeNull();
    expect(toast.error).toHaveBeenCalledTimes(shown);
    if (shown)
      expect(toast.error).toHaveBeenCalledWith(
        messages.applications.pipeline.error.loadFailed,
      );
  },
);
