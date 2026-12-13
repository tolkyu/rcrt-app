import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, useMemo, useSyncExternalStore } from 'react';
import { renderToString } from 'react-dom/server.browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VacancyCandidates } from '@/components/vacancies/vacancy-candidates';
import { ACTIVE_APPLICATION_STAGES } from '@/lib/candidate-options';
import { queryKeys } from '@/lib/query-keys';
import type { Me } from '@/lib/schemas/me';
import { effectiveGrantSchema } from '@/lib/schemas/me';
import messages from '@/messages/uk.json';

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
const location = vi.hoisted(() => new Set<() => void>());
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  useSearchParams: () => {
    const search = useSyncExternalStore(
      (listener) => {
        location.add(listener);
        return () => location.delete(listener);
      },
      () => window.location.search,
      () => window.location.search,
    );
    return useMemo(() => new URLSearchParams(search), [search]);
  },
}));

const text = messages.vacancies.candidates;
const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const VACANCY = uuid(1);
const grant = (verticalId: string) =>
  effectiveGrantSchema.parse({
    permission: 'vacancy.read',
    scope: 'VERTICAL',
    stage: null,
    verticalIds: [verticalId],
  });
const GRANTS: Me['grants'] = [grant(uuid(2))];
const verifiedMe = (id = uuid(5), grants = GRANTS): Me => ({
  user: { id, email: 'viewer@demo', fullName: 'Viewer', timezone: 'UTC' },
  roles: [],
  mfaRequired: false,
  grants,
});
const row = (n: number, name: string) => ({
  id: uuid(100 + n),
  candidate: { id: uuid(200 + n), number: String(n), fullName: name },
  stage: 'NEW',
  owner: { id: uuid(3), fullName: 'Відповідальний', isActive: true },
  lastActivityAt: '2026-12-06T09:00:00.000Z',
});
const counts = {
  stages: ACTIVE_APPLICATION_STAGES.map((stage, index) => ({
    stage,
    count: index === 0 ? 2 : 0,
  })),
  closed: 1,
};

type Reply = Response | Promise<Response>;
let replies: (path: string, search: URLSearchParams) => Reply;
const fetchMock = vi.fn<typeof fetch>();
const respond = (path: string, search: URLSearchParams): Reply => {
  if (path.endsWith('/stage-counts')) return Response.json(counts);
  if (search.get('state') === 'closed')
    return Response.json({
      items: [row(9, 'Закритий Кандидат')],
      nextCursor: null,
    });
  return search.get('cursor')
    ? Response.json({
        items: [row(2, 'Другий Кандидат')],
        nextCursor: null,
      })
    : Response.json({
        items: [row(1, 'Перший Кандидат')],
        nextCursor: 'next',
      });
};
const problem = (status: number, code = 'NOT_FOUND') =>
  Response.json({ code }, { status });
const applicationCalls = () =>
  fetchMock.mock.calls.filter(([input]) =>
    String(input).includes('/applications?'),
  ).length;

let client: QueryClient;
beforeEach(() => {
  window.history.replaceState(null, '', `/vacancies/${VACANCY}`);
  const replace = window.history.replaceState.bind(window.history);
  vi.spyOn(window.history, 'replaceState').mockImplementation((...args) => {
    replace(...args);
    for (const listener of location) listener();
  });
  client = new QueryClient({
    defaultOptions: { queries: { retryDelay: 0 } },
  });
  replies = respond;
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (input) => {
    const url = new URL(String(input), 'http://localhost');
    return replies(url.pathname, url.searchParams);
  });
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: true,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  router.refresh.mockReset();
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const tree = (grants: Me['grants']) =>
  createElement(QueryClientProvider, {
    client,
    children: createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages,
      children: createElement(VacancyCandidates, { id: VACANCY, grants }),
    }),
  });
const mount = () => render(tree(GRANTS));
const tab = (name: string) =>
  screen.getByRole('radio', { name: new RegExp(`^${name}`) });
const gone = () => {
  expect(screen.queryByText('Перший Кандидат')).toBeNull();
  expect(screen.queryByRole('list', { name: text.funnelLabel })).toBeNull();
  expect(screen.queryByRole('radio')).toBeNull();
};

describe('candidates on the vacancy card', () => {
  it.each(['actor', 'grants'])(
    'closes permanently when verified %s changes without new server props',
    async (change) => {
      client.setQueryData(queryKeys.me(), verifiedMe());
      const view = mount();
      await screen.findByText('Перший Кандидат');
      await act(async () => {
        client.setQueryData(
          queryKeys.me(),
          change === 'actor'
            ? verifiedMe(uuid(6))
            : verifiedMe(uuid(5), [grant(uuid(4))]),
        );
      });
      expect(screen.getByText(text.unavailable)).toBeTruthy();
      gone();
      view.unmount();
      await act(async () => {
        client.setQueryData(queryKeys.me(), verifiedMe());
      });
      mount();
      expect(screen.getByText(text.unavailable)).toBeTruthy();
      gone();
      await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
    },
  );

  it('suppresses a non-aborting late page after the verified actor changes', async () => {
    client.setQueryData(queryKeys.me(), verifiedMe());
    let release: (response: Response) => void = () => undefined;
    mount();
    await screen.findByText('Перший Кандидат');
    replies = (path, search) =>
      search.get('cursor')
        ? new Promise<Response>((resolve) => {
            release = resolve;
          })
        : respond(path, search);
    fireEvent.click(screen.getByRole('button', { name: text.loadMore }));
    await waitFor(() => expect(applicationCalls()).toBe(2));
    await act(async () => {
      client.setQueryData(queryKeys.me(), verifiedMe(uuid(6)));
      release(
        Response.json({
          items: [row(2, 'Late private row')],
          nextCursor: null,
        }),
      );
    });
    expect(screen.getByText(text.unavailable)).toBeTruthy();
    expect(screen.queryByText('Late private row')).toBeNull();
    gone();
  });

  it('keeps equal verified grants readable without another application request', async () => {
    client.setQueryData(queryKeys.me(), verifiedMe());
    mount();
    await screen.findByText('Перший Кандидат');
    const before = applicationCalls();
    await act(async () => {
      client.setQueryData(queryKeys.me(), verifiedMe());
    });
    expect(screen.getByText('Перший Кандидат')).toBeTruthy();
    expect(applicationCalls()).toBe(before);
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it('shows counts and rows, then appends the next page', async () => {
    mount();
    await screen.findByText('Перший Кандидат');
    await waitFor(() =>
      expect(tab(text.tabActive).textContent).toContain('· 2'),
    );
    expect(tab(text.tabClosed).textContent).toContain('· 1');
    fireEvent.click(screen.getByRole('button', { name: text.loadMore }));
    await screen.findByText('Другий Кандидат');
    expect(screen.getByText('Перший Кандидат')).toBeTruthy();
    expect(screen.queryByRole('button', { name: text.loadMore })).toBeNull();
  });

  it('renders the seeded first page in server HTML without reading again', () => {
    client.setQueryData(queryKeys.vacancyStageCounts(VACANCY), counts);
    client.setQueryData(queryKeys.vacancyApplications(VACANCY, 'active'), {
      pages: [{ items: [row(1, 'Перший Кандидат')], nextCursor: null }],
      pageParams: [null],
    });
    const html = renderToString(tree(GRANTS));
    expect(html).toContain('Перший Кандидат');
    expect(html).toContain(messages.candidates.stages.NEW);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps the tab in the URL and starts it from the first page', async () => {
    mount();
    await screen.findByText('Перший Кандидат');
    fireEvent.click(tab(text.tabClosed));
    await screen.findByText('Закритий Кандидат');
    expect(window.location.search).toBe('?applications=closed');
    expect(screen.queryByText('Перший Кандидат')).toBeNull();
    fireEvent.click(tab(text.tabActive));
    await screen.findByText('Перший Кандидат');
    expect(window.location.search).toBe('');
  });

  it('shows the empty state of each tab', async () => {
    replies = (path, search) =>
      path.endsWith('/stage-counts')
        ? respond(path, search)
        : Response.json({ items: [], nextCursor: null });
    mount();
    await screen.findByText(text.emptyActive);
    fireEvent.click(tab(text.tabClosed));
    await screen.findByText(text.emptyClosed);
  });

  it('offers a retry for a failing list and for failing counts', async () => {
    let broken = true;
    replies = (path, search) =>
      broken ? problem(500, 'INTERNAL') : respond(path, search);
    mount();
    await screen.findByText(text.funnelRetry);
    await waitFor(() =>
      expect(
        screen.getAllByRole('button', { name: messages.common.retry }),
      ).toHaveLength(2),
    );
    broken = false;
    for (const button of screen.getAllByRole('button', {
      name: messages.common.retry,
    }))
      fireEvent.click(button);
    await screen.findByText('Перший Кандидат');
    await screen.findByRole('list', { name: text.funnelLabel });
  });

  it('keeps the loaded rows and retries only the next page when it fails', async () => {
    let broken = true;
    replies = (path, search) =>
      broken && search.get('cursor')
        ? problem(500, 'INTERNAL')
        : respond(path, search);
    mount();
    await screen.findByText('Перший Кандидат');
    fireEvent.click(screen.getByRole('button', { name: text.loadMore }));
    const retry = await screen.findByRole('button', {
      name: messages.common.retry,
    });
    expect(screen.getByText('Перший Кандидат')).toBeTruthy();
    broken = false;
    fireEvent.click(retry);
    await screen.findByText('Другий Кандидат');
  });

  it.each([
    [404, 'NOT_FOUND'],
    [403, 'FORBIDDEN'],
    [401, 'MFA_REQUIRED'],
  ])(
    'drops counts and rows at once when a read is refused with %i %s',
    async (status, code) => {
      mount();
      await screen.findByText('Перший Кандидат');
      replies = (path, search) =>
        path.endsWith('/stage-counts')
          ? respond(path, search)
          : problem(status, code);
      fireEvent.click(screen.getByRole('button', { name: text.loadMore }));
      await screen.findByText(text.unavailable);
      gone();
      expect(
        client
          .getQueryCache()
          .findAll({
            queryKey: queryKeys.vacancyApplicationsAll(VACANCY),
          })
          .every((query) => query.state.data === undefined),
      ).toBe(true);
    },
  );

  it('drops results on a grant change and never repaints a late answer', async () => {
    let release: (response: Response) => void = () => undefined;
    const view = mount();
    await screen.findByText('Перший Кандидат');
    replies = (path, search) =>
      search.get('cursor')
        ? new Promise<Response>((resolve) => {
            release = resolve;
          })
        : respond(path, search);
    fireEvent.click(screen.getByRole('button', { name: text.loadMore }));
    await waitFor(() => expect(applicationCalls()).toBe(2));
    view.rerender(tree([grant(uuid(4))]));
    gone();
    expect(screen.getByText(text.unavailable)).toBeTruthy();
    await act(async () => {
      release(
        Response.json({
          items: [row(2, 'Другий Кандидат')],
          nextCursor: null,
        }),
      );
      await Promise.resolve();
    });
    expect(screen.queryByText('Другий Кандидат')).toBeNull();
    gone();
    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
  });
});
