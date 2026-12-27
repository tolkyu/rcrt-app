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
import { candidatePolygraphQuery } from '@/lib/queries/candidate-polygraph';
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

function mount(data: PolygraphRead = read) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(queryKeys.me(), { user: { id: actor } });
  client.setQueryData(queryKeys.candidatePolygraph(id, id), data);
  const current = vi.fn(() => true);
  const request = vi.fn<
    (path: RequestInfo | URL, init?: RequestInit) => Promise<Response>
  >(() => Promise.resolve(json(data)));
  vi.stubGlobal('fetch', request);
  const props = {
    candidateId: id,
    applicationId: id,
    vacancyId: id,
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
});

describe('candidate polygraph panel [POLY-01, POLY-02, D244, D258]', () => {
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
      actions: ['ASSIGN', 'SCHEDULE', 'RESULT'],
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
    view.client.setQueryData(queryKeys.candidatePolygraph(id, id), {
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

  it('scopes its cancellable background read under the candidate cache root', async () => {
    const options = candidatePolygraphQuery(id, actor);
    expect(options.queryKey).toEqual(['candidate', id, 'polygraph', actor]);
  });
});
