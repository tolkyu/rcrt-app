import { dehydrate, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, StrictMode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GlobalSearch } from '@/components/search/global-search';
import { makeQueryClient } from '@/lib/query-client';
import { meQuery } from '@/lib/queries/me';
import { queryKeys } from '@/lib/query-keys';
import type { Me } from '@/lib/schemas/me';
import messages from '@/messages/uk.json';

const { refresh, push } = vi.hoisted(() => ({
  refresh: vi.fn(),
  push: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh, push }),
  usePathname: () => '/profile',
}));
const ID = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';
const CONTACT = 'synthetic@example.test';
const PRIVATE = 'Synthetic private result';
const grants: Me['grants'] = [
  'candidate.read',
  'candidate.contacts.read',
  'vacancy.read',
].map((permission) => ({
  permission,
  scope: 'VERTICAL',
  stage: null,
  verticalIds: [ID, OTHER],
}));
const me: Me = {
  user: {
    id: ID,
    email: 'viewer@fixture.test',
    fullName: 'Viewer',
    timezone: 'Europe/Kyiv',
  },
  roles: [],
  mfaRequired: false,
  grants,
};
const result = (name = PRIVATE) => ({
  candidates: [
    { id: ID, fullName: name, currentTitle: null, currentCompany: null },
  ],
  vacancies: [],
});
const text = messages.shell.search;
const reload = vi.fn();
let client: ReturnType<typeof makeQueryClient>;
let status = 200;
let code = 'NOT_FOUND';
let meStatus = 200;
let meCode = 'UNAUTHENTICATED';
let held: Promise<Response> | null;
const requests: { url: string; init?: RequestInit }[] = [];
const own = () =>
  client.getQueryCache().findAll({ queryKey: ['global-search'] });
const tree = (current = grants) =>
  createElement(NextIntlClientProvider, {
    locale: 'uk',
    timeZone: 'Europe/Kyiv',
    messages,
    children: createElement(QueryClientProvider, {
      client,
      children: createElement(GlobalSearch, { grants: current }),
    }),
  });
const open = async () => {
  fireEvent.click(screen.getAllByRole('button', { name: text.open })[0]!);
  await screen.findByRole('combobox');
};
const search = async (value = CONTACT) => {
  fireEvent.change(screen.getByRole('combobox'), { target: { value } });
  await screen.findByRole('option', { name: PRIVATE });
};
const refetch = () =>
  client.refetchQueries({ queryKey: ['global-search'], type: 'active' });
const deferred = () => {
  let resolve: (value: Response) => void = () => undefined;
  const promise = new Promise<Response>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

beforeEach(() => {
  vi.clearAllMocks();
  status = 200;
  code = 'NOT_FOUND';
  meStatus = 200;
  held = null;
  requests.length = 0;
  window.history.replaceState(null, '', '/profile');
  window.sessionStorage.clear();
  window.localStorage.clear();
  client = makeQueryClient({
    href: () => window.location.href,
    storage: () => window.sessionStorage,
    replace: reload,
  });
  client.setQueryData(queryKeys.me(), me);
  HTMLElement.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const target = String(url);
      requests.push({ url: target, init });
      if (target.endsWith('/me'))
        return Response.json(meStatus === 200 ? me : { code: meCode }, {
          status: meStatus,
        });
      if (status === 0) throw new TypeError('Network request failed');
      return (
        held ?? Response.json(status === 200 ? result() : { code }, { status })
      );
    }),
  );
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
});

it.each([
  [403, 'FORBIDDEN'],
  [404, 'NOT_FOUND'],
  [401, 'MFA_REQUIRED'],
  [401, 'UNAUTHENTICATED'],
])(
  'scrubs a retained success on %i %s without the candidate page gate',
  async (nextStatus, nextCode) => {
    render(tree());
    await open();
    await search();
    client.setQueryData(['global-search', 'inactive'], result());
    client.setQueryData(['foreign'], 'kept');
    status = Number(nextStatus);
    code = String(nextCode);
    await act(refetch);
    await waitFor(() => expect(screen.queryByRole('combobox')).toBeNull());
    expect(screen.queryByText(PRIVATE)).toBeNull();
    expect(own()).toHaveLength(0);
    expect(client.getQueryData(['foreign'])).toBe(
      code === 'UNAUTHENTICATED' ? undefined : 'kept',
    );
    expect(reload).toHaveBeenCalledTimes(code === 'UNAUTHENTICATED' ? 1 : 0);
    expect(refresh).toHaveBeenCalledTimes(code === 'UNAUTHENTICATED' ? 0 : 1);
    if (code !== 'UNAUTHENTICATED') {
      status = 200;
      await open();
      expect(screen.getByRole('combobox').getAttribute('value')).toBe('');
    }
  },
);

it('masks before paint and recovers a fresh generation after verified scope props shrink with both read grants still present', async () => {
  const view = render(tree());
  await open();
  await search();
  const smaller = grants.map((g) => ({ ...g, verticalIds: [ID] }));
  view.rerender(tree(smaller));
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(screen.queryByText(PRIVATE)).toBeNull();
  expect(own()).toHaveLength(0);
  await open();
  expect(screen.getByRole('combobox').getAttribute('value')).toBe('');
  await search();
  expect(refresh).not.toHaveBeenCalled();
});

it('reacts to verified me grant shrink while server props and actor/session remain the same', async () => {
  render(tree());
  await open();
  await search();
  act(() =>
    client.setQueryData(queryKeys.me(), {
      ...me,
      grants: grants.filter((g) => g.permission !== 'candidate.contacts.read'),
    }),
  );
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(own()).toHaveLength(0);
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  await open();
  expect(screen.getByRole('combobox').getAttribute('value')).toBe('');
});

it.each([
  [404, 'NOT_FOUND'],
  [401, 'MFA_REQUIRED'],
  [401, 'UNAUTHENTICATED'],
])('cooperates with me denial %i %s', async (nextStatus, nextCode) => {
  render(tree());
  await open();
  await search();
  meStatus = Number(nextStatus);
  meCode = String(nextCode);
  await act(async () => {
    await client
      .fetchQuery({ ...meQuery(), staleTime: 0, retry: false })
      .catch(() => undefined);
  });
  await waitFor(() => expect(screen.queryByRole('combobox')).toBeNull());
  expect(own()).toHaveLength(0);
  expect(reload).toHaveBeenCalledTimes(meCode === 'UNAUTHENTICATED' ? 1 : 0);
  expect(refresh).toHaveBeenCalledTimes(meCode === 'UNAUTHENTICATED' ? 0 : 1);
});

it.each(['close', 'scope', 'unmount'])(
  'rejects a non-aborting late result after %s and invalidates old callbacks',
  async (action) => {
    const view = render(tree());
    await open();
    await search();
    const oldOption = screen.getByRole('option');
    const pending = deferred();
    held = pending.promise;
    let request: Promise<void>;
    act(() => {
      request = refetch();
    });
    await waitFor(() =>
      expect(requests.filter((r) => r.url.endsWith('/search'))).toHaveLength(2),
    );
    const call = requests.at(-1);
    if (action === 'close')
      fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' });
    else if (action === 'scope')
      view.rerender(tree(grants.map((g) => ({ ...g, verticalIds: [ID] }))));
    else view.unmount();
    expect(call?.init?.signal?.aborted).toBe(true);
    await act(async () => {
      pending.resolve(Response.json(result('Late private result')));
      await request;
    });
    fireEvent.click(oldOption);
    expect(push).not.toHaveBeenCalled();
    expect(own()).toHaveLength(0);
    expect(screen.queryByText('Late private result')).toBeNull();
    if (action !== 'unmount') {
      held = null;
      await open();
      expect(screen.getByRole('combobox').getAttribute('value')).toBe('');
    }
  },
);

it('changes query generations without retaining older results or putting raw text outside a POST body', async () => {
  render(tree());
  await open();
  await search();
  const old = own()[0];
  const pending = deferred();
  held = pending.promise;
  let previous: Promise<void>;
  act(() => {
    previous = refetch();
  });
  await waitFor(() =>
    expect(requests.filter((r) => r.url.endsWith('/search'))).toHaveLength(2),
  );
  held = null;
  fireEvent.change(screen.getByRole('combobox'), {
    target: { value: 'different@example.test' },
  });
  await waitFor(() =>
    expect(requests.filter((r) => r.url.endsWith('/search'))).toHaveLength(3),
  );
  await screen.findByRole('option', { name: PRIVATE });
  expect(own().every((q) => q !== old)).toBe(true);
  await act(async () => {
    pending.resolve(Response.json(result('Late old-query result')));
    await previous;
  });
  expect(screen.queryByText('Late old-query result')).toBeNull();
  expect(screen.getByRole('option', { name: PRIVATE })).toBeTruthy();
  for (const r of requests) {
    expect(r.url).not.toContain('@');
    expect(r.init?.method).toBe('POST');
  }
  expect(JSON.stringify(own().map((q) => q.queryKey))).not.toContain('@');
  expect(JSON.stringify(dehydrate(client))).not.toContain(CONTACT);
  expect(window.location.href).not.toContain('@');
  expect(window.sessionStorage.length + window.localStorage.length).toBe(0);
});

it.each([0, 429, 500])(
  'preserves ordinary %i feedback and retry',
  async (transient) => {
    render(tree());
    await open();
    status = transient;
    code = 'RATE_LIMITED';
    fireEvent.change(screen.getByRole('combobox'), {
      target: { value: CONTACT },
    });
    await screen.findByRole('alert');
    expect(screen.getByRole('combobox').getAttribute('value')).toBe(CONTACT);
    expect(refresh).not.toHaveBeenCalled();
    status = 200;
    fireEvent.click(screen.getByRole('button', { name: text.retry }));
    await screen.findByRole('option', { name: PRIVATE });
  },
);

it('supports the StrictMode cleanup and fresh activation lifecycle', async () => {
  render(createElement(StrictMode, null, tree()));
  await open();
  await search();
  fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' });
  expect(own()).toHaveLength(0);
  await open();
  expect(screen.getByRole('combobox').getAttribute('value')).toBe('');
  await search();
});

it('does not reopen a known me denial until a verified fresh me read succeeds', async () => {
  render(tree());
  await open();
  await search();
  meStatus = 404;
  await act(async () => {
    await client
      .fetchQuery({ ...meQuery(), staleTime: 0, retry: false })
      .catch(() => undefined);
  });
  fireEvent.click(screen.getAllByRole('button', { name: text.open })[0]!);
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(own()).toHaveLength(0);
  meStatus = 200;
  await act(async () => {
    await client.fetchQuery({ ...meQuery(), staleTime: 0, retry: false });
  });
  await open();
  expect(screen.getByRole('combobox').getAttribute('value')).toBe('');
  await search();
});

it.each([false, true])(
  'retires the old actor before RSC remount after a verified me success with identical grants, held=%s',
  async (holdResponse) => {
    render(tree());
    await open();
    await search();
    const option = screen.getByRole('option');
    const input = screen.getByRole('combobox');
    client.setQueryData(['global-search', 'inactive'], result());
    client.setQueryData(['foreign'], 'unrelated');
    const retiredQueries = own();
    const pending = deferred();
    let previous = Promise.resolve();
    if (holdResponse) {
      held = pending.promise;
      act(() => {
        previous = refetch();
      });
      await waitFor(() =>
        expect(requests.filter((r) => r.url.endsWith('/search'))).toHaveLength(
          2,
        ),
      );
    }
    vi.mocked(fetch).mockImplementationOnce(async () =>
      Response.json({ ...me, user: { ...me.user, id: OTHER } }),
    );
    await act(async () => {
      await client.fetchQuery({ ...meQuery(), staleTime: 0, retry: false });
    });
    expect(client.getQueryData<Me>(queryKeys.me())?.user.id).toBe(OTHER);
    expect(client.getQueryData<Me>(queryKeys.me())?.grants).toEqual(grants);
    const observed = {
      rawInput: screen.queryByRole('combobox')?.getAttribute('value') ?? null,
      privateVisible: screen.queryByText(PRIVATE) !== null,
      queryCount: own().length,
      inputConnected: input.isConnected,
    };
    fireEvent.click(option);
    expect.soft(observed.rawInput).toBeNull();
    expect.soft(observed.privateVisible).toBe(false);
    expect.soft(observed.queryCount).toBe(0);
    expect.soft(push).not.toHaveBeenCalled();
    expect.soft(observed.inputConnected).toBe(false);
    expect
      .soft(retiredQueries.every((query) => query.state.data === undefined))
      .toBe(true);
    if (holdResponse) {
      expect(
        requests.filter((r) => r.url.endsWith('/search')).at(-1)?.init?.signal
          ?.aborted,
      ).toBe(true);
      await act(async () => {
        pending.resolve(Response.json(result('Late previous actor')));
        await previous;
      });
      expect.soft(screen.queryByText('Late previous actor')).toBeNull();
      expect.soft(own()).toHaveLength(0);
    }
    expect(client.getQueryData(['foreign'])).toBe('unrelated');
    expect(reload).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledTimes(1);
    held = null;
    await open();
    expect(screen.getByRole('combobox').getAttribute('value')).toBe('');
    vi.mocked(fetch).mockImplementationOnce(async () =>
      Response.json(result('New actor result')),
    );
    fireEvent.change(screen.getByRole('combobox'), {
      target: { value: 'new.actor@fixture.test' },
    });
    await screen.findByRole('option', { name: 'New actor result' });
    expect(screen.queryByText(PRIVATE)).toBeNull();
  },
);
