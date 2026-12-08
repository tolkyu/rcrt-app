import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { createElement, isValidElement, type ReactElement } from 'react';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import CandidatesLayout from '@/app/(app)/candidates/layout';
import CandidatesPage from '@/app/(app)/candidates/page';
import { makeQueryClient } from '@/lib/query-client';
import { queryKeys } from '@/lib/query-keys';
import type { Me } from '@/lib/schemas/me';
import messages from '../../../messages/uk.json' with { type: 'json' };

const ID = '00000000-0000-4000-8000-000000000001';
const GRANTS: Me['grants'] = [
  'candidate.read',
  'candidate.contacts.read',
  'application.read',
  'vacancy.read',
].map((permission) => ({
  permission,
  scope: 'VERTICAL',
  stage: null,
  verticalIds: [ID],
}));
const PAGE = {
  items: [
    {
      id: ID,
      publicNo: '1',
      fullName: 'Гідратований кандидат',
      currentTitle: null,
      currentCompany: null,
      owner: { id: ID, fullName: 'Відповідальний', isActive: true },
      sourceChannel: null,
      tags: [],
      applications: [],
      lastActivityAt: '2026-12-04T00:00:00.000Z',
      status: 'POOL',
    },
  ],
  nextCursor: null,
};
const OPTIONS = {
  verticals: [{ id: ID, name: 'Гідратована вертикаль' }],
  owners: [],
  vacancies: [],
};

const mocks = vi.hoisted(() => ({
  server: undefined as unknown as QueryClient,
  refresh: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('not-found');
  },
  redirect: (href: string) => {
    throw new Error(`redirect:${href}`);
  },
  useRouter: () => ({ refresh: mocks.refresh }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock('next/headers', () => ({
  headers: async () => ({ get: () => null }),
}));
vi.mock('next-intl/server', async () => {
  const { default: all } = await import('../../../messages/uk.json');
  return {
    getMessages: async () => all,
    getTranslations: async () => (key: string) => key,
  };
});
vi.mock('@/server/query/query-client', () => ({
  getQueryClient: () => mocks.server,
}));
vi.mock('@/app/(app)/_lib/session', () => ({
  requireSession: async () => ({ auth: {} }),
}));
vi.mock('@/server/authz/can', () => ({ hasAnyGrant: () => true }));
vi.mock('@/server/authz/candidate-scope', () => ({
  canSeeCandidatePool: () => true,
}));
vi.mock('@/server/services/me', () => ({ effectiveGrants: () => GRANTS }));
vi.mock('@/server/services/candidate', () => ({
  listCandidatePage: async () => PAGE,
  getCandidateFilterOptions: async () => OPTIONS,
}));

const serverTree = async () => {
  const suspense = (await CandidatesPage({
    searchParams: Promise.resolve({ q: 'private-search', stage: 'OFFER' }),
  })) as ReactElement<{ children: ReactElement<Record<string, unknown>> }>;
  const content = suspense.props.children;
  const boundary = await (content.type as (props: unknown) => Promise<unknown>)(
    content.props,
  );
  if (!isValidElement(boundary)) throw new Error('no hydration boundary');
  return CandidatesLayout({ children: boundary });
};

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState(null, '', '/candidates?stage=OFFER');
  mocks.server = makeQueryClient(null);
  mocks.fetch.mockRejectedValue(new Error('unexpected client request'));
  vi.stubGlobal('fetch', mocks.fetch);
});
afterEach(() => {
  cleanup();
  mocks.server.clear();
  vi.unstubAllGlobals();
});

describe('the candidates route tree with hydrated data [CAND-04]', () => {
  it('paints the hydrated rows and options without a client request on mount', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { staleTime: 30_000 } },
    });
    const tree = await serverTree();
    render(createElement(QueryClientProvider, { client }, tree));
    await screen.findByText('Гідратований кандидат');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(
      screen.getByRole('heading', { name: messages.candidates.list.title }),
    ).toBeDefined();
    expect(
      client.getQueryState(queryKeys.candidateFilterOptions())?.status,
    ).toBe('success');
    expect(mocks.refresh).not.toHaveBeenCalled();
    client.clear();
  });

  it('keeps the raw q out of the hydrated client cache', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { staleTime: 30_000 } },
    });
    const tree = await serverTree();
    render(createElement(QueryClientProvider, { client }, tree));
    await screen.findByText('Гідратований кандидат');
    expect(
      JSON.stringify(
        client
          .getQueryCache()
          .getAll()
          .map((query) => query.queryKey),
      ),
    ).not.toContain('private-search');
    client.clear();
  });
});
