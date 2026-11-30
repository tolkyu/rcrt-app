import { QueryClient, type DehydratedState } from '@tanstack/react-query';
import { isValidElement, type ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import VacanciesPage from '@/app/(app)/vacancies/page';

const SECRET = 'decoy-private-passport-4510';
const ID = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';

const mocks = vi.hoisted(() => ({
  client: undefined as unknown as QueryClient,
}));

vi.mock('@/server/query/query-client', () => ({
  getQueryClient: () => mocks.client,
}));
vi.mock('next/headers', () => ({
  cookies: () => Promise.resolve({ get: () => undefined }),
}));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));
vi.mock('next-intl/server', () => ({
  getTranslations: () => Promise.resolve((key: string) => key),
}));
vi.mock('@/app/(app)/_lib/session', () => ({
  requireSession: () => Promise.resolve({ auth: {} }),
}));
vi.mock('@/app/(app)/_lib/verticals', () => ({
  getVisibleVerticals: () => Promise.resolve({ items: [] }),
}));
vi.mock('@/components/vacancies/vacancies-view', () => ({
  VacanciesView: () => null,
}));
vi.mock('@/server/authz/can', () => ({ hasAnyGrant: () => true }));
vi.mock('@/server/authz/vacancy-assignment', () => ({
  selfAssignVerticals: () => [],
}));
vi.mock('@/server/authz/vacancy-author', () => ({
  authorsAnywhere: () => true,
}));
vi.mock('@/server/authz/vacancy-request', () => ({
  requestsAnywhere: () => true,
}));
vi.mock('@/server/authz/vacancy-scope', () => ({
  seesOnlyOwnLedVacancies: () => false,
}));
vi.mock('@/server/authz/vacancy-status', () => ({
  statusGrantMirror: () => null,
}));
vi.mock('@/server/observability/logger', () => ({
  logger: { error: vi.fn() },
  describeError: () => ({}),
}));
vi.mock('@/server/services/vacancy', () => ({
  listVacancyPage: () =>
    Promise.resolve({ items: [{ id: ID }], nextCursor: null, total: 1 }),
  getVacancyDetail: () => Promise.resolve({ id: ID, title: 'Медіабаєр' }),
  countOwnDrafts: () => Promise.resolve({ count: 2 }),
}));

async function dehydratedState(): Promise<DehydratedState> {
  const suspense = (await VacanciesPage({
    searchParams: Promise.resolve({}),
  })) as ReactElement<{ children: ReactElement<Record<string, unknown>> }>;
  const content = suspense.props.children;
  const boundary = await (content.type as (props: unknown) => Promise<unknown>)(
    content.props,
  );
  if (!isValidElement<{ state: DehydratedState }>(boundary))
    throw new Error('the page did not return a hydration boundary');
  return boundary.props.state;
}

beforeEach(() => {
  mocks.client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  mocks.client.setQueryData(['settings', 'users', {}], {
    items: [{ email: SECRET }],
  });
  mocks.client.setQueryData(['me'], { passport: SECRET });
  mocks.client.setQueryData(['positions', { status: 'all' }], { SECRET });
  mocks.client.setQueryData(['vacancy-lookalike'], { SECRET });
});

describe('the vacancies page hydration state', () => {
  it('carries only vacancies and vacancy keys, never another cache entry', async () => {
    const state = await dehydratedState();
    const roots = state.queries.map((query) => query.queryKey[0]);
    expect(roots.sort()).toEqual(['vacancies', 'vacancies', 'vacancy']);
    expect(JSON.stringify(state)).not.toContain(SECRET);
  });

  it('keeps the prefetched list, draft count and first card', async () => {
    const state = await dehydratedState();
    const keys = state.queries.map((query) => JSON.stringify(query.queryKey));
    expect(keys).toContain(JSON.stringify(['vacancies', 'draft-count']));
    expect(keys).toContain(JSON.stringify(['vacancy', ID]));
  });

  it('leaves out a vacancy entry that is not a success', async () => {
    await mocks.client
      .fetchQuery({
        queryKey: ['vacancy', 'failed'],
        queryFn: () => Promise.reject(new Error('boom')),
      })
      .catch(() => undefined);
    const state = await dehydratedState();
    expect(state.queries.map((query) => query.queryKey[1])).not.toContain(
      'failed',
    );
  });
});
