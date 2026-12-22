import {
  QueryClient,
  QueryClientProvider,
  type QueryKey,
} from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardView } from '@/components/applications/board/board-view';
import { queryKeys } from '@/lib/query-keys';
import type { ApplicationBoard } from '@/lib/schemas/application-board';
import messages from '@/messages/uk.json';

const router = { refresh: vi.fn() };
const params = new URLSearchParams();
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  useSearchParams: () => params,
}));

const ID = '5b0f7c1a-2a53-4c55-9d7e-0c6a1f2b3c4d';
const NAME = 'Соломія Гриценко';
const key: QueryKey = queryKeys.applicationBoard({
  verticalId: ID,
  mine: false,
});
const board: ApplicationBoard = {
  columns: [
    {
      stage: 'NEW',
      count: 1,
      countCapped: false,
      nextCursor: null,
      items: [
        {
          id: ID,
          version: 1,
          stage: 'NEW',
          candidate: { id: ID, fullName: NAME, initials: 'СГ' },
          vacancy: { id: ID, number: '9', title: 'Медіабаєр' },
          owner: { id: ID, fullName: 'Олена Коваль' },
          stageEnteredAt: '2026-11-13T09:00:00.000Z',
          tlDecision: null,
          isOwner: true,
          teamLeadName: null,
          screeningAt: null,
          blocked: [],
          actions: [],
        },
      ],
    },
  ],
};
const grants = [
  {
    permission: 'application.read',
    scope: 'GLOBAL',
    stage: null,
    verticalIds: null,
  },
] as Parameters<typeof BoardView>[0]['grants'];

function show(actorId = ID) {
  const client = new QueryClient();
  client.setQueryData(key, board, { updatedAt: Date.now() });
  const tree = (actor: string) =>
    createElement(
      QueryClientProvider,
      { client },
      createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages,
        children: createElement(BoardView, {
          actorId: actor,
          grants,
          verticals: [{ id: ID, name: 'Гемблінг' }],
          defaultVerticalId: ID,
          viewSwitch: null,
        }),
      }),
    );
  const view = render(tree(actorId));
  return { client, rerender: (actor: string) => view.rerender(tree(actor)) };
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

beforeEach(() => {
  router.refresh.mockClear();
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
      expect(screen.getByRole('link', { name: new RegExp(NAME) })).toBeTruthy();
      answer(status, code);
      await refetch(client);
      await waitFor(() =>
        expect(document.body.textContent).not.toContain(NAME),
      );
      expect(screen.queryByRole('tablist')).toBeNull();
      expect(document.body.textContent).toContain(
        messages.errors.notFoundTitle,
      );
      expect(cached(client)).toBeUndefined();
      expect(router.refresh).toHaveBeenCalledTimes(1);
    },
  );

  it('keeps the cards with a stale banner after a server error', async () => {
    const { client } = show();
    answer(429, 'RATE_LIMITED');
    await refetch(client);
    await screen.findByRole('alert');
    expect(document.body.textContent).toContain(NAME);
  });

  it('closes when the actor changes', async () => {
    const { client, rerender } = show();
    rerender('0b0f7c1a-2a53-4c55-9d7e-0c6a1f2b3c4d');
    await waitFor(() => expect(cached(client)).toBeUndefined());
    expect(document.body.textContent).not.toContain(NAME);
  });
});
