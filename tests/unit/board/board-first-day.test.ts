import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useBoardActions } from '@/components/applications/board/use-board-actions';
import { findBoardCard } from '@/lib/application-board';
import { queryKeys } from '@/lib/query-keys';
import type { ApplicationBoard } from '@/lib/schemas/application-board';
import type { ProbationView } from '@/lib/schemas/probation';
import messages from '@/messages/uk.json';
import { boardOf, card, column, filters, ID } from './fixtures';

const detail = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock('@/lib/queries/application-board', () => ({
  applicationDetailQuery: (id: string) => ({
    queryKey: ['application', id],
    queryFn: detail.load,
  }),
}));
const toasts = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock('@/lib/toast', () => ({ toast: toasts }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/candidates',
  useSearchParams: () => new URLSearchParams(),
}));

const copy = messages.applications.probation;
const accepted = card(1, 'OFFER', { offerState: { state: 'ACCEPTED' } });
const view = (actions: ProbationView['actions']): ProbationView => ({
  applicationVersion: 1,
  plannedFirstDay: '2026-11-20',
  plannedDays: 60,
  acceptedOn: '2026-10-20',
  createdOn: '2026-10-01',
  probation: null,
  reason: null,
  comment: null,
  actions,
  placesTaken: false,
});

beforeEach(() => {
  detail.load.mockResolvedValue({
    id: accepted.id,
    candidateId: ID,
    version: 1,
    actions: [],
    vacancy: { id: ID },
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

function Harness() {
  const actions = useBoardActions(
    filters,
    () => undefined,
    () => undefined,
    false,
  );
  return createElement(
    'div',
    null,
    createElement(
      'button',
      {
        onClick: () =>
          void actions.open({
            kind: 'confirmFirstDay',
            card: accepted,
            ghost: true,
          }),
      },
      'open',
    ),
    actions.dialog,
  );
}

function mount(probation: ProbationView) {
  const sent: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'GET')
        return new Response(JSON.stringify(probation));
      sent.push(String(input));
      return new Response(
        JSON.stringify({
          id: ID,
          candidateId: ID,
          vacancyId: ID,
          verticalId: ID,
          positionId: null,
          stage: 'PROBATION',
          ownerId: ID,
          sourcerId: ID,
          sourceType: 'DIRECT',
          version: 2,
          stageEnteredAt: '2026-11-20T09:00:00.000Z',
          createdAt: '2026-11-20T09:00:00.000Z',
        }),
      );
    }),
  );
  const client = new QueryClient();
  const key = queryKeys.applicationBoard(filters);
  client.setQueryData(key, boardOf(column('OFFER', [accepted])));
  render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages,
      children: createElement(QueryClientProvider, {
        client,
        children: createElement(Harness),
      }),
    }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'open' }));
  return { client, key, sent };
}

it('opens the first-day dialog and moves the card after the save', async () => {
  const board = mount(
    view([
      {
        action: 'confirmFirstDay',
        disabledFrom: null,
        commentRequired: false,
      },
    ]),
  );
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(
    within(dialog).getByRole('button', {
      name: copy.actions.confirmFirstDay,
    }),
  );
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(board.sent).toEqual([`/api/v1/applications/${accepted.id}/first-day`]);
  const data = board.client.getQueryData<ApplicationBoard>(board.key);
  expect(findBoardCard(data, accepted.id)?.stage).toBe('PROBATION');
});

it('shows the existing refusal when the action is not listed', async () => {
  const board = mount(view([]));
  await waitFor(() =>
    expect(toasts.error).toHaveBeenCalledWith(
      messages.candidates.board.drop.builtLater,
    ),
  );
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(board.sent).toEqual([]);
});
