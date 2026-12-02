// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import {
  createElement,
  lazy,
  Suspense,
  type ComponentType,
  type ReactNode,
} from 'react';
import { renderToReadableStream } from 'react-dom/server.browser';
import { describe, expect, it, vi } from 'vitest';
import { AuditView } from '@/components/settings/audit-view';
import { auditApiFilters, parseAuditSearch } from '@/lib/audit-filters';
import messages from '@/messages/uk.json';

const URL_QUERY = 'period=custom&from=2026-11-01&to=2026-11-10';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(URL_QUERY),
}));
// The App Router resolves a dynamic import on the server before it streams the page; the Pages-style default does not.
vi.mock('next/dynamic', () => ({
  default: (
    load: () => Promise<ComponentType<Record<string, unknown>>>,
    options?: { loading?: () => ReactNode },
  ) => {
    const Lazy = lazy(async () => ({ default: await load() }));
    return (props: Record<string, unknown>) =>
      createElement(
        Suspense,
        { fallback: options?.loading?.() ?? null },
        createElement(Lazy, props),
      );
  },
}));

async function serverHtml() {
  const search = parseAuditSearch(new URLSearchParams(URL_QUERY));
  const stream = await renderToReadableStream(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      messages,
      children: createElement(QueryClientProvider, {
        client: new QueryClient(),
        children: createElement(AuditView, {
          initialSearch: search,
          initialFilters: auditApiFilters(search, new Date('2026-11-12')),
          initialActor: null,
        }),
      }),
    }),
  );
  await stream.allReady;
  return new Response(stream).text();
}

describe('audit custom-period form in the server HTML [self-check: lazy code]', () => {
  it('renders the date inputs and the apply button disabled, so a date typed before hydration cannot be reset', async () => {
    const html = new DOMParser().parseFromString(
      await serverHtml(),
      'text/html',
    );
    const inputs = [...html.querySelectorAll('input[type="date"]')];
    expect(inputs).toHaveLength(2);
    expect(inputs.map((input) => input.hasAttribute('disabled'))).toEqual([
      true,
      true,
    ]);
    const apply = [...html.querySelectorAll('button')].find(
      (button) => button.textContent === messages.settings.audit.filters.apply,
    );
    expect(apply?.hasAttribute('disabled')).toBe(true);
  });
});
