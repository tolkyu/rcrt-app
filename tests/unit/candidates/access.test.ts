// @vitest-environment jsdom
import {
  QueryClient,
  dehydrate,
  hydrate,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import {
  createElement,
  StrictMode,
  useLayoutEffect,
  useState,
  type ReactNode,
} from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AppLayout from '@/app/(app)/layout';
import { useCandidatesAccess } from '@/components/candidates/use-candidates-access';
import { ApiError } from '@/lib/api-client';
import {
  candidatesQuery,
  candidateFilterOptionsQuery,
} from '@/lib/queries/candidates';
import { queryKeys } from '@/lib/query-keys';
import type { Me } from '@/lib/schemas/me';
import type { AuthContext } from '@/server/authz/context';
import type { VerifiedIdentity } from '@/server/context/identity';
import { ME, OTHER, roleContext } from '../authz/fixtures';

const { session, serverClient } = vi.hoisted(() => ({
  session:
    vi.fn<() => Promise<{ auth: AuthContext; identity: VerifiedIdentity }>>(),
  serverClient: vi.fn<() => QueryClient>(),
}));
vi.mock('@/app/(app)/_lib/session', () => ({ requireSession: session }));
vi.mock('@/server/query/query-client', () => ({
  getQueryClient: serverClient,
}));
vi.mock('@/server/services/me', () => ({
  getMe: async () => ({ id: 'server-principal' }),
}));
vi.mock('@/app/(app)/_lib/verticals', () => ({
  getVisibleVerticals: async () => ({ items: [], readable: false }),
}));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock('next-intl/server', () => ({ getMessages: async () => ({}) }));
vi.mock('next-intl', () => ({
  NextIntlClientProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('@/components/shell/app-shell', () => ({
  AppShell: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('@/components/ui/sonner', () => ({ Toaster: () => null }));

const ID = 'abcdefab-abcd-4abc-8abc-abcdefabcdef';
const Q = 'synthetic@example.test';
const page = {
  items: [
    {
      id: ID,
      publicNo: '1',
      fullName: 'Private candidate',
      currentTitle: null,
      currentCompany: null,
      owner: { id: ID, fullName: 'Owner', isActive: true },
      sourceChannel: null,
      tags: [],
      applications: [],
      lastActivityAt: '2026-12-04T00:00:00.000Z',
    },
  ],
  nextCursor: 'sealed_next',
};
const options = {
  verticals: [{ id: ID, name: 'Private option' }],
  owners: [],
  vacancies: [],
};
const grants: Me['grants'] = [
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
const identity = (sessionId = ID): VerifiedIdentity => ({
  authUserId: ID,
  sessionId,
  aal: 'aal1',
});
const fetchMock = vi.fn<typeof fetch>();
const refresh = vi.fn<() => void | Promise<void>>();
const clearLocal = vi.fn();
const clients: QueryClient[] = [];
type Mounted = {
  client: QueryClient;
  access: ReturnType<typeof useCandidatesAccess>;
  next: () => Promise<unknown>;
};
let mounted: Mounted | null = null;
const current = () => {
  if (!mounted) throw new Error('Expected mounted consumer');
  return mounted;
};
type Read = 'list' | 'search' | 'options' | 'next';
const readOf = (url: string, init?: RequestInit): Read =>
  url.endsWith('filter-options')
    ? 'options'
    : url.endsWith('/search')
      ? 'search'
      : url.includes('cursor=') || String(init?.body).includes('sealed_next')
        ? 'next'
        : 'list';
const held: {
  read: Read;
  signal?: AbortSignal | null;
  resolve: (response: Response) => void;
}[] = [];
let hold: Read | null = null;
let denied: { read: Read; status: number; code: string } | null = null;

function Probe({
  q,
  effective = grants,
  initial = false,
  lifetime,
  collide = false,
}: {
  q?: string;
  effective?: Me['grants'];
  initial?: boolean;
  lifetime?: number;
  collide?: boolean;
}) {
  const client = useQueryClient();
  const [text, setText] = useState(Q);
  const listOptions = collide
    ? {
        ...candidatesQuery({}, q),
        queryKey: queryKeys.candidateSearch({}, 'forced-collision'),
      }
    : candidatesQuery({}, q);
  const filterOptions = candidateFilterOptionsQuery();
  const access = useCandidatesAccess({
    grants: effective,
    readKeys: [listOptions.queryKey, filterOptions.queryKey],
    lifetime,
    clearLocal: () => {
      clearLocal();
      setText('');
    },
    refresh,
  });
  const subscribed = access.state.kind !== 'unavailable';
  const list = useInfiniteQuery({
    ...listOptions,
    enabled: access.enabled,
    subscribed,
    retryDelay: 0,
  });
  const filters = useQuery({
    ...filterOptions,
    enabled: access.enabled,
    subscribed,
    retryDelay: 0,
  });
  useLayoutEffect(() => {
    mounted = { client, access, next: () => list.fetchNextPage() };
  });
  const visible =
    access.state.kind === 'readable' && list.isSuccess && filters.isSuccess;
  return createElement(
    'section',
    null,
    createElement('output', { 'data-testid': 'gate' }, access.state.kind),
    createElement('input', {
      'aria-label': 'local search',
      value: text,
      onChange: (event) => setText(event.currentTarget.value),
    }),
    initial ? createElement(InitialRead) : null,
    visible
      ? createElement(
          'p',
          null,
          `${list.data.pages[0]?.items[0]?.fullName ?? 'empty'} ${filters.data.verticals[0]?.name ?? 'empty'}`,
        )
      : null,
  );
}
function InitialRead() {
  useInfiniteQuery({
    ...candidatesQuery({ ownerId: ID }),
    enabled: false,
    initialData: { pages: [page], pageParams: [null] },
  });
  return null;
}
const layout = (props: Parameters<typeof Probe>[0] = {}, strict = false) =>
  AppLayout({
    children: strict
      ? createElement(StrictMode, null, createElement(Probe, props))
      : createElement(Probe, props),
  });
const ready = () =>
  waitFor(() =>
    expect(screen.getByTestId('gate').textContent).toBe('readable'),
  );
const candidateQueries = (client: QueryClient) =>
  client.getQueryCache().findAll({ queryKey: queryKeys.candidatesAll() });
const settleHeld = async () => {
  await act(async () => {
    for (const request of held.splice(0))
      request.resolve(
        Response.json(request.read === 'options' ? options : page),
      );
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};
async function denyRead(
  read: 'list' | 'search' | 'options',
  status = 403,
  code = 'FORBIDDEN',
) {
  denied = { read, status, code };
  const client = current().client;
  await act(async () => {
    await (
      read === 'options'
        ? client.fetchQuery({
            ...candidateFilterOptionsQuery(),
            staleTime: 0,
            retry: false,
          })
        : client.fetchInfiniteQuery({
            ...candidatesQuery({}, read === 'search' ? Q : undefined),
            staleTime: 0,
            retry: false,
          })
    ).catch((error: unknown) => expect(error).toBeInstanceOf(ApiError));
  });
}
beforeEach(() => {
  vi.clearAllMocks();
  mounted = null;
  hold = null;
  denied = null;
  held.length = 0;
  session.mockResolvedValue({
    auth: roleContext('RECRUITER'),
    identity: identity(),
  });
  serverClient.mockImplementation(() => {
    const client = new QueryClient();
    clients.push(client);
    return client;
  });
  refresh.mockImplementation(() => undefined);
  fetchMock.mockImplementation((url, init) => {
    const read = readOf(String(url), init);
    if (denied?.read === read)
      return Promise.resolve(
        Response.json({ code: denied.code }, { status: denied.status }),
      );
    if (read === 'search' && String(init?.body).includes('second-query'))
      return Promise.resolve(
        Response.json({
          ...page,
          items: [{ ...page.items[0], fullName: 'Second candidate' }],
        }),
      );
    if (hold === read)
      return new Promise<Response>((resolve) =>
        held.push({ read, signal: init?.signal, resolve }),
      );
    return Promise.resolve(Response.json(read === 'options' ? options : page));
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(async () => {
  cleanup();
  await settleHeld();
  mounted?.client.clear();
  for (const client of clients.splice(0)) client.clear();
  vi.unstubAllGlobals();
});

describe('candidate-local mounted read gate [C1-UI-R2-A]', () => {
  it('checks required list/options before revealing data, including valid empty results', async () => {
    hold = 'options';
    render(await layout());
    await waitFor(() => expect(held).toHaveLength(1));
    expect(screen.getByTestId('gate').textContent).toBe('checking');
    expect(screen.queryByText(/Private candidate/)).toBeNull();
    await settleHeld();
    await ready();
    expect(screen.getByText('Private candidate Private option')).toBeDefined();
    await act(async () => {
      current().client.setQueryData(candidatesQuery({}).queryKey, {
        pages: [{ items: [], nextCursor: null }],
        pageParams: [null],
      });
    });
    await waitFor(() =>
      expect(screen.getByText('empty Private option')).toBeDefined(),
    );
  });

  it.each([
    ['list', 'options'],
    ['search', 'list'],
    ['options', 'search'],
    ['next', 'options'],
  ] satisfies [Read, 'list' | 'search' | 'options'][])(
    'a sibling %s held across %s denial cannot restore data or a captured action',
    async (pendingRead, rejectedRead) => {
      hold = pendingRead === 'next' ? null : pendingRead;
      render(await layout({ q: pendingRead === 'search' ? Q : undefined }));
      if (pendingRead === 'next') {
        await ready();
        hold = 'next';
        await act(async () => {
          current()
            .next()
            .catch(() => undefined);
        });
      }
      await waitFor(() => expect(held).toHaveLength(1));
      const { client, access } = current();
      const token = access.capture();
      const observers = candidateQueries(client).flatMap(
        (query) => query.observers,
      );
      let enabledAtAbort: boolean | undefined;
      held[0]?.signal?.addEventListener('abort', () => {
        enabledAtAbort = access.enabled();
      });
      client.setQueryData(queryKeys.verticals(), 'unrelated');
      await denyRead(rejectedRead);
      await waitFor(() =>
        expect(screen.getByTestId('gate').textContent).toBe('unavailable'),
      );
      expect(clearLocal).toHaveBeenCalledOnce();
      expect(screen.getByRole('textbox').getAttribute('value')).toBe('');
      expect(held[0]?.signal?.aborted).toBe(true);
      expect(enabledAtAbort).toBe(false);
      expect(token.isCurrent()).toBe(false);
      expect(access.enabled()).toBe(false);
      for (const observer of observers)
        expect(observer.getCurrentResult().data).toBeUndefined();
      await settleHeld();
      expect(candidateQueries(client)).toHaveLength(0);
      expect(client.getQueryData(queryKeys.verticals())).toBe('unrelated');
      expect(screen.queryByText(/Private candidate|Private option/)).toBeNull();
      expect(refresh).toHaveBeenCalledOnce();
    },
  );

  it.each([
    [401, 'UNAUTHENTICATED'],
    [401, 'MFA_REQUIRED'],
    [403, 'FORBIDDEN'],
    [404, 'NOT_FOUND'],
  ] as const)(
    'terminal %i %s closes once and cannot reopen through manual/hydrated success',
    async (status, code) => {
      render(await layout());
      await ready();
      const { client } = current();
      client.setQueryData(queryKeys.verticals(), 'unrelated');
      await denyRead('options', status, code);
      expect(screen.getByTestId('gate').textContent).toBe('unavailable');
      await act(async () => {
        client.setQueryData(candidatesQuery({}).queryKey, {
          pages: [page],
          pageParams: [null],
        });
        client.setQueryData(candidateFilterOptionsQuery().queryKey, options);
      });
      expect(current().access.enabled()).toBe(false);
      expect(candidateQueries(client)).toHaveLength(0);
      expect(clearLocal).toHaveBeenCalledOnce();
      expect(client.getQueryData(queryKeys.verticals())).toBe(
        code === 'UNAUTHENTICATED' ? undefined : 'unrelated',
      );
    },
  );

  it('allows the existing single transient session-401 retry without terminal closure', async () => {
    let failures = 0;
    const base = fetchMock.getMockImplementation();
    fetchMock.mockImplementation((url, init) =>
      String(url).endsWith('filter-options') && failures++ === 0
        ? Promise.resolve(
            Response.json({ code: 'UNAUTHENTICATED' }, { status: 401 }),
          )
        : base
          ? base(url, init)
          : Promise.reject(new Error('Missing transport')),
    );
    render(await layout());
    await ready();
    expect(clearLocal).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it('closes after the actual query exhausts its one session retry', async () => {
    denied = { read: 'options', status: 401, code: 'UNAUTHENTICATED' };
    render(await layout());
    await waitFor(() =>
      expect(screen.getByTestId('gate').textContent).toBe('unavailable'),
    );
    expect(
      fetchMock.mock.calls.filter(([url]) =>
        String(url).endsWith('filter-options'),
      ),
    ).toHaveLength(2);
    expect(clearLocal).toHaveBeenCalledOnce();
  });

  it('rejects a new-key hydration and mounted initialData after terminal denial', async () => {
    const view = render(await layout());
    await ready();
    const { client } = current();
    await denyRead('options');
    const seed = new QueryClient();
    clients.push(seed);
    seed.setQueryData(candidatesQuery({ verticalId: ID }).queryKey, {
      pages: [page],
      pageParams: [null],
    });
    await act(async () => {
      hydrate(client, dehydrate(seed));
    });
    expect(candidateQueries(client)).toHaveLength(0);
    view.rerender(await layout({ initial: true }));
    expect(candidateQueries(client)).toHaveLength(0);
    expect(screen.queryByText(/Private candidate/)).toBeNull();
    expect(screen.getByTestId('gate').textContent).toBe('unavailable');
  });

  it('keeps a denied gate closed when refresh throws or rejects', async () => {
    refresh.mockRejectedValue(new Error('refresh failed'));
    render(await layout());
    await ready();
    await denyRead('list');
    await waitFor(() =>
      expect(current().access.state).toMatchObject({
        kind: 'unavailable',
        refreshFailed: true,
      }),
    );
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('a throwing local reset cannot interrupt mandatory denial cleanup', async () => {
    render(await layout());
    await ready();
    const { client } = current();
    clearLocal.mockImplementationOnce(() => {
      throw new Error('local reset failed');
    });
    const query = client
      .getQueryCache()
      .find({ queryKey: candidateFilterOptionsQuery().queryKey });
    if (!query) throw new Error('Expected mounted options query');
    await act(async () => {
      expect(() =>
        query.setState({
          status: 'error',
          error: new ApiError(403, 'FORBIDDEN'),
        }),
      ).not.toThrow();
    });
    expect(candidateQueries(client)).toHaveLength(0);
    expect(current().access.state).toMatchObject({
      kind: 'unavailable',
      clearFailed: true,
    });
  });

  it('preserves central all-cache session purge when a local reset throws', async () => {
    render(await layout());
    await ready();
    current().client.setQueryData(queryKeys.verticals(), 'unrelated');
    clearLocal.mockImplementationOnce(() => {
      throw new Error('local reset failed');
    });
    await denyRead('options', 401, 'UNAUTHENTICATED');
    expect(
      current().client.getQueryData(queryKeys.verticals()),
    ).toBeUndefined();
    expect(current().access.state).toMatchObject({
      kind: 'unavailable',
      clearFailed: true,
    });
  });

  it('unmount invalidates guards, cancels all candidate reads and removes closures despite ignored abort', async () => {
    hold = 'search';
    const view = render(await layout({ q: Q }));
    await waitFor(() => expect(held).toHaveLength(1));
    const { client, access } = current();
    const token = access.capture();
    client.setQueryData(queryKeys.verticals(), 'unrelated');
    view.unmount();
    expect(token.isCurrent()).toBe(false);
    expect(held[0]?.signal?.aborted).toBe(true);
    expect(candidateQueries(client)).toHaveLength(0);
    await settleHeld();
    expect(candidateQueries(client)).toHaveLength(0);
    expect(client.getQueryData(queryKeys.verticals())).toBe('unrelated');
    expect(refresh).not.toHaveBeenCalled();
  });

  it.each(['actor', 'session'] as const)(
    'real verified %s remount isolates the old client and local input',
    async (change) => {
      hold = 'search';
      const view = render(await layout({ q: Q }));
      await waitFor(() => expect(held).toHaveLength(1));
      const original = current();
      const token = original.access.capture();
      fireEvent.change(screen.getByRole('textbox'), {
        target: { value: 'old local text' },
      });
      session.mockResolvedValue({
        auth: {
          ...roleContext('RECRUITER'),
          userId: change === 'actor' ? OTHER : ME,
        },
        identity: identity(
          change === 'session' ? '11111111-1111-4111-8111-111111111111' : ID,
        ),
      });
      hold = null;
      view.rerender(await layout());
      await ready();
      expect(current().client).not.toBe(original.client);
      expect(screen.getByRole('textbox').getAttribute('value')).toBe(Q);
      expect(token.isCurrent()).toBe(false);
      await settleHeld();
      expect(candidateQueries(original.client)).toHaveLength(0);
      expect(
        current().client.getQueryData(candidatesQuery({}, Q).queryKey),
      ).toBeUndefined();
    },
  );

  it('preserves same-session state through equivalent reordered grants and MFA step-up', async () => {
    const view = render(await layout());
    await ready();
    const original = current();
    const token = original.access.capture();
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'preserved' },
    });
    session.mockResolvedValue({
      auth: roleContext('RECRUITER', 'aal2'),
      identity: { ...identity(), aal: 'aal2' },
    });
    view.rerender(await layout({ effective: [...grants].reverse() }));
    expect(current().client).toBe(original.client);
    expect(screen.getByRole('textbox').getAttribute('value')).toBe('preserved');
    expect(token.isCurrent()).toBe(true);
    expect(clearLocal).not.toHaveBeenCalled();
  });

  it('normalizes vertical ordering, then closes on a reduced vertical scope while a read is held', async () => {
    const second = '11111111-1111-4111-8111-111111111111';
    const full = grants.map((grant) => ({
      ...grant,
      verticalIds: [ID, second],
    }));
    const view = render(await layout({ effective: full }));
    await ready();
    const token = current().access.capture();
    view.rerender(
      await layout({
        effective: full.map((grant) => ({
          ...grant,
          verticalIds: [...grant.verticalIds].reverse(),
        })),
      }),
    );
    expect(token.isCurrent()).toBe(true);
    hold = 'next';
    await act(async () => {
      current()
        .next()
        .catch(() => undefined);
    });
    await waitFor(() => expect(held).toHaveLength(1));
    view.rerender(await layout({ effective: grants }));
    expect(token.isCurrent()).toBe(false);
    expect(held[0]?.signal?.aborted).toBe(true);
    await settleHeld();
    expect(candidateQueries(current().client)).toHaveLength(0);
    expect(screen.getByTestId('gate').textContent).toBe('unavailable');
  });

  it('a changed required read key invalidates the old epoch and cancels its transport', async () => {
    hold = 'search';
    const view = render(await layout({ q: Q }));
    await waitFor(() => expect(held).toHaveLength(1));
    const token = current().access.capture();
    hold = null;
    view.rerender(await layout());
    await ready();
    expect(token.isCurrent()).toBe(false);
    expect(held[0]?.signal?.aborted).toBe(true);
    await settleHeld();
    expect(
      current().client.getQueryData(candidatesQuery({}, Q).queryKey),
    ).toBeUndefined();
  });

  it.each([
    'candidate.read',
    'candidate.contacts.read',
    'application.read',
    'vacancy.read',
  ])(
    'same-session loss of %s closes before old rows can render again',
    async (permission) => {
      const view = render(await layout());
      await ready();
      const original = current();
      const token = original.access.capture();
      view.rerender(
        await layout({
          effective: grants.filter((grant) => grant.permission !== permission),
        }),
      );
      expect(current().client).toBe(original.client);
      expect(screen.getByTestId('gate').textContent).toBe('unavailable');
      expect(screen.queryByText(/Private candidate/)).toBeNull();
      expect(token.isCurrent()).toBe(false);
      expect(candidateQueries(original.client)).toHaveLength(0);
      view.rerender(await layout());
      expect(screen.getByTestId('gate').textContent).toBe('unavailable');
    },
  );

  it('a forced key-hash collision across raw-query lifetimes never reuses the old data or closure', async () => {
    const view = render(
      await layout({ q: 'first-query', collide: true, lifetime: 1 }),
    );
    await ready();
    expect(screen.getByText('Private candidate Private option')).toBeDefined();
    const token = current().access.capture();
    view.rerender(
      await layout({ q: 'second-query', collide: true, lifetime: 2 }),
    );
    expect(token.isCurrent()).toBe(false);
    expect(screen.queryByText(/Private candidate/)).toBeNull();
    await waitFor(() =>
      expect(screen.getByText('Second candidate Private option')).toBeDefined(),
    );
    const bodies = fetchMock.mock.calls
      .filter(([url]) => String(url).endsWith('/search'))
      .map(([, init]) => String(init?.body));
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toContain('second-query');
  });

  it('aborts the old raw-query closure on a hash collision and ignores its late result', async () => {
    hold = 'search';
    const view = render(
      await layout({ q: 'first-query', collide: true, lifetime: 1 }),
    );
    await waitFor(() => expect(held).toHaveLength(1));
    hold = null;
    view.rerender(
      await layout({ q: 'second-query', collide: true, lifetime: 2 }),
    );
    await waitFor(() =>
      expect(screen.getByText('Second candidate Private option')).toBeDefined(),
    );
    expect(held[0]?.signal?.aborted).toBe(true);
    await settleHeld();
    expect(screen.queryByText(/Private candidate/)).toBeNull();
    expect(screen.getByText('Second candidate Private option')).toBeDefined();
  });

  it('a new lifetime with an equal key hash cannot reset the terminal latch', async () => {
    const view = render(
      await layout({ q: 'first-query', collide: true, lifetime: 1 }),
    );
    await ready();
    await denyRead('options');
    expect(screen.getByTestId('gate').textContent).toBe('unavailable');
    const searches = fetchMock.mock.calls.filter(([url]) =>
      String(url).endsWith('/search'),
    ).length;
    view.rerender(
      await layout({ q: 'second-query', collide: true, lifetime: 2 }),
    );
    expect(screen.getByTestId('gate').textContent).toBe('unavailable');
    expect(current().access.enabled()).toBe(false);
    expect(screen.queryByText(/candidate/)).toBeNull();
    expect(
      fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/search')),
    ).toHaveLength(searches);
  });

  it('StrictMode effect replay preserves a valid gate, but cannot revive terminal denial', async () => {
    const view = render(await layout({}, true));
    await ready();
    await denyRead('options');
    view.rerender(await layout({}, true));
    expect(screen.getByTestId('gate').textContent).toBe('unavailable');
    expect(current().access.enabled()).toBe(false);
  });
});
