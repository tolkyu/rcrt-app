import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CandidatePolygraph from '@/components/candidates/polygraph/candidate-polygraph';
import {
  candidatePolygraphQuery,
  candidatePolygraphPlanningQuery,
} from '@/lib/queries/candidate-polygraph';
import { queryKeys } from '@/lib/query-keys';
import type { PolygraphRead } from '@/lib/schemas/polygraph-read';
import messages from '@/messages/uk.json';

const id = '11111111-1111-4111-8111-111111111111';
const actor = '22222222-2222-4222-8222-222222222222';
const copy = messages.applications.polygraph;
const neutral = {
  state: 'UNASSIGNED' as const,
  scheduledAt: null,
  hrName: null,
  city: null,
  address: null,
  directions: null,
};
const read: PolygraphRead = { latest: neutral, actions: [] };
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status });
const assigned: PolygraphRead = {
  latest: { ...neutral, state: 'ASSIGNED', hrName: 'HR' },
  actions: [],
};
const application = {
  id,
  candidateId: id,
  vacancyId: id,
  verticalId: id,
  positionId: null,
  stage: 'POLYGRAPH',
  ownerId: actor,
  sourcerId: actor,
  sourceType: 'DIRECT',
  version: 4,
  stageEnteredAt: '2026-12-27T09:00:00.000Z',
  createdAt: '2026-12-27T09:00:00.000Z',
};
const takeButton = () => screen.getAllByRole('button', { name: copy.take })[0]!;
const readyToTake = () =>
  waitFor(() => expect(takeButton().hasAttribute('disabled')).toBe(false));

function mount(data: PolygraphRead = read) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(queryKeys.me(), { user: { id: actor } });
  client.setQueryData(candidatePolygraphPlanningQuery(id, id).queryKey, data);
  const current = vi.fn(() => true);
  const request = vi.fn<
    (path: RequestInfo | URL, init?: RequestInit) => Promise<Response>
  >(() => Promise.resolve(json(data)));
  vi.stubGlobal('fetch', request);
  const props = {
    candidateId: id,
    applicationId: id,
    vacancyId: id,
    candidateName: 'Кандидат',
    version: 3,
    access: {
      state: { kind: 'readable' as const },
      enabled: current,
      capture: () => ({ isCurrent: current }),
    },
  };
  const tree = () =>
    createElement(QueryClientProvider, {
      client,
      children: createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages,
        children: createElement(CandidatePolygraph, props),
      }),
    });
  const result = render(tree());
  return {
    client,
    props,
    request,
    current,
    rerender: () => result.rerender(tree()),
  };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('candidate polygraph panel [POLY-01, POLY-02, D244, D258]', () => {
  it('reuses the parent planning projection without another full GET on block mount', async () => {
    const view = mount(assigned);
    expect(
      await screen.findByRole('region', { name: copy.title }),
    ).toBeTruthy();
    expect(screen.getByText('HR-менеджер: HR')).toBeTruthy();
    expect(view.request).not.toHaveBeenCalled();
    expect(
      view.client
        .getQueryCache()
        .findAll({ queryKey: ['candidate', id, 'polygraph', id] }),
    ).toHaveLength(1);
    expect(
      view.client.getQueryData(candidatePolygraphQuery(id, id).queryKey),
    ).toBeUndefined();
  });
  it.each(['PASSED', 'FAILED', 'NOT_CONFIRMED'] as const)(
    'shows only the authorized decision label %s',
    async (result) => {
      mount({
        latest: {
          ...neutral,
          state: 'DECIDED',
          result,
          reviewComment: 'secret review',
        },
        actions: [],
      });
      expect(await screen.findByText(copy.decisions[result])).toBeTruthy();
      expect(screen.queryByText(/secret/)).toBeNull();
    },
  );
  it('shows Kyiv time and place without protected payload fields or unimplemented controls', async () => {
    mount({
      latest: {
        ...neutral,
        state: 'SCHEDULED',
        scheduledAt: '2027-01-14T09:00:00.000Z',
        city: 'Київ',
        address: 'вул. Тестова, 1',
        hrName: 'Ірина',
        reviewComment: 'secret review',
        noShowComment: 'secret absence',
        revisions: [],
        directions: 'Вхід праворуч',
      },
      actions: ['ASSIGN', 'SCHEDULE'],
    });
    expect(
      await screen.findByRole('region', { name: copy.title }),
    ).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain(
      '14.01.2027, 11:00',
    );
    expect(screen.getByText('Київ, вул. Тестова, 1')).toBeTruthy();
    expect(screen.getByText('HR-менеджер: Ірина')).toBeTruthy();
    expect(screen.queryByText(/secret/)).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('uses the neutral returned-state projection and omits absent latest data', async () => {
    const view = mount({
      latest: { ...neutral, state: 'AWAITING_RESULT' },
      actions: [],
    });
    expect(await screen.findByText(copy.states.AWAITING_RESULT)).toBeTruthy();
    expect(screen.queryByText(copy.states.RETURNED)).toBeNull();
    view.client.setQueryData(candidatePolygraphPlanningQuery(id, id).queryKey, {
      latest: null,
      actions: [],
    });
    await waitFor(() => expect(screen.queryByRole('region')).toBeNull());
  });

  it('takes only with the server action, current actor, version and idempotency key', async () => {
    const view = mount({ latest: neutral, actions: ['TAKE'] });
    await waitFor(() =>
      expect(
        screen
          .getAllByRole('button', { name: copy.take })[0]
          ?.hasAttribute('disabled'),
      ).toBe(false),
    );
    view.request.mockImplementation(() => new Promise(() => undefined));
    fireEvent.click(screen.getAllByRole('button', { name: copy.take })[0]!);
    await waitFor(() =>
      expect(view.request).toHaveBeenCalledWith(
        expect.stringContaining('/polygraph/assign'),
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ expectedVersion: 3, hrUserId: actor }),
          headers: expect.objectContaining({
            'Idempotency-Key': expect.any(String),
          }),
        }),
      ),
    );
    expect(
      screen
        .getAllByRole('button', { name: copy.taking })[0]
        ?.hasAttribute('disabled'),
    ).toBe(true);
    expect(
      view.request.mock.calls.filter(([path]) =>
        String(path).endsWith('/assign'),
      ),
    ).toHaveLength(1);
  });

  it('stops before assignment when card authority closes during schema loading', async () => {
    const view = mount({ latest: neutral, actions: ['TAKE'] });
    await waitFor(() =>
      expect(
        screen
          .getAllByRole('button', { name: copy.take })[0]
          ?.hasAttribute('disabled'),
      ).toBe(false),
    );
    fireEvent.click(screen.getAllByRole('button', { name: copy.take })[0]!);
    view.current.mockReturnValue(false);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(
      view.request.mock.calls.some(([path]) =>
        String(path).endsWith('/assign'),
      ),
    ).toBe(false);
  });

  it('refreshes application caches after a conflicting TAKE and removes the stale action', async () => {
    const view = mount({ latest: neutral, actions: ['TAKE'] });
    await readyToTake();
    const invalidate = vi.spyOn(view.client, 'invalidateQueries');
    view.request.mockImplementation((path, init) =>
      Promise.resolve(
        init?.method === 'POST'
          ? json({ code: 'STALE_STATE' }, 409)
          : json(assigned),
      ),
    );
    fireEvent.click(takeButton());
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      copy.stale,
    );
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: copy.take })).toBeNull(),
    );
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: queryKeys.candidate(id),
    });
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: queryKeys.vacancyApplicationsAll(id),
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.tasksMe() });
    expect(
      view.request.mock.calls.some(([path, init]) =>
        !init?.method || init.method === 'GET'
          ? String(path).endsWith('/polygraph?includePlanning=true')
          : false,
      ),
    ).toBe(true);
  });

  it('retries an uncertain network failure with the same assignment body and replay key', async () => {
    const view = mount({ latest: neutral, actions: ['TAKE'] });
    await readyToTake();
    let writes = 0;
    view.request.mockImplementation((_path, init) => {
      if (init?.method !== 'POST')
        return Promise.resolve(json({ latest: neutral, actions: ['TAKE'] }));
      writes += 1;
      return writes === 1
        ? Promise.reject(new TypeError('Network request failed'))
        : Promise.resolve(json(application));
    });
    fireEvent.click(takeButton());
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      copy.failed,
    );
    await readyToTake();
    fireEvent.click(takeButton());
    await waitFor(() => expect(writes).toBe(2));
    const posts = view.request.mock.calls.filter(
      ([, init]) => init?.method === 'POST',
    );
    expect(posts[1]?.[1]?.body).toBe(posts[0]?.[1]?.body);
    const firstHeaders = new Headers(posts[0]?.[1]?.headers);
    const secondHeaders = new Headers(posts[1]?.[1]?.headers);
    expect(firstHeaders.get('Idempotency-Key')).toBeTruthy();
    expect(secondHeaders.get('Idempotency-Key')).toBe(
      firstHeaders.get('Idempotency-Key'),
    );
  });

  it('focuses the status after successful TAKE', async () => {
    const view = mount({ latest: neutral, actions: ['TAKE'] });
    await readyToTake();
    view.request.mockImplementation((_path, init) =>
      Promise.resolve(json(init?.method === 'POST' ? application : assigned)),
    );
    fireEvent.click(takeButton());
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('status')),
    );
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: copy.take })).toBeNull(),
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('scopes its cancellable background read under the candidate cache root', async () => {
    const options = candidatePolygraphQuery(id, actor);
    expect(options.queryKey).toEqual(['candidate', id, 'polygraph', actor]);
  });
});
