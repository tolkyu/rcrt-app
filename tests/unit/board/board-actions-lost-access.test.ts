import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { columnHeadingId } from '@/components/applications/board/board-stage-meta';
import { useBoardActions } from '@/components/applications/board/use-board-actions';
import { findBoardCard } from '@/lib/application-board';
import { queryKeys } from '@/lib/query-keys';
import type {
  ApplicationBoard,
  BoardStage,
} from '@/lib/schemas/application-board';
import messages from '@/messages/uk.json';
import { boardOf, card, column, filters, ID } from './fixtures';

const detail = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock('@/lib/queries/application-board', () => ({
  applicationDetailQuery: (id: string) => ({
    queryKey: ['application', id],
    queryFn: detail.load,
  }),
}));
vi.mock('@/components/applications/pipeline-dialog', async () => {
  const react = await import('react');
  return {
    default: (props: {
      onDone: () => void;
      onCloseAutoFocus: (event: Event) => void;
    }) =>
      react.createElement(
        'button',
        {
          onClick: () => {
            props.onDone();
            props.onCloseAutoFocus(new Event('close'));
          },
        },
        'done-stub',
      ),
  };
});

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

const moved = card(1, 'POLYGRAPH', {
  actions: [{ action: 'MOVE_BACK', to: 'TL_INTERVIEW', onBehalf: false }],
});

function Harness({ reveal }: { reveal: (stage: BoardStage) => void }) {
  const actions = useBoardActions(filters, () => undefined, reveal, false);
  return createElement(
    'div',
    null,
    createElement(
      'button',
      {
        onClick: () =>
          void actions.open({ kind: 'moveBack', card: moved, ghost: false }),
      },
      'open',
    ),
    actions.dialog,
  );
}

it.each([
  [true, false, 'POLYGRAPH'],
  [false, true, 'TL_INTERVIEW'],
] as const)(
  'after a move back with losesAccess %s the card stays: %s [PIPE-06]',
  async (losesAccess, stays, focused) => {
    detail.load.mockResolvedValue({
      id: moved.id,
      candidateId: ID,
      version: 1,
      actions: [{ action: 'MOVE_BACK', losesAccess }],
    });
    const client = new QueryClient();
    const key = queryKeys.applicationBoard(filters);
    client.setQueryData(
      key,
      boardOf(column('TL_INTERVIEW'), column('POLYGRAPH', [moved])),
    );
    const heading = document.createElement('h2');
    heading.id = columnHeadingId(focused);
    document.body.append(heading);
    const reveal = vi.fn<(stage: BoardStage) => void>();
    render(
      createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages,
        children: createElement(QueryClientProvider, {
          client,
          children: createElement(Harness, { reveal }),
        }),
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'open' }));
    fireEvent.click(await screen.findByRole('button', { name: 'done-stub' }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 300)));
    const board = client.getQueryData<ApplicationBoard>(key);
    expect(Boolean(findBoardCard(board, moved.id))).toBe(stays);
    expect(reveal).toHaveBeenCalledWith(focused);
    expect(document.activeElement).toBe(heading);
  },
);
