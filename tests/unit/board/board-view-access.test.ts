import {
  QueryClient,
  QueryClientProvider,
  type QueryKey,
} from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as BoardQueries from '@/lib/queries/application-board';
import { BoardView } from '@/components/applications/board/board-view';
import { queryKeys } from '@/lib/query-keys';
import messages from '@/messages/uk.json';
import { boardOf, card, column, filters, ID, NAME } from './fixtures';

const router = { refresh: vi.fn() };
const params = new URLSearchParams();
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  useSearchParams: () => params,
}));

const detail = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock('@/lib/queries/application-board', async (original) => ({
  ...(await original<typeof BoardQueries>()),
  applicationDetailQuery: (id: string) => ({
    queryKey: ['application', id],
    queryFn: detail.load,
  }),
}));
vi.mock('@/components/applications/pipeline-dialog', async () => {
  const react = await import('react');
  return {
    default: ({ candidate }: { candidate: { fullName: string } }) =>
      react.createElement('div', { role: 'dialog' }, candidate.fullName),
  };
});

const key: QueryKey = queryKeys.applicationBoard(filters);
const otherKey: QueryKey = queryKeys.applicationBoard({
  ...filters,
  mine: true,
});
const ACTOR = '0b0f7c1a-2a53-4c55-9d7e-0c6a1f2b3c4d';
const pipeline = messages.applications.pipeline;
const list = messages.candidates.list;

type Grants = Parameters<typeof BoardView>[0]['grants'];
const grant = (permission: string) =>
  ({
    permission,
    scope: 'GLOBAL',
    stage: null,
    verticalIds: null,
  }) as Grants[number];
const grants: Grants = [grant('application.read')];

const board = boardOf(
  column('NEW', [card(1, 'NEW')], 'two'),
  column('SUBMITTED_TO_TL', [
    card(2, 'SUBMITTED_TO_TL', {
      isOwner: false,
      tlDecision: 'PENDING',
      actions: [
        { action: 'TL_ACCEPT', to: 'SUBMITTED_TO_TL', onBehalf: false },
        { action: 'TL_DECLINE', to: 'REJECTED', onBehalf: false },
      ],
    }),
  ]),
);

function tree(client: QueryClient, actorId: string, granted: Grants) {
  return createElement(
    QueryClientProvider,
    { client },
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages,
      children: createElement(BoardView, {
        actorId,
        grants: granted,
        verticals: [{ id: ID, name: 'Гемблінг' }],
        defaultVerticalId: ID,
        viewSwitch: null,
      }),
    }),
  );
}

function show(client = new QueryClient(), actorId = ID) {
  client.setQueryData(key, board, { updatedAt: Date.now() });
  const view = render(tree(client, actorId, grants));
  return {
    client,
    unmount: view.unmount,
    rerender: (actor: string, granted: Grants = grants) =>
      view.rerender(tree(client, actor, granted)),
  };
}

const answer = (status: number, code: string) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify({ code }), { status })),
    ),
  );
const refetch = (client: QueryClient) =>
  client.refetchQueries({ queryKey: key }).catch(() => undefined);
const cached = (client: QueryClient) => client.getQueryData(key);
const names = () => document.body.textContent?.includes(NAME);
const accept = () =>
  screen.getByRole('button', { name: new RegExp(pipeline.actions.accept) });

beforeEach(() => {
  router.refresh.mockClear();
  detail.load.mockReset();
  Element.prototype.scrollIntoView = vi.fn();
  answer(500, 'INTERNAL');
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('board access [D138, UI-01]', () => {
  it.each([
    [404, 'NOT_FOUND'],
    [403, 'FORBIDDEN'],
    [403, 'MFA_REQUIRED'],
  ])(
    'removes every loaded name after a %i %s refetch',
    async (status, code) => {
      const { client } = show();
      expect(names()).toBe(true);
      answer(status, code);
      await refetch(client);
      await waitFor(() => expect(names()).toBe(false));
      expect(screen.queryByRole('tablist')).toBeNull();
      expect(document.body.textContent).toContain(
        messages.errors.notFoundTitle,
      );
      expect(cached(client)).toBeUndefined();
      expect(router.refresh).toHaveBeenCalledTimes(1);
    },
  );

  it('shows a skeleton and no names after a lost session', async () => {
    const { client } = show();
    answer(401, 'UNAUTHENTICATED');
    await refetch(client);
    await waitFor(() => expect(names()).toBe(false));
    expect(screen.queryByText(messages.errors.notFoundTitle)).toBeNull();
    expect(cached(client)).toBeUndefined();
  });

  it('closes when a next page is denied', async () => {
    const { client } = show();
    answer(404, 'NOT_FOUND');
    fireEvent.click(screen.getByRole('button', { name: list.loadMore }));
    await waitFor(() => expect(names()).toBe(false));
    expect(cached(client)).toBeUndefined();
  });

  it('removes an open dialog when access is withdrawn', async () => {
    detail.load.mockResolvedValue({
      id: card(2, 'NEW').id,
      candidateId: ID,
      version: 1,
      actions: [{ action: 'TL_ACCEPT' }],
    });
    const { client } = show();
    fireEvent.click(accept());
    await screen.findByRole('dialog');
    answer(403, 'FORBIDDEN');
    await refetch(client);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(names()).toBe(false);
  });

  it('marks the decision buttons pending while the dialog loads', () => {
    detail.load.mockReturnValue(new Promise(() => undefined));
    show();
    fireEvent.click(accept());
    expect(accept().getAttribute('aria-disabled')).toBe('true');
    expect(accept().querySelector('.animate-spin')).not.toBeNull();
    expect(
      screen
        .getByRole('button', { name: pipeline.actions.decline })
        .getAttribute('aria-disabled'),
    ).toBe('true');
  });

  it('keeps the cards with a stale banner after a server error', async () => {
    const { client } = show();
    answer(429, 'RATE_LIMITED');
    await refetch(client);
    await screen.findByRole('alert');
    expect(names()).toBe(true);
  });

  it.each([
    ['actor', ACTOR, grants],
    ['grant', ID, [...grants, grant('candidate.create')]],
  ])('closes when the %s changes', async (_, actor, granted) => {
    const { client, rerender } = show();
    rerender(actor, granted);
    await waitFor(() => expect(cached(client)).toBeUndefined());
    expect(names()).toBe(false);
  });

  it('drops cached filters when the actor changed while unmounted', () => {
    const client = new QueryClient();
    const first = show(client);
    client.setQueryData(otherKey, board);
    first.unmount();
    render(tree(client, ACTOR, grants));
    expect(client.getQueryData(otherKey)).toBeUndefined();
    expect(names()).toBe(false);
  });
});
