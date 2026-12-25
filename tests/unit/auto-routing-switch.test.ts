// @vitest-environment jsdom
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AutoRoutingSwitch } from '@/components/settings/auto-routing-switch';
import { ApiError, apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import type {
  SettingsVertical,
  SettingsVerticalList,
} from '@/lib/schemas/vertical';
import { toast } from '@/lib/toast';
import messages from '@/messages/uk.json';

vi.mock('@/lib/api-client', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  apiRequest: vi.fn(),
}));
vi.mock('@/lib/toast', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const t = messages.settings.verticals.autoRouting;
const existing: SettingsVertical = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Гемблінг',
  usersCount: 3,
  createdAt: '2026-10-01T09:00:00.000Z',
  version: 4,
  autoRoutingEnabled: true,
};

function setup(editable = true) {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  client.setQueryData<SettingsVerticalList>(queryKeys.settingsVerticals(), {
    items: [existing],
  });
  function Row() {
    const { data } = useQuery<SettingsVerticalList>({
      queryKey: queryKeys.settingsVerticals(),
      queryFn: () => Promise.resolve({ items: [existing] }),
    });
    return createElement(AutoRoutingSwitch, {
      vertical: data!.items[0]!,
      editable,
    });
  }
  render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages,
      children: createElement(QueryClientProvider, {
        client,
        children: createElement(Row),
      }),
    }),
  );
  return client;
}

const control = () =>
  screen.getByRole('switch', { name: `${t.label}: ${existing.name}` });

describe('automatic routing switch of a vertical [ROUTE-01]', () => {
  it('flips at once, sends the version and keeps the saved row', async () => {
    let finish!: (row: SettingsVertical) => void;
    vi.mocked(apiRequest).mockReturnValue(
      new Promise((resolve) => (finish = resolve)),
    );
    setup();
    await userEvent.click(control());
    expect(control().getAttribute('aria-checked')).toBe('false');
    expect(apiRequest).toHaveBeenCalledWith(
      `/settings/verticals/${existing.id}/auto-routing`,
      expect.objectContaining({
        method: 'PUT',
        body: { enabled: false, expectedVersion: 4 },
      }),
    );
    await userEvent.click(control());
    expect(apiRequest).toHaveBeenCalledTimes(1);
    finish({ ...existing, autoRoutingEnabled: false, version: 5 });
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(control().getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText(t.off)).toBeTruthy();
  });

  it('rolls back when the save fails', async () => {
    vi.mocked(apiRequest).mockRejectedValue(new Error('offline'));
    setup();
    await userEvent.click(control());
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        messages.settings.common.saveFailed,
      ),
    );
    expect(control().getAttribute('aria-checked')).toBe('true');
  });

  it('rolls back and reloads on a version conflict', async () => {
    vi.mocked(apiRequest).mockRejectedValue(new ApiError(409, 'STALE_STATE'));
    const client = setup();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await userEvent.click(control());
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        messages.settings.common.conflict,
      ),
    );
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: queryKeys.settingsVerticals(),
    });
  });

  it('shows the state as text without a control when the user cannot change it', () => {
    setup(false);
    expect(screen.getByText(t.on)).toBeTruthy();
    expect(screen.queryByRole('switch')).toBeNull();
  });
});
