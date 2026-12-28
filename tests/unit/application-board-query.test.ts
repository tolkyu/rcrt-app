import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { appendColumnPage, moveCardInBoard } from '@/lib/application-board';
import { boardQuery, noteOpenedPage } from '@/lib/queries/application-board';
import type {
  ApplicationBoard,
  BoardCard,
  BoardColumn,
  BoardStage,
} from '@/lib/schemas/application-board';

const ID = '5b0f7c1a-2a53-4c55-9d7e-0c6a1f2b3c4d';
const filters = { verticalId: ID, mine: false };
const id = (index: number) =>
  `5b0f7c1a-2a53-4c55-9d7e-${String(index).padStart(12, '0')}`;
const card = (index: number, stage: BoardStage): BoardCard => ({
  id: id(index),
  version: 1,
  stage,
  candidate: { id: id(index), fullName: null, initials: '' },
  vacancy: { id: ID, number: '9', title: 'Медіабаєр' },
  owner: { id: ID, fullName: 'Олена Коваль' },
  stageEnteredAt: '2026-11-13T09:00:00.000Z',
  tlDecision: null,
  isOwner: true,
  teamLeadName: null,
  screeningAt: null,
  interview: null,
  polygraph: null,
  offerState: null,
  blocked: [],
  actions: [],
});
const column = (
  stage: BoardStage,
  from: number,
  size: number,
  nextCursor: string | null,
): BoardColumn => ({
  stage,
  count: 41,
  countCapped: false,
  items: Array.from({ length: size }, (_, index) => card(from + index, stage)),
  nextCursor,
});
const first: ApplicationBoard = {
  columns: [
    column('NEW', 0, 20, 'two'),
    column('IN_WORK', 100, 20, 'work'),
    ...(
      [
        'SUBMITTED_TO_TL',
        'TL_INTERVIEW',
        'POLYGRAPH',
        'OFFER',
        'PROBATION',
      ] as const
    ).map((stage) => column(stage, 0, 0, null)),
  ],
};

function serve(page: () => Response) {
  const fetcher = vi.fn((input: string) =>
    Promise.resolve(
      input.includes('cursor=')
        ? page()
        : new Response(JSON.stringify(first), { status: 200 }),
    ),
  );
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
}
const nextPage = () =>
  new Response(JSON.stringify(column('NEW', 20, 20, null)), { status: 200 });
const sizes = (board: ApplicationBoard) =>
  board.columns.map((item) => item.items.length);
const load = (client: QueryClient) =>
  client.fetchQuery({
    ...boardQuery(client, filters),
    staleTime: 0,
    retry: false,
  });

afterEach(() => vi.unstubAllGlobals());

describe('board refetch [D138, UI-05]', () => {
  it('loads no extra page after a move into a full column', async () => {
    const client = new QueryClient();
    const fetcher = serve(nextPage);
    const board = await load(client);
    client.setQueryData(
      boardQuery(client, filters).queryKey,
      moveCardInBoard(board, id(0), {
        stage: 'IN_WORK',
        version: 2,
        stageEnteredAt: '2026-11-16T09:00:00.000Z',
      }),
    );
    await load(client);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('restores the pages the user opened', async () => {
    const client = new QueryClient();
    const fetcher = serve(nextPage);
    const board = await load(client);
    client.setQueryData(
      boardQuery(client, filters).queryKey,
      appendColumnPage(board, 'NEW', 'two', column('NEW', 20, 20, null)),
    );
    noteOpenedPage(client, filters, 'NEW');
    expect(sizes(await load(client))).toEqual([40, 20, 0, 0, 0, 0, 0]);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('keeps the refetch when one restored page fails', async () => {
    const client = new QueryClient();
    serve(() => new Response('{"code":"INTERNAL"}', { status: 500 }));
    await load(client);
    noteOpenedPage(client, filters, 'NEW');
    expect(sizes(await load(client))).toEqual([20, 20, 0, 0, 0, 0, 0]);
  });

  it('fails the refetch when a restored page is denied', async () => {
    const client = new QueryClient();
    serve(() => new Response('{"code":"NOT_FOUND"}', { status: 404 }));
    await load(client);
    noteOpenedPage(client, filters, 'NEW');
    await expect(load(client)).rejects.toMatchObject({ status: 404 });
  });
});
