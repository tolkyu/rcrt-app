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
import type { BoardActionKind } from '@/components/applications/board/board-types';
import { useBoardActions } from '@/components/applications/board/use-board-actions';
import { queryKeys } from '@/lib/query-keys';
import messages from '@/messages/uk.json';
import { boardOf, card, column, filters, ID } from '../../board/fixtures';
import { json, version, view } from './offer-harness';

const detail = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock('@/lib/queries/application-board', () => ({
  applicationDetailQuery: (id: string) => ({
    queryKey: ['application', id],
    queryFn: detail.load,
  }),
}));

type StubProps = {
  initialReason?: string;
  capture: () => unknown;
  onClose: () => void;
  onCommitted: () => boolean;
  onDone?: () => void;
  onClosed?: () => void;
};
const stub = vi.hoisted(() => async () => {
  const react = await import('react');
  return {
    default: (props: StubProps) => {
      const button = (label: string, onClick: () => void) =>
        react.createElement('button', { onClick }, label);
      return react.createElement(
        'div',
        null,
        react.createElement('output', null, props.initialReason),
        button('write', () => {
          props.capture();
          props.onCommitted();
          (props.onDone ?? props.onClosed)?.();
        }),
        button('lose', () => {
          props.capture();
        }),
        button('close', props.onClose),
      );
    },
  };
});
vi.mock('@/components/applications/pipeline-dialog', stub);
vi.mock('@/components/candidates/candidate-close-shell', stub);

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const text = 'Добрий день! Пропозицію про роботу від 10.03.2030 скасовано.';
const offered = card(1, 'OFFER', {
  actions: [
    { action: 'MOVE_BACK', to: 'POLYGRAPH', onBehalf: false },
    { action: 'REJECT', to: 'REJECTED', onBehalf: false },
    { action: 'WITHDRAW', to: 'WITHDRAWN', onBehalf: false },
  ],
});
const detailOf = (state: string, stage = 'OFFER') => ({
  id: offered.id,
  candidateId: ID,
  stage,
  version: 1,
  offerState: { state },
  actions: ['MOVE_BACK', 'REJECT', 'WITHDRAW'].map((action) => ({ action })),
});

function Harness({ kind }: { kind: BoardActionKind }) {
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
        onClick: () => void actions.open({ kind, card: offered, ghost: false }),
      },
      'open',
    ),
    actions.dialog,
    actions.notice,
  );
}

async function openBoard(kind: BoardActionKind, state: string) {
  detail.load.mockReset();
  detail.load.mockResolvedValue(detailOf(state));
  const reads: string[] = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const path = String(input);
    reads.push(path);
    return path.endsWith('/offer')
      ? json(
          view({
            versions: [
              version({
                state: state === 'DECLINED' ? 'DECLINED' : 'SENT',
                ...(state === 'DECLINED'
                  ? { decline: { reasonCode: 'SALARY_MISMATCH' } }
                  : {}),
              }),
            ],
            ...(state === 'SENT' || state === 'ACCEPTED'
              ? { cancellation: { letterDate: '2030-03-10' } }
              : {}),
          }),
        )
      : json({});
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(
    queryKeys.applicationBoard(filters),
    boardOf(column('OFFER', [offered])),
  );
  render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages,
      children: createElement(QueryClientProvider, {
        client,
        children: createElement(Harness, { kind }),
      }),
    }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'open' }));
  await screen.findByRole('button', { name: 'write' });
  await new Promise((resolve) => setTimeout(resolve, 50));
  return { reads };
}

const press = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));

describe('board cancellation of an offer [PIPE-06]', () => {
  it.each([
    ['reject', 'SENT'],
    ['withdraw', 'ACCEPTED'],
    ['moveBack', 'SENT'],
  ] as const)('%s of a %s offer asks to tell', async (kind, state) => {
    await openBoard(kind, state);
    press('write');
    expect(await screen.findByText(text)).toBeTruthy();
  });

  it.each(['DRAFT', 'EXPIRED', 'DECLINED'])(
    'a %s offer needs no message',
    async (state) => {
      await openBoard('withdraw', state);
      press('write');
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(screen.queryByText(text)).toBeNull();
    },
  );

  it('shows the message when the answer was lost and the card has left', async () => {
    await openBoard('moveBack', 'SENT');
    press('lose');
    detail.load.mockResolvedValue(detailOf('SUPERSEDED', 'POLYGRAPH'));
    press('close');
    expect(await screen.findByText(text)).toBeTruthy();
  });

  it('stays silent when the write did not happen', async () => {
    await openBoard('moveBack', 'SENT');
    press('lose');
    press('close');
    await waitFor(() => expect(detail.load).toHaveBeenCalledTimes(2));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByText(text)).toBeNull();
  });

  it('opens reject after a decline with the answer as the reason', async () => {
    await openBoard('reject', 'DECLINED');
    expect(screen.getByRole('status').textContent).toBe('SALARY_MISMATCH');
  });
});
