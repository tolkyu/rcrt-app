import { QueryClient, type DehydratedState } from '@tanstack/react-query';
import { isValidElement, type ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CandidatesPage from '@/app/(app)/candidates/page';
import { candidatesQuery } from '@/lib/queries/candidates';

const SECRET = 'decoy-private-passport-4510';
const ID = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const VACANCY = '22222222-2222-4222-8222-222222222222';

const mocks = vi.hoisted(() => ({
  client: undefined as unknown as QueryClient,
  list: vi.fn(),
  options: vi.fn(),
  pool: vi.fn(() => true),
  contacts: vi.fn(() => true),
  error: vi.fn(),
}));

vi.mock('@/server/query/query-client', () => ({
  getQueryClient: () => mocks.client,
}));
vi.mock('next-intl/server', () => ({
  getTranslations: () => Promise.resolve((key: string) => key),
}));
vi.mock('@/app/(app)/_lib/session', () => ({
  requireSession: () => Promise.resolve({ auth: {} }),
}));
vi.mock('@/components/candidates/candidates-view', () => ({
  CandidatesView: () => null,
}));
vi.mock('@/server/authz/can', () => ({
  hasAnyGrant: () => mocks.contacts(),
}));
vi.mock('@/server/authz/candidate-scope', () => ({
  canSeeCandidatePool: () => mocks.pool(),
}));
vi.mock('@/server/observability/logger', () => ({
  logger: { error: mocks.error },
  describeError: () => ({}),
}));
vi.mock('@/server/services/candidate', () => ({
  listCandidatePage: (...args: unknown[]) => mocks.list(...args),
  getCandidateFilterOptions: () => mocks.options(),
}));

const page = { items: [{ id: ID }], nextCursor: 'sealed' };

async function boundaryOf(search: Record<string, string> = {}) {
  const suspense = (await CandidatesPage({
    searchParams: Promise.resolve(search),
  })) as ReactElement<{ children: ReactElement<Record<string, unknown>> }>;
  const content = suspense.props.children;
  const boundary = await (content.type as (props: unknown) => Promise<unknown>)(
    content.props,
  );
  if (
    !isValidElement<{ state: DehydratedState; children: ReactElement }>(
      boundary,
    )
  )
    throw new Error('the page did not return a hydration boundary');
  return boundary;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.pool.mockReturnValue(true);
  mocks.contacts.mockReturnValue(true);
  mocks.list.mockResolvedValue(page);
  mocks.options.mockResolvedValue({ verticals: [], owners: [], vacancies: [] });
  mocks.client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  mocks.client.setQueryData(['settings', 'users', {}], {
    items: [{ email: SECRET }],
  });
  mocks.client.setQueryData(['me'], { passport: SECRET });
  mocks.client.setQueryData(['vacancies', {}], { SECRET });
  mocks.client.setQueryData(['candidate-lookalike'], { SECRET });
});

describe('the candidates page hydration state', () => {
  it('carries only the candidate list and the filter options, never another cache entry', async () => {
    const { props } = await boundaryOf();
    const keys = props.state.queries.map((query) =>
      JSON.stringify(query.queryKey),
    );
    expect(keys.sort()).toEqual(
      [
        JSON.stringify(['candidates', 'filterOptions']),
        JSON.stringify(['candidates', 'list', {}]),
      ].sort(),
    );
    expect(JSON.stringify(props.state)).not.toContain(SECRET);
  });

  it('seeds the first page as page one of the infinite list, so the client does not refetch it', async () => {
    const { props } = await boundaryOf();
    const list = props.state.queries.find(
      (query) => query.queryKey[1] === 'list',
    );
    expect(list?.state.data).toEqual({ pages: [page], pageParams: [null] });
    expect(candidatesQuery({}).queryKey).toEqual(list?.queryKey);
  });

  it('prefetches with the filters of the URL in the API shape and stores them under that key', async () => {
    const { props } = await boundaryOf({ stage: 'OFFER', vacancy: VACANCY });
    expect(mocks.list).toHaveBeenCalledWith(expect.anything(), {
      stage: ['OFFER'],
      vacancyId: VACANCY,
    });
    const roots = props.state.queries.map((query) => query.queryKey);
    expect(roots).toContainEqual([
      'candidates',
      'list',
      { stage: ['OFFER'], vacancyId: VACANCY },
    ]);
  });

  it('never reads a search text from the URL: a q parameter is ignored and not hydrated', async () => {
    const { props } = await boundaryOf({ q: 'Мельник' });
    expect(mocks.list).toHaveBeenCalledWith(expect.anything(), {});
    expect(JSON.stringify(props.state)).not.toContain('Мельник');
    expect(
      props.state.queries.some((query) => query.queryKey[1] === 'search'),
    ).toBe(false);
  });

  it('drops pool=1 for a caller without pool status before the query', async () => {
    mocks.pool.mockReturnValue(false);
    const { props } = await boundaryOf({ pool: '1' });
    expect(mocks.list).toHaveBeenCalledWith(expect.anything(), {});
    expect(props.children.props).toMatchObject({ canFilterPool: false });
  });

  it('passes the pool and contacts capabilities of the caller to the view', async () => {
    mocks.contacts.mockReturnValue(false);
    const { props } = await boundaryOf({ pool: '1' });
    expect(mocks.list).toHaveBeenCalledWith(expect.anything(), {
      poolOnly: true,
    });
    expect(props.children.props).toEqual({
      canSearchContacts: false,
      canFilterPool: true,
    });
  });

  it('leaves a failed read out of the state and logs it without ids', async () => {
    mocks.list.mockRejectedValue(new Error(`boom ${ID}`));
    const { props } = await boundaryOf();
    expect(
      props.state.queries.some((query) => query.queryKey[1] === 'list'),
    ).toBe(false);
    expect(mocks.error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(mocks.error.mock.calls)).not.toContain(ID);
  });
});
