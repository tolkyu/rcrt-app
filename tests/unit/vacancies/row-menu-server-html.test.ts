import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, type ReactNode } from 'react';
import { renderToReadableStream } from 'react-dom/server.edge';
import { describe, expect, it, vi } from 'vitest';
import { DraftRowMenu } from '@/components/vacancies/draft-row-menu';
import { StatusRowMenu } from '@/components/vacancies/status-row-menu';
import type { VacancySummary } from '@/lib/schemas/vacancy';
import messages from '@/messages/uk.json';

vi.mock('next/navigation', () => ({
  useRouter: () => ({}),
  usePathname: () => '/vacancies',
  useSearchParams: () => new URLSearchParams(),
}));

const vacancy = {
  id: '11111111-1111-4111-8111-111111111111',
  number: 'V-0001',
  title: 'Медіабаєр',
  status: 'DRAFT',
  vertical: { id: '22222222-2222-4222-8222-222222222222', name: 'Гемблінг' },
  position: null,
  teamLead: null,
  recruiters: [],
  priority: 'NORMAL',
  source: 'APP',
  openedAt: null,
  createdAt: '2026-11-02T08:00:00.000Z',
  updatedAt: '2026-11-02T08:00:00.000Z',
} satisfies VacancySummary;

const html = async (child: ReactNode) => {
  const stream = await renderToReadableStream(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(NextIntlClientProvider, {
        locale: 'uk',
        messages,
        children: child,
      }),
    ),
  );
  await stream.allReady;
  return new Response(stream).text();
};

// A press on a server-rendered button whose lazy chunk has not hydrated yet is dropped without a trace.
describe('row menus have no `⋯` before their code can answer [hydration]', () => {
  it('draft row: the spacer only', async () => {
    const out = await html(
      createElement(DraftRowMenu, { vacancy, canAuthorDrafts: true }),
    );
    expect(out).not.toContain('<button');
    expect(out).toContain('<span');
  });

  it('status row: the spacer only', async () => {
    const out = await html(
      createElement(StatusRowMenu, {
        vacancy: { ...vacancy, status: 'OPEN' as const },
        actions: ['HOLD'],
      }),
    );
    expect(out).not.toContain('<button');
    expect(out).toContain('<span');
  });
});
