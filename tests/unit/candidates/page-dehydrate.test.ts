import { QueryClient, type DehydratedState } from '@tanstack/react-query';
import { isValidElement, type ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CandidatesPage from '@/app/(app)/candidates/page';
import { candidatesQuery } from '@/lib/queries/candidates';
import { NotFoundError } from '@/server/http/errors';

const SECRET = 'decoy-private-passport-4510';
const ID = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const VACANCY = '22222222-2222-4222-8222-222222222222';
const GRANTS = [
  {
    permission: 'candidate.read',
    scope: 'VERTICAL',
    stage: null,
    verticalIds: [ID],
  },
];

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
vi.mock('@/server/services/me', () => ({ effectiveGrants: () => GRANTS }));
vi.mock('@/server/observability/logger', () => ({
  logger: { error: mocks.error },
  describeError: () => ({}),
}));
vi.mock('@/server/services/candidate', () => ({
  listCandidatePage: (...args: unknown[]) => mocks.list(...args),
  getCandidateFilterOptions: () => mocks.options(),
}));

const page = { items: [{ id: ID }], nextCursor: 'sealed' };
const emptyOptions = { verticals: [], owners: [], vacancies: [] };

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
const keysOf = (state: DehydratedState) =>
  state.queries.map((query) => JSON.stringify(query.queryKey));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.pool.mockReturnValue(true);
  mocks.contacts.mockReturnValue(true);
  mocks.list.mockResolvedValue(page);
  mocks.options.mockResolvedValue(emptyOptions);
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

describe('the candidates page hydration state [CAND-04]', () => {
  it('carries only the candidate list and the filter options', async () => {
    const { props } = await boundaryOf();
    expect(keysOf(props.state).sort()).toEqual(
      [
        JSON.stringify(['candidates', 'filterOptions']),
        JSON.stringify(['candidates', 'list', {}]),
      ].sort(),
    );
    expect(JSON.stringify(props.state)).not.toContain(SECRET);
  });

  it('seeds the first page as page one under the consumer key', async () => {
    const { props } = await boundaryOf();
    const list = props.state.queries.find(
      (query) => query.queryKey[1] === 'list',
    );
    expect(list?.state.data).toEqual({ pages: [page], pageParams: [null] });
    expect(list?.queryKey).toEqual(candidatesQuery({}).queryKey);
  });

  it('prefetches with the URL filters in the API shape under that key', async () => {
    const { props } = await boundaryOf({ stage: 'OFFER', vacancy: VACANCY });
    const filters = { stage: ['OFFER' as const], vacancyId: VACANCY };
    expect(mocks.list).toHaveBeenCalledWith(expect.anything(), filters);
    expect(props.state.queries.map((query) => query.queryKey)).toContainEqual(
      candidatesQuery(filters).queryKey,
    );
  });

  it('ignores q, cursor and unknown parameters: nothing of them is read or hydrated', async () => {
    const { props } = await boundaryOf({
      q: SECRET,
      cursor: 'sealed_cursor',
      other: SECRET,
    });
    expect(mocks.list).toHaveBeenCalledWith(expect.anything(), {});
    expect(JSON.stringify(props.state)).not.toContain(SECRET);
    expect(JSON.stringify(props.state)).not.toContain('sealed_cursor');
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

  it('passes the grants and capabilities of the caller to the view', async () => {
    mocks.contacts.mockReturnValue(false);
    const { props } = await boundaryOf({ pool: '1' });
    expect(mocks.list).toHaveBeenCalledWith(expect.anything(), {
      poolOnly: true,
    });
    expect(props.children.props).toEqual({
      grants: GRANTS,
      canSearchContacts: false,
      canFilterPool: true,
      viewSwitch: expect.anything(),
    });
  });

  it('starts the list and the options reads together', async () => {
    const started: string[] = [];
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    mocks.list.mockImplementation(async () => {
      started.push('list');
      await gate;
      return page;
    });
    mocks.options.mockImplementation(async () => {
      started.push('options');
      await gate;
      return emptyOptions;
    });
    const pending = boundaryOf();
    await vi.waitFor(() => expect(started.sort()).toEqual(['list', 'options']));
    release();
    await pending;
  });

  it.each([
    ['a failed list read', 'list'],
    ['a failed options read', 'options'],
  ] as const)(
    'leaves %s out of the state and logs it without ids',
    async (_label, which) => {
      mocks[which].mockRejectedValue(new Error(`boom ${ID}`));
      const { props } = await boundaryOf();
      const roots = keysOf(props.state);
      expect(roots).toHaveLength(1);
      expect(roots[0]).toContain(which === 'list' ? 'filterOptions' : '"list"');
      expect(mocks.error).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(mocks.error.mock.calls)).not.toContain(ID);
    },
  );

  it.each(['list', 'options'] as const)(
    'does not dehydrate a denied %s read and does not log it',
    async (which) => {
      mocks[which].mockRejectedValue(new NotFoundError());
      const { props } = await boundaryOf();
      expect(keysOf(props.state)).toHaveLength(1);
      expect(mocks.error).not.toHaveBeenCalled();
    },
  );

  it('does not dehydrate a pending or errored candidate entry', async () => {
    mocks.client.setQueryData(['candidates', 'search', {}, 'hash'], {
      pages: [{ items: [{ id: SECRET }], nextCursor: null }],
      pageParams: [null],
    });
    mocks.client.getQueryCache().find({
      queryKey: ['candidates', 'search', {}, 'hash'],
    })!.state.status = 'error';
    const { props } = await boundaryOf();
    expect(JSON.stringify(props.state)).not.toContain(SECRET);
    expect(
      props.state.queries.some((query) => query.queryKey[1] === 'search'),
    ).toBe(false);
  });
});
