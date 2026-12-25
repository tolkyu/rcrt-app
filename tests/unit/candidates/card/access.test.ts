import { captureCandidateMutation } from '@/components/candidates/candidate-mutation-capture';
import {
  type QueryClient,
  QueryClientProvider,
  QueryObserver,
  InfiniteQueryObserver,
  dehydrate,
  hydrate,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  act,
  cleanup,
  render,
  renderHook,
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
import { useCandidateCardAccess } from '@/components/candidates/use-candidate-card-access';
import { useCandidatesAccess } from '@/components/candidates/use-candidates-access';
import { ApiError } from '@/lib/api-client';
import { formerEmployeeRequest } from '@/lib/candidate-flag-request';
import { HISTORY_FILTERS, type HistoryFilter } from '@/lib/candidate-history';
import { denialReloadStarted } from '@/lib/denial-log';
import {
  candidateCardQuery,
  candidateHistoryQuery,
} from '@/lib/queries/candidate-card';
import { makeQueryClient } from '@/lib/query-client';
import { queryKeys } from '@/lib/query-keys';
import {
  candidateCardSchema,
  candidateHistoryPageSchema,
} from '@/lib/schemas/candidate-card';
import { effectiveGrantSchema, type Me } from '@/lib/schemas/me';
import { connectDenialPage } from '@/lib/vacancy-denial';
import type { AuthContext } from '@/server/authz/context';
import type { VerifiedIdentity } from '@/server/context/identity';
import { roleContext, OTHER as OTHER_USER } from '../../authz/fixtures';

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
  getMe: async () => ({
    user: {
      id: (await session()).auth.userId,
      email: 'viewer@demo',
      fullName: 'Viewer',
      timezone: 'UTC',
    },
    roles: [],
    mfaRequired: false,
    grants,
  }),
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
const OTHER = '12345678-abcd-4abc-8abc-abcdefabcdef';
const card = candidateCardSchema.parse({
  id: ID,
  publicNo: '1',
  version: 1,
  photoFileId: null,
  canEdit: false,
  fullName: 'Private candidate',
  currentTitle: null,
  currentCompany: null,
  location: null,
  linkedinUrl: null,
  portfolioUrls: [],
  tags: [],
  sourceChannel: null,
  expectedSalary: null,
  owner: { id: OTHER, fullName: 'Owner', isActive: true },
  lastActivityAt: '2026-12-07T10:00:00.000Z',
  canDelete: false,
  canTransfer: false,
  canSetFormerEmployee: false,
  canClearFormerEmployee: false,
  canMerge: false,
  verticalId: '00000000-0000-4000-8000-000000000002',
  canAddToVacancy: false,
  canSubmitToPosition: false,
  applications: [],
});
const page = candidateHistoryPageSchema.parse({
  items: [
    {
      id: '1',
      occurredAt: '2026-12-07T10:00:00.000Z',
      actor: null,
      applicationId: null,
      type: 'application.created',
      data: { sourceType: 'DIRECT' },
    },
  ],
  nextCursor: null,
});
const grants: Me['grants'] = ['candidate.read', 'candidate.contacts.read'].map(
  (permission) =>
    effectiveGrantSchema.parse({
      permission,
      scope: 'VERTICAL',
      stage: null,
      verticalIds: [ID, OTHER],
    }),
);
type Props = {
  id?: string;
  filter?: HistoryFilter;
  effective?: Me['grants'];
  readIdentity?: string;
  overlap?: boolean;
};
type Access = ReturnType<typeof useCandidateCardAccess>;
let latest: { client: QueryClient; access: Access } | undefined;
const current = () => {
  if (!latest) throw new Error('No mounted card');
  return latest;
};
const refresh = vi.fn<() => void | Promise<void>>();
const clearLocal = vi.fn<() => void | Promise<void>>();
const fetchMock = vi.fn<typeof fetch>();
const clients: QueryClient[] = [];
const rendered: { filter: HistoryFilter; state: Access['state'] }[] = [];
let failure:
  | {
      part: 'card' | 'history';
      status: number | 'network';
      code: string;
      filter?: HistoryFilter;
    }
  | undefined;
let hold: 'card' | 'history' | undefined;
const held: {
  resolve: (response: Response) => void;
  signal?: AbortSignal | null;
  part: string;
}[] = [];

function ListOverlap() {
  const access = useCandidatesAccess({
    grants,
    readKeys: [queryKeys.candidates({})],
    clearLocal: () => undefined,
    refresh,
  });
  return createElement(
    'output',
    { 'data-testid': 'list-gate' },
    access.state.kind,
  );
}
function Probe({
  id = ID,
  filter = 'all',
  effective = grants,
  readIdentity,
  overlap,
}: Props) {
  const client = useQueryClient();
  const [local, setLocal] = useState('private app tab feed');
  const cardOptions = candidateCardQuery(id);
  const historyOptions = candidateHistoryQuery(id, filter);
  const access = useCandidateCardAccess({
    candidateId: id,
    grants: effective,
    readKeys: [cardOptions.queryKey, historyOptions.queryKey],
    readIdentity,
    clearLocal: () => {
      const result = clearLocal();
      setLocal('');
      return result;
    },
    refresh,
  });
  const subscribed = access.state.kind !== 'unavailable';
  const cardRead = useQuery({
    ...cardOptions,
    enabled: access.enabled,
    subscribed,
    retryDelay: 0,
  });
  const history = useInfiniteQuery({
    ...historyOptions,
    enabled: access.enabled,
    subscribed,
    retryDelay: 0,
  });
  rendered.push({ filter, state: access.state });
  useLayoutEffect(() => {
    latest = { client, access };
  });
  return createElement(
    'section',
    null,
    createElement('output', { 'data-testid': 'gate' }, access.state.kind),
    createElement(
      'output',
      { 'data-testid': 'card-state' },
      access.state.kind === 'checking' ? access.state.card : '',
    ),
    createElement('output', { 'data-testid': 'history-state' }, history.status),
    createElement(
      'output',
      { 'data-testid': 'local' },
      subscribed ? local : '',
    ),
    access.state.kind === 'readable'
      ? createElement(
          'p',
          null,
          cardRead.data?.fullName,
          history.data ? ' permitted history' : '',
        )
      : null,
    overlap ? createElement(ListOverlap) : null,
  );
}
function mount(client: QueryClient, props: Props = {}, strict = false) {
  const tree = (next: Props) =>
    createElement(
      QueryClientProvider,
      { client },
      strict
        ? createElement(StrictMode, null, createElement(Probe, next))
        : createElement(Probe, next),
    );
  const view = render(tree(props));
  return { ...view, update: (next: Props) => view.rerender(tree(next)) };
}
const ready = () =>
  waitFor(() =>
    expect(screen.getByTestId('gate').textContent).toBe('readable'),
  );
const unavailable = () =>
  waitFor(() =>
    expect(screen.getByTestId('gate').textContent).toBe('unavailable'),
  );
const newClient = () => {
  const client = makeQueryClient(null);
  client.setDefaultOptions({
    queries: { retryDelay: 0, gcTime: Infinity, staleTime: 0 },
  });
  clients.push(client);
  return client;
};
async function deny(
  part: 'card' | 'history',
  status = 403,
  code = 'FORBIDDEN',
  filter: HistoryFilter = 'all',
) {
  failure = { part, status, code, filter };
  await act(async () => {
    await (
      part === 'card'
        ? current().client.fetchQuery({
            ...candidateCardQuery(ID),
            retry: false,
          })
        : current().client.fetchInfiniteQuery({
            ...candidateHistoryQuery(ID, filter),
            retry: false,
          })
    ).catch((error: unknown) =>
      expect(error).toEqual(new ApiError(status, code)),
    );
  });
}
async function releaseHeld() {
  await act(async () => {
    for (const item of held.splice(0))
      item.resolve(Response.json(item.part === 'card' ? card : page));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}
beforeEach(() => {
  vi.clearAllMocks();
  latest = undefined;
  failure = undefined;
  hold = undefined;
  held.length = 0;
  rendered.length = 0;
  fetchMock.mockImplementation(async (raw, init) => {
    const url = new URL(String(raw), 'https://example.org');
    const part = url.pathname.endsWith('/history') ? 'history' : 'card';
    if (hold === part)
      return new Promise<Response>((resolve) =>
        held.push({ resolve, signal: init?.signal, part }),
      );
    if (
      failure?.part === part &&
      (part === 'card' || failure.filter === url.searchParams.get('filter'))
    )
      if (failure.status === 'network')
        throw new TypeError('private network details');
      else
        return Response.json(
          { code: failure.code },
          { status: failure.status },
        );
    return Response.json(part === 'card' ? card : page);
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(async () => {
  cleanup();
  await releaseHeld();
  for (const client of clients.splice(0)) client.clear();
  vi.unstubAllGlobals();
});

describe('candidate-local terminal lifetime', () => {
  it('never renders retained DTOs from a denial already known before mounting', async () => {
    const client = newClient();
    client.setQueryData(queryKeys.candidate(ID), card);
    failure = { part: 'card', status: 404, code: 'NOT_FOUND' };
    await client
      .fetchQuery({ ...candidateCardQuery(ID), retry: false })
      .catch((error: unknown) =>
        expect(error).toEqual(new ApiError(404, 'NOT_FOUND')),
      );
    failure = undefined;
    mount(client);
    await unavailable();
    expect(rendered.some((item) => item.state.kind === 'readable')).toBe(false);
    expect(screen.queryByText(/Private candidate/)).toBeNull();
  });
  it.each([
    ['card', 403, 'FORBIDDEN'],
    ['card', 404, 'NOT_FOUND'],
    ['card', 401, 'MFA_REQUIRED'],
    ['history', 403, 'FORBIDDEN'],
    ['history', 404, 'NOT_FOUND'],
    ['history', 401, 'MFA_REQUIRED'],
  ] as const)(
    'hides and strips %s denial %s %s without affecting other IDs or list observers',
    async (part, status, code) => {
      const client = newClient();
      client.setQueryData(queryKeys.candidates({}), {
        items: ['list remains'],
      });
      client.setQueryData(queryKeys.candidate(OTHER), { ...card, id: OTHER });
      for (const filter of HISTORY_FILTERS)
        client.setQueryData(queryKeys.candidateHistory(ID, filter), {
          pages: [page],
          pageParams: [null],
        });
      client.setQueryData(queryKeys.candidateHistory(OTHER, 'files'), {
        pages: [page],
        pageParams: [null],
      });
      mount(client, { overlap: true });
      await ready();
      const guard = current().access.capture();
      const observer = new QueryObserver(client, {
        ...candidateCardQuery(ID),
        enabled: false,
      });
      const stop = observer.subscribe(() => undefined);
      const historyObserver = new InfiniteQueryObserver(client, {
        ...candidateHistoryQuery(ID, 'all'),
        enabled: false,
      });
      const stopHistory = historyObserver.subscribe(() => undefined);
      const retained = client
        .getQueryCache()
        .find({ queryKey: queryKeys.candidate(ID), exact: true });
      await deny(part, status, code);
      await unavailable();
      expect(screen.queryByText(/Private candidate/)).toBeNull();
      expect(screen.getByTestId('local').textContent).toBe('');
      expect(retained?.state.data).toBeUndefined();
      expect(observer.getCurrentResult().data).toBeUndefined();
      expect(historyObserver.getCurrentResult().data).toBeUndefined();
      expect(
        client.getQueryCache().findAll({ queryKey: queryKeys.candidate(ID) }),
      ).toHaveLength(0);
      expect(guard.isCurrent()).toBe(false);
      expect(current().access.enabled()).toBe(false);
      expect(clearLocal).toHaveBeenCalledOnce();
      expect(refresh).toHaveBeenCalledOnce();
      expect(client.getQueryData(queryKeys.candidate(OTHER))).toMatchObject({
        id: OTHER,
      });
      expect(
        client.getQueryData(queryKeys.candidateHistory(OTHER, 'files')),
      ).toBeDefined();
      expect(client.getQueryData(queryKeys.candidates({}))).toEqual({
        items: ['list remains'],
      });
      expect(screen.getByTestId('list-gate').textContent).toBe('readable');
      stop();
      stopHistory();
    },
  );
  it('closes on an inactive owned history filter too', async () => {
    mount(newClient());
    await ready();
    await deny('history', 404, 'NOT_FOUND', 'files');
    await unavailable();
    expect(screen.queryByText(/Private candidate/)).toBeNull();
  });
  it('cannot reopen through setQueryData, hydrate, filter changes, restored grants or remount on the same client', async () => {
    const client = newClient();
    const view = mount(client);
    await ready();
    await deny('card');
    failure = undefined;
    const source = newClient();
    source.setQueryData(queryKeys.candidateHistory(ID, 'fields'), {
      pages: [page],
      pageParams: [null],
    });
    act(() => {
      client.setQueryData(queryKeys.candidate(ID), card);
      hydrate(client, dehydrate(source));
    });
    view.update({ filter: 'fields', effective: [] });
    view.update({ filter: 'files', effective: grants });
    await unavailable();
    expect(
      client.getQueryCache().findAll({ queryKey: queryKeys.candidate(ID) }),
    ).toHaveLength(0);
    view.unmount();
    mount(client);
    await unavailable();
    expect(refresh).toHaveBeenCalledOnce();
    expect(screen.queryByText(/Private candidate/)).toBeNull();
  });
  it('ignores non-aborting late results and invalidates guards on unmount', async () => {
    const client = newClient();
    const view = mount(client);
    await ready();
    hold = 'history';
    const guard = current().access.capture();
    const pending = client
      .fetchInfiniteQuery({
        ...candidateHistoryQuery(ID, 'files'),
        retry: false,
      })
      .catch((error: unknown) => error);
    await waitFor(() => expect(held).toHaveLength(1));
    await deny('card');
    expect(held[0]?.signal?.aborted).toBe(true);
    hold = undefined;
    await releaseHeld();
    await pending;
    await unavailable();
    expect(
      client.getQueryCache().findAll({ queryKey: queryKeys.candidate(ID) }),
    ).toHaveLength(0);
    expect(guard.isCurrent()).toBe(false);
    view.unmount();
    expect(guard.isCurrent()).toBe(false);
  });
  it('isolates a new candidate lifetime but does not revive a denied ID on return', async () => {
    const view = mount(newClient());
    await ready();
    await deny('card');
    failure = undefined;
    view.update({ id: OTHER });
    await ready();
    const otherGuard = current().access.capture();
    view.update({ id: ID });
    await unavailable();
    expect(otherGuard.isCurrent()).toBe(false);
    expect(refresh).toHaveBeenCalledOnce();
  });
});

describe('generation and nonterminal outcomes', () => {
  it.each(['stage', 'scope', 'permission', 'verticalIds'] as const)(
    'stable grant ordering preserves guards; changed %s closes terminal',
    async (kind) => {
      const view = mount(newClient());
      await ready();
      const guard = current().access.capture();
      view.update({
        effective: [...grants].reverse().map((grant) => ({
          ...grant,
          verticalIds: [...(grant.verticalIds ?? [])].reverse(),
        })),
      });
      await ready();
      expect(guard.isCurrent()).toBe(true);
      view.update({
        effective: grants.map((grant) =>
          effectiveGrantSchema.parse({
            ...grant,
            ...(kind === 'stage'
              ? { stage: 'POLYGRAPH' }
              : kind === 'scope'
                ? { scope: 'OWN' }
                : kind === 'permission'
                  ? { permission: 'application.read' }
                  : { verticalIds: [OTHER] }),
          }),
        ),
      });
      await unavailable();
      expect(guard.isCurrent()).toBe(false);
      view.update({ effective: grants });
      await unavailable();
      expect(refresh).toHaveBeenCalledOnce();
    },
  );
  it('masks a filter-switch render, strips outgoing history and makes captured callbacks inert', async () => {
    const client = newClient();
    const view = mount(client);
    await ready();
    const guard = current().access.capture();
    const callback = vi.fn();
    rendered.length = 0;
    hold = 'history';
    view.update({ filter: 'fields' });
    expect(rendered.find((item) => item.filter === 'fields')?.state.kind).toBe(
      'checking',
    );
    if (guard.isCurrent()) callback();
    expect(callback).not.toHaveBeenCalled();
    expect(
      client.getQueryData(queryKeys.candidateHistory(ID, 'all')),
    ).toBeUndefined();
    await ready();
    expect(screen.getByTestId('history-state').textContent).toBe('pending');
    hold = undefined;
    await releaseHeld();
  });
  it('a non-aborting outgoing filter cannot populate the new filter or run a captured URL callback', async () => {
    const client = newClient();
    const view = mount(client);
    await ready();
    const guard = current().access.capture();
    const changeUrl = vi.fn();
    hold = 'history';
    const pending = client
      .fetchInfiniteQuery(candidateHistoryQuery(ID, 'all'))
      .then(() => {
        if (guard.isCurrent()) changeUrl();
      })
      .catch((error: unknown) => error);
    await waitFor(() => expect(held).toHaveLength(1));
    hold = undefined;
    view.update({ filter: 'fields' });
    await ready();
    expect(held[0]?.signal?.aborted).toBe(true);
    await releaseHeld();
    await pending;
    expect(changeUrl).not.toHaveBeenCalled();
    expect(
      client.getQueryData(queryKeys.candidateHistory(ID, 'all')),
    ).toBeUndefined();
    expect(
      client.getQueryData(queryKeys.candidateHistory(ID, 'fields')),
    ).toBeDefined();
  });
  it('explicit same-key read identity invalidates guards and prior DTOs; same-session refresh stays readable', async () => {
    const client = newClient();
    const view = mount(client, { readIdentity: 'selection-1' });
    await ready();
    const guard = current().access.capture();
    hold = 'card';
    view.update({ readIdentity: 'selection-2' });
    await waitFor(() =>
      expect(held.some((item) => item.part === 'card')).toBe(true),
    );
    expect(guard.isCurrent()).toBe(false);
    expect(screen.queryByText(/Private candidate/)).toBeNull();
    hold = undefined;
    await releaseHeld();
    await ready();
    const stable = current().access.capture();
    await act(async () => {
      await client.fetchQuery(candidateCardQuery(ID));
    });
    expect(stable.isCurrent()).toBe(true);
    await ready();
  });
  it.each([422, 500, 'network'] as const)(
    'a history %s remains retryable without stranding a successful card',
    async (status) => {
      failure = { part: 'history', status, code: 'TRANSIENT', filter: 'all' };
      const client = newClient();
      mount(client);
      await ready();
      await waitFor(() =>
        expect(screen.getByTestId('history-state').textContent).toBe('error'),
      );
      expect(screen.getByText(/Private candidate/)).toBeDefined();
      expect(refresh).not.toHaveBeenCalled();
      const guard = current().access.capture();
      failure = undefined;
      await act(async () => {
        if (guard.isCurrent())
          await client.fetchInfiniteQuery(candidateHistoryQuery(ID, 'all'));
      });
      expect(
        client.getQueryState(queryKeys.candidateHistory(ID, 'all'))?.status,
      ).toBe('success');
      await waitFor(() =>
        expect(screen.getByTestId('history-state').textContent).toBe('success'),
      );
    },
  );
  it('reports initial card error separately and recovers through a current retry', async () => {
    failure = { part: 'card', status: 422, code: 'INVALID_INPUT' };
    const client = newClient();
    mount(client);
    await waitFor(() =>
      expect(screen.getByTestId('card-state').textContent).toBe('error'),
    );
    expect(screen.getByTestId('gate').textContent).toBe('checking');
    expect(refresh).not.toHaveBeenCalled();
    failure = undefined;
    await act(async () => {
      await client.fetchQuery(candidateCardQuery(ID));
    });
    await ready();
  });
  it('StrictMode and unmount invalidate old tokens, purge only owned data and permit an undenied remount', async () => {
    const client = newClient();
    client.setQueryData(queryKeys.candidates({}), 'list');
    client.setQueryData(queryKeys.candidate(OTHER), card);
    const view = mount(client, {}, true);
    await ready();
    const guard = current().access.capture();
    view.unmount();
    expect(guard.isCurrent()).toBe(false);
    expect(client.getQueryData(queryKeys.candidate(ID))).toBeUndefined();
    expect(client.getQueryData(queryKeys.candidate(OTHER))).toEqual(card);
    expect(client.getQueryData(queryKeys.candidates({}))).toBe('list');
    mount(client);
    await ready();
    expect(guard.isCurrent()).toBe(false);
  });
});

describe('session and failing local side effects', () => {
  it('waits for the established session retry before closing on final 401', async () => {
    const client = newClient();
    mount(client);
    await ready();
    const before = fetchMock.mock.calls.length;
    failure = { part: 'card', status: 401, code: 'SESSION_EXPIRED' };
    await act(async () => {
      await client
        .fetchQuery(candidateCardQuery(ID))
        .catch((error: unknown) =>
          expect(error).toEqual(new ApiError(401, 'SESSION_EXPIRED')),
        );
    });
    await unavailable();
    expect(fetchMock.mock.calls.length - before).toBe(2);
    expect(refresh).toHaveBeenCalledOnce();
  });
  it('does not execute a queued refresh callback after its lifetime unmounts', async () => {
    const client = newClient();
    const view = mount(client);
    await ready();
    const query = client
      .getQueryCache()
      .find({ queryKey: queryKeys.candidate(ID), exact: true });
    expect(query).toBeDefined();
    act(() => {
      query?.setState({
        status: 'error',
        error: new ApiError(403, 'FORBIDDEN'),
      });
      view.unmount();
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(refresh).not.toHaveBeenCalled();
  });
  it('cooperates with actual central session clearing and suppresses a second refresh after reload starts', async () => {
    const client = newClient();
    const replace = vi.fn();
    const storage = new Map<string, string>();
    connectDenialPage(client, {
      href: () => 'https://example.org/candidates',
      replace,
      storage: () => ({
        getItem: (key) => storage.get(key) ?? null,
        setItem: (key, value) => {
          storage.set(key, value);
        },
      }),
    });
    client.setQueryData(queryKeys.candidates({}), 'private list');
    mount(client);
    await ready();
    await deny('card', 401, 'SESSION_EXPIRED');
    await unavailable();
    expect(denialReloadStarted(client)).toBe(true);
    expect(replace).toHaveBeenCalledOnce();
    expect(refresh).not.toHaveBeenCalled();
    expect(client.getQueryData(queryKeys.candidates({}))).toBeUndefined();
  });
  it('requests one fallback server refresh when final session loss cannot reload', async () => {
    const client = newClient();
    mount(client);
    await ready();
    await deny('history', 401, 'SESSION_EXPIRED');
    await unavailable();
    expect(refresh).toHaveBeenCalledOnce();
    expect(current().access.state).toMatchObject({
      kind: 'unavailable',
      reason: 'session',
    });
  });
  it.each(['throw', 'reject'] as const)(
    'records clear and refresh %s failures without reopening or retry loops',
    async (mode) => {
      const fail = () => {
        if (mode === 'throw') throw new Error('private technical details');
        return Promise.reject(new Error('private technical details'));
      };
      clearLocal.mockImplementationOnce(fail);
      refresh.mockImplementationOnce(fail);
      const view = mount(newClient());
      await ready();
      await deny('card');
      await unavailable();
      await waitFor(() =>
        expect(current().access.state).toMatchObject({
          kind: 'unavailable',
          clearFailed: true,
          refreshFailed: true,
        }),
      );
      view.update({ filter: 'fields' });
      await unavailable();
      expect(clearLocal).toHaveBeenCalledOnce();
      expect(refresh).toHaveBeenCalledOnce();
      expect(JSON.stringify(current().access.state)).not.toContain(
        'private technical details',
      );
    },
  );
});

describe('established verified provider identity', () => {
  it.each(['actor', 'session'] as const)(
    'real AppLayout/AppProviders remount isolates %s changes before hydration',
    async (changed) => {
      const auth = roleContext('RECRUITER');
      const identity: VerifiedIdentity = {
        authUserId: ID,
        sessionId: ID,
        aal: 'aal1',
      };
      session.mockResolvedValue({ auth, identity });
      serverClient.mockImplementation(newClient);
      const layout = () => AppLayout({ children: createElement(Probe) });
      const view = render(await layout());
      await ready();
      const old = current();
      const guard = old.access.capture();
      old.client.setQueryData(queryKeys.candidateHistory(ID, 'files'), {
        pages: [page],
        pageParams: [null],
      });
      view.rerender(await layout());
      await ready();
      expect(current().client).toBe(old.client);
      expect(guard.isCurrent()).toBe(true);
      session.mockResolvedValue(
        changed === 'actor'
          ? {
              auth: { ...auth, userId: OTHER_USER },
              identity: { ...identity, authUserId: OTHER },
            }
          : { auth, identity: { ...identity, sessionId: OTHER } },
      );
      view.rerender(await layout());
      await ready();
      expect(current().client).not.toBe(old.client);
      expect(guard.isCurrent()).toBe(false);
      expect(
        current().client.getQueryData(queryKeys.candidateHistory(ID, 'files')),
      ).toBeUndefined();
    },
  );
});

describe('retained candidate mutation authority', () => {
  function setup() {
    const client = makeQueryClient();
    const me: Me = {
      user: {
        id: ID,
        email: 'viewer@demo',
        fullName: 'Viewer',
        timezone: 'UTC',
      },
      roles: [],
      mfaRequired: false,
      grants,
    };
    client.setQueryData(queryKeys.me(), me);
    client.setQueryData(queryKeys.candidate(ID), card);
    const hook = renderHook(
      () =>
        useCandidateCardAccess({
          candidateId: ID,
          grants,
          readKeys: [queryKeys.candidate(ID)],
          clearLocal: () => {},
          refresh: () => {},
        }),
      {
        wrapper: ({ children }) =>
          createElement(QueryClientProvider, { client }, children),
      },
    );
    return { client, me, hook };
  }
  it('retains ordinary-navigation publication and disposes its subscription', () => {
    const { client, hook } = setup();
    const cache = client.getQueryCache();
    const original = cache.subscribe.bind(cache);
    const stopped = vi.fn();
    const subscribe = vi
      .spyOn(cache, 'subscribe')
      .mockImplementation((listener) => {
        const stop = original(listener);
        return () => {
          stop();
          stopped();
        };
      });
    const capture = hook.result.current.captureMutation(
      captureCandidateMutation,
    );
    hook.unmount();
    expect(capture.isCurrent()).toBe(false);
    expect(capture.canPublish()).toBe(true);
    expect(subscribe).toHaveBeenCalledTimes(1);
    capture.dispose();
    capture.dispose();
    expect(stopped).toHaveBeenCalledTimes(1);
    expect(capture.canPublish()).toBe(false);
    client.clear();
  });
  it.each([
    'actor',
    'grants',
    'missing',
    'invalid',
    'error',
    'read',
    'mfa',
    'session',
  ])('retires permanently after unmount on %s', (kind) => {
    const { client, me, hook } = setup();
    const capture = hook.result.current.captureMutation(
      captureCandidateMutation,
    );
    hook.unmount();
    if (kind === 'actor')
      client.setQueryData(queryKeys.me(), {
        ...me,
        user: { ...me.user, id: OTHER },
      });
    if (kind === 'grants')
      client.setQueryData(queryKeys.me(), { ...me, grants: [] });
    if (kind === 'missing') client.removeQueries({ queryKey: queryKeys.me() });
    if (kind === 'invalid') client.setQueryData(queryKeys.me(), { user: {} });
    if (kind === 'error')
      client
        .getQueryCache()
        .find({ queryKey: queryKeys.me() })
        ?.setState({ status: 'error', error: new Error('offline') });
    if (['read', 'mfa', 'session'].includes(kind)) {
      client.setQueryData(queryKeys.candidate(ID), card);
      client
        .getQueryCache()
        .find({ queryKey: queryKeys.candidate(ID) })
        ?.setState({
          status: 'error',
          error: new ApiError(
            kind === 'session' ? 401 : 403,
            kind === 'mfa'
              ? 'MFA_REQUIRED'
              : kind === 'session'
                ? 'SESSION_EXPIRED'
                : 'FORBIDDEN',
          ),
        });
    }
    client.setQueryData(queryKeys.me(), me);
    client.setQueryData(queryKeys.candidate(ID), card);
    expect(capture.canPublish()).toBe(false);
    capture.dispose();
    client.clear();
  });
  it.each(['actor', 'grants', 'unmount', 'live'])(
    'gates the actual schema await with canonical %s authority',
    async (kind) => {
      const { client, me, hook } = setup();
      const capture = hook.result.current.captureMutation(
        captureCandidateMutation,
      );
      const fetcher = vi
        .fn<typeof fetch>()
        .mockResolvedValue(Response.json(card));
      vi.stubGlobal('fetch', fetcher);
      try {
        const request = formerEmployeeRequest(
          ID,
          { method: 'PUT', body: { expectedVersion: 1, leftOn: '2026-10-01' } },
          capture.isCurrent,
        );
        act(() => {
          if (kind === 'actor')
            client.setQueryData(queryKeys.me(), {
              ...me,
              user: { ...me.user, id: OTHER },
            });
          if (kind === 'grants')
            client.setQueryData(queryKeys.me(), { ...me, grants: [] });
          if (kind === 'unmount') hook.unmount();
        });
        if (kind === 'live') await expect(request).resolves.toEqual(card);
        else
          await expect(request).rejects.toMatchObject({ name: 'AbortError' });
        expect(fetcher).toHaveBeenCalledTimes(kind === 'live' ? 1 : 0);
      } finally {
        capture.dispose();
        hook.unmount();
        client.clear();
        vi.unstubAllGlobals();
      }
    },
  );
  it('fails closed when canonical me is unknown at capture', () => {
    const { client, hook } = setup();
    act(() => client.removeQueries({ queryKey: queryKeys.me() }));
    const capture = hook.result.current.captureMutation(
      captureCandidateMutation,
    );
    expect(capture.canPublish()).toBe(false);
    capture.dispose();
    hook.unmount();
    client.clear();
  });
});
