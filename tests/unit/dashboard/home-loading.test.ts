import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HomeLoading } from '@/components/home/home-loading';
import { queryKeys } from '@/lib/query-keys';
import messages from '@/messages/uk.json';

const t = messages.dashboard;

function loading(permissions: readonly string[]) {
  const client = new QueryClient();
  client.setQueryData(queryKeys.me(), {
    grants: permissions.map((permission) => ({ permission })),
  });
  return render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      messages,
      children: createElement(QueryClientProvider, {
        client,
        children: createElement(HomeLoading),
      }),
    }),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('«Головна» route skeleton [D311]', () => {
  it('shows the KPI skeleton to a viewer who has the row, without asking for «me» again', () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    loading(['application.read', 'dashboard.kpi.read']);
    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.queryByText(t.tasks.loading)).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('shows the header without a subtitle and the tasks skeleton to a viewer without the row', () => {
    loading(['application.read']);
    expect(screen.getByRole('heading', { name: t.title })).toBeTruthy();
    expect(screen.queryByText(t.subtitle)).toBeNull();
    expect(screen.getByText(t.tasks.loading).getAttribute('role')).toBe(
      'status',
    );
  });

  it('renders nothing for a viewer without «Головна»', () => {
    expect(loading([]).container.innerHTML).toBe('');
  });
});
