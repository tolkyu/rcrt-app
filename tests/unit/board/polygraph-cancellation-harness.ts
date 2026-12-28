import {
  QueryClientProvider,
  useQuery,
  type QueryClient,
} from '@tanstack/react-query';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { expect, vi } from 'vitest';
import { useBoardActions } from '@/components/applications/board/use-board-actions';
import type { BoardActionKind } from '@/components/applications/board/board-types';
import { makeQueryClient } from '@/lib/query-client';
import { queryKeys } from '@/lib/query-keys';
import type {
  ApplicationBoard,
  BoardCard,
} from '@/lib/schemas/application-board';
import messages from '@/messages/uk.json';
import {
  APPLICATION,
  applicationResponse,
  AT,
  candidateCard,
  close,
  ID,
  moveLabel,
  OTHER,
  WAIT,
  type Kind,
} from '../candidates/card/polygraph-cancellation-harness';
import { boardOf, card, column, filters } from './fixtures';

const PERSON = '00000000-0000-4000-8000-000000000001';
const VACANCY = '00000000-0000-4000-8000-000000000012';
export const OTHER_CANDIDATE = 'abcdefab-abcd-4abc-8abc-abcdefabcde0';

export const boardCard = (
  id: string,
  candidateId: string,
  scheduledAt: string | null,
): BoardCard =>
  card(1, 'POLYGRAPH', {
    id,
    version: 4,
    candidate: { id: candidateId, fullName: 'Ігор Бондаренко', initials: 'ІБ' },
    polygraph: scheduledAt ? { state: 'SCHEDULED', scheduledAt } : null,
  });

const detailOf = (id: string, losesAccess: boolean, stored: string | null) => ({
  id,
  candidateId: id === APPLICATION ? ID : OTHER_CANDIDATE,
  stage: 'POLYGRAPH',
  reachedStage: 'POLYGRAPH',
  version: 4,
  canReject: true,
  canWithdraw: true,
  canReactivate: false,
  canManageInterview: false,
  subState: null,
  meetLinkStored: false,
  onBehalf: false,
  actions: [
    ...['REJECT', 'WITHDRAW'].map((action) => ({
      action,
      to: action === 'REJECT' ? 'REJECTED' : 'WITHDRAWN',
      onBehalf: false,
      undoWindow: null,
      losesAccess: false,
    })),
    {
      action: 'MOVE_BACK',
      to: 'TL_INTERVIEW',
      onBehalf: false,
      undoWindow: null,
      losesAccess,
    },
  ],
  stageEnteredAt: '2026-11-01T09:00:00.000Z',
  closedAt: null,
  vacancy: { id: VACANCY, number: 'V-0001', title: 'Вакансія' },
  owner: { id: PERSON, fullName: 'Відповідальний', isActive: true },
  ...(stored ? { polygraph: { state: 'SCHEDULED', scheduledAt: stored } } : {}),
});

export interface Options {
  losesAccess?: boolean;
  session?: string | null;
  stored?: string | null;
  permitted?: string | null;
  candidate?: boolean;
  planning?: () => Promise<Response>;
  write?: () => Promise<Response>;
}

export const server = { written: false, requests: [] as string[] };
export let client: QueryClient;

export function resetServer() {
  server.written = false;
  server.requests.length = 0;
  Element.prototype.scrollIntoView = () => undefined;
  Element.prototype.hasPointerCapture = () => false;
}

export const planningAnswer = (scheduledAt: string | null) =>
  Response.json({
    latest: null,
    actions: [],
    ...(scheduledAt ? { cancellation: { scheduledAt } } : {}),
  });

function Harness({
  cards,
}: {
  cards: ReadonlyArray<readonly [string, BoardCard]>;
}) {
  useQuery({
    queryKey: queryKeys.applicationBoard(filters),
    queryFn: () => new Promise<ApplicationBoard>(() => undefined),
    enabled: false,
  });
  const actions = useBoardActions(
    filters,
    () => undefined,
    () => undefined,
    false,
  );
  return createElement(
    'div',
    null,
    ...cards.map(([label, item]) =>
      createElement(
        'div',
        { key: label, 'data-board-card': item.id },
        createElement(
          'a',
          { href: '#card', 'data-board-link': true },
          `link ${label}`,
        ),
        ...(['reject', 'withdraw', 'moveBack'] satisfies BoardActionKind[]).map(
          (kind) =>
            createElement(
              'button',
              {
                key: kind,
                onClick: () =>
                  void actions.open({ kind, card: item, ghost: false }),
              },
              `${label} ${kind}`,
            ),
        ),
      ),
    ),
    actions.dialog,
    actions.notice,
  );
}

export function mount({
  losesAccess = false,
  session = AT,
  stored = session,
  permitted = stored,
  candidate = false,
  planning,
  write,
}: Options = {}) {
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input), 'https://example.org');
      const path = url.pathname;
      server.requests.push(`${init?.method ?? 'GET'} ${path}`);
      if (init?.method === 'POST') {
        if (write) return write();
        server.written = true;
        return applicationResponse('REJECTED');
      }
      if (path.endsWith('/polygraph')) {
        if (planning) return planning();
        if (server.written && losesAccess)
          return Response.json({ code: 'NOT_FOUND' }, { status: 404 });
        return planningAnswer(server.written ? null : permitted);
      }
      if (path.endsWith('/rejection-reasons'))
        return Response.json({
          items: [
            { code: 'OTHER', label: 'Інша причина', requiresComment: false },
          ],
        });
      if (path.includes('/candidates/'))
        return candidate
          ? Response.json(candidateCard(4, 'POLYGRAPH', losesAccess))
          : Response.json({ code: 'NOT_FOUND' }, { status: 404 });
      return Response.json(
        detailOf(path.split('/').at(-1)!, losesAccess, stored),
      );
    }),
  );
  client = makeQueryClient(null);
  client.setDefaultOptions({ queries: { retry: false } });
  const first = boardCard(APPLICATION, ID, session);
  const second = boardCard(OTHER, OTHER_CANDIDATE, session);
  client.setQueryData(
    queryKeys.applicationBoard(filters),
    boardOf(column('POLYGRAPH', [first, second])),
  );
  return render(
    createElement(QueryClientProvider, {
      client,
      children: createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages,
        children: createElement(Harness, {
          cards: [
            ['first', first],
            ['second', second],
          ],
        }),
      }),
    }),
  );
}

export async function open(kind: Kind, label = 'first') {
  fireEvent.click(screen.getByText(`${label} ${kind}`));
  const box = await screen.findByRole('alertdialog', {}, WAIT);
  if (kind === 'moveBack') {
    fireEvent.change(within(box).getByRole('textbox'), {
      target: { value: 'Причина' },
    });
    return within(box).getByRole('button', { name: moveLabel });
  }
  if (kind === 'reject') {
    const field = await within(box).findByRole('combobox', {}, WAIT);
    await waitFor(() =>
      expect((field as HTMLButtonElement).disabled).toBe(false),
    );
    fireEvent.keyDown(field, { key: 'Enter' });
    fireEvent.click(
      await screen.findByRole('option', { name: 'Інша причина' }),
    );
  }
  return within(box).getByRole('button', { name: close[`${kind}Confirm`] });
}

export const settled = async () => {
  await waitFor(
    () =>
      expect(server.requests.some((item) => item.startsWith('POST'))).toBe(
        true,
      ),
    WAIT,
  );
  await waitFor(() => expect(client.isMutating()).toBe(0));
  await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
};
