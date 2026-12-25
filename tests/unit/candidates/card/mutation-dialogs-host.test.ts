import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, type ReactNode, type ComponentProps } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CandidateActionHistory } from '@/components/candidates/candidate-action-opening';
import type { CandidateActionOpening } from '@/components/candidates/use-candidate-action-lifetime';
import type { CardDialog } from '@/components/candidates/candidate-card-actions';
import type * as actionsModule from '@/components/candidates/candidate-card-actions';
import type * as viewModule from '@/components/candidates/candidate-card-view';
import { queryKeys } from '@/lib/query-keys';
import { makeQueryClient } from '@/lib/query-client';
import {
  candidateCardSchema,
  candidateHistoryPageSchema,
} from '@/lib/schemas/candidate-card';
import { effectiveGrantSchema, meSchema, type Me } from '@/lib/schemas/me';
import messages from '../../../../messages/uk.json' with { type: 'json' };

configure({ asyncUtilTimeout: 3_000 });

let CandidateCardView: typeof viewModule.CandidateCardView;
let release: () => void;
let rejectHost: (reason: Error) => void;
let pending: Promise<void>;
let entered = false;
let hostImport: Promise<unknown> = Promise.resolve();
let failInner: CardDialog | null = null;
type FormProps = {
  candidate: { id: string; version: number };
  opening?: CandidateActionOpening;
  history?: CandidateActionHistory;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
  onAdded?: () => void;
  onLeft?: () => void;
  onDeleted?: () => void;
  onMergedAway?: (id: string) => void;
};
const observed = new Map<CardDialog, FormProps>();
function probe(kind: CardDialog) {
  return function Probe(props: FormProps) {
    observed.set(kind, props);
    return createElement(
      'button',
      {
        'data-testid': kind,
        onClick: () => {
          props.onCloseAutoFocus(new Event('close', { cancelable: true }));
          props.onClose();
        },
      },
      kind,
    );
  };
}
vi.mock('@/components/candidates/candidate-card-actions', async (load) => ({
  ...(await load<typeof actionsModule>()),
  CandidateCardActions: ({
    onOpen,
  }: ComponentProps<typeof actionsModule.CandidateCardActions>) =>
    createElement(
      'div',
      null,
      ...(
        [
          'add',
          'transfer',
          'former',
          'unflag',
          'merge',
          'delete',
        ] satisfies CardDialog[]
      ).map((kind) =>
        createElement(
          'button',
          { key: kind, 'data-card-action': kind, onClick: () => onOpen(kind) },
          kind,
        ),
      ),
    ),
}));
const copy = messages.candidates;
const ID = 'abcdefab-abcd-4abc-8abc-abcdefabcdef';
const OTHER = '12345678-abcd-4abc-8abc-abcdefabcdef';
const PERSON = '00000000-0000-4000-8000-000000000001';
const VACANCY = '00000000-0000-4000-8000-000000000003';
const appId = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const application = (n: number, stage: string, number: string) => ({
  id: appId(n),
  stage,
  reachedStage: stage,
  version: 1,
  canReject: false,
  canWithdraw: false,
  canReactivate: false,
  canManageInterview: false,
  subState: null,
  meetLinkStored: false,
  onBehalf: false,
  actions: [],
  stageEnteredAt: '2026-11-01T09:00:00.000Z',
  closedAt: null,
  vacancy: { id: VACANCY, number, title: `Вакансія ${n}` },
  owner: { id: PERSON, fullName: 'Тестовий відповідальний', isActive: true },
});
const buildCard = (id: string, fullName: string, applications: unknown[]) =>
  candidateCardSchema.parse({
    id,
    publicNo: '1',
    version: 1,
    photoFileId: null,
    canEdit: false,
    fullName,
    currentTitle: 'Медіабаєр',
    currentCompany: 'Тестова компанія',
    location: 'Київ',
    linkedinUrl: 'https://www.linkedin.com/in/test',
    portfolioUrls: [],
    tags: ['Тег'],
    sourceChannel: 'REFERRAL',
    expectedSalary: null,
    owner: { id: PERSON, fullName: 'Тестовий відповідальний', isActive: true },
    lastActivityAt: '2026-12-07T10:00:00.000Z',
    contacts: { email: 'a@example.com', phone: null, telegram: null },
    status: 'ACTIVE',
    canDelete: false,
    canTransfer: false,
    canSetFormerEmployee: false,
    canClearFormerEmployee: false,
    canMerge: false,
    verticalId: '00000000-0000-4000-8000-000000000002',
    canAddToVacancy: false,
    canSubmitToPosition: false,
    applications,
  });
const twoApps = [
  application(1, 'IN_WORK', 'V-0001'),
  application(2, 'OFFER', 'V-0002'),
];
const grantsFor = (verticalIds: string[]): Me['grants'] => [
  effectiveGrantSchema.parse({
    permission: 'candidate.read',
    scope: 'VERTICAL',
    stage: null,
    verticalIds,
  }),
];
const grants = grantsFor([ID, OTHER]);
const history = candidateHistoryPageSchema.parse({
  items: [
    {
      id: '5',
      type: 'candidate.created',
      occurredAt: '2026-12-07T12:00:00.000Z',
      actor: null,
      applicationId: null,
    },
    {
      id: '4',
      type: 'candidate.created',
      occurredAt: '2026-12-07T09:00:00.000Z',
      actor: null,
      applicationId: null,
    },
  ],
  nextCursor: null,
});

type CardReply = Response | 'hold';
const cards = new Map<string, () => CardReply>();
const heldCards: { id: string; resolve: (response: Response) => void }[] = [];
const requests: string[] = [];
let historyStatus = 200;
const fetchMock = vi.fn<typeof fetch>();
const clients: QueryClient[] = [];
let client: QueryClient;
const refresh = vi.fn<() => void>();
const onDeleted = vi.fn<() => void>();
const json = (body: unknown, status = 200) => Response.json(body, { status });
const ok = (card: ReturnType<typeof buildCard>) => () => json(card);

type Props = {
  id?: string;
  effective?: Me['grants'];
  requested?: string | readonly string[] | null;
  onApplicationChange?: (id: string) => void;
};
function tree({
  id = ID,
  effective = grants,
  requested,
  onApplicationChange,
}: Props) {
  const children: ReactNode = createElement(CandidateCardView, {
    candidateId: id,
    grants: effective,
    requestedApplication: requested,
    onApplicationChange,
    onDeleted,
    onMerged: () => undefined,
    refresh,
  });
  return createElement(QueryClientProvider, {
    client,
    children: createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages: {
        candidates: copy,
        common: messages.common,
        states: messages.states,
        errors: messages.errors,
        form: messages.form,
        applications: messages.applications,
        vacancies: {
          urgent: messages.vacancies.urgent,
          urgentClosed: messages.vacancies.urgentClosed,
          fromBot: messages.vacancies.fromBot,
        },
      },
      children,
    }),
  });
}
function mount(props: Props = {}) {
  client = makeQueryClient(null);
  client.setDefaultOptions({
    queries: { retryDelay: 0, gcTime: Infinity, staleTime: 0 },
  });
  client.setQueryData(
    queryKeys.me(),
    meSchema.parse({
      user: {
        id: PERSON,
        email: 'actor@fixture.test',
        fullName: 'Actor',
        timezone: 'Europe/Kyiv',
      },
      roles: [],
      mfaRequired: false,
      grants: props.effective ?? grants,
    }),
  );
  clients.push(client);
  const view = render(tree(props));
  return { ...view, update: (next: Props) => view.rerender(tree(next)) };
}

const ready = (name: string) =>
  screen.findByRole('heading', { level: 1, name });
const NAME = 'Ігор Бондаренко';

beforeEach(async () => {
  vi.resetModules();
  vi.doMock('@/components/applications/add-to-vacancy-dialog', async () => {
    if (failInner === 'add') throw new Error('controlled form chunk failure');
    return { default: probe('add') };
  });
  vi.doMock('@/components/candidates/transfer-candidate-dialog', async () => {
    if (failInner === 'transfer')
      throw new Error('controlled form chunk failure');
    return { default: probe('transfer') };
  });
  vi.doMock('@/components/candidates/former-employee-dialog', async () => {
    if (failInner === 'former')
      throw new Error('controlled form chunk failure');
    return { default: probe('former') };
  });
  vi.doMock('@/components/candidates/merge-candidate-dialog', async () => {
    if (failInner === 'merge') throw new Error('controlled form chunk failure');
    return { default: probe('merge') };
  });
  vi.doMock('@/components/candidates/delete-candidate-dialog', async () => {
    if (failInner === 'delete')
      throw new Error('controlled form chunk failure');
    return { default: probe('delete') };
  });

  observed.clear();
  failInner = null;
  entered = false;
  pending = new Promise<void>((resolve, reject) => {
    release = resolve;
    rejectHost = reject;
  });
  vi.doMock(
    '@/components/candidates/candidate-card-mutation-dialogs',
    async (load) => {
      entered = true;
      const loading = pending.then(() => load());
      hostImport = loading;
      return loading;
    },
  );
  ({ CandidateCardView } =
    await import('@/components/candidates/candidate-card-view'));
  cards.clear();
  heldCards.length = 0;
  requests.length = 0;
  historyStatus = 200;
  cards.set(ID, ok(buildCard(ID, NAME, twoApps)));
  cards.set(OTHER, ok(buildCard(OTHER, 'Інший Кандидат', twoApps)));
  fetchMock.mockImplementation(async (input) => {
    const url = new URL(String(input), 'https://example.org');
    requests.push(url.pathname);
    if (url.pathname.endsWith('/private-notes')) return json({ items: [] });
    if (url.pathname.endsWith('/comments'))
      return json({ items: [], nextCursor: null, closedNotice: false });
    if (url.pathname.endsWith('/delete')) return json({ id: ID });
    if (url.pathname.endsWith('/files'))
      return json({ canUpload: false, cvVersions: [] });
    if (url.pathname.endsWith('/history'))
      return historyStatus === 200
        ? json(history)
        : json({ code: 'INTERNAL' }, historyStatus);
    const id = url.pathname.split('/').at(-1) ?? '';
    const answer = cards.get(id)?.() ?? json({ code: 'NOT_FOUND' }, 404);
    return answer === 'hold'
      ? new Promise<Response>((resolve) => heldCards.push({ id, resolve }))
      : answer;
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(async () => {
  cleanup();
  release();
  await Promise.allSettled([hostImport]);
  vi.restoreAllMocks();
  await act(async () => {
    for (const item of heldCards.splice(0))
      item.resolve(json(buildCard(item.id, 'late', [])));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  for (const item of clients.splice(0)) item.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function allowAll() {
  const initial = {
    ...buildCard(ID, NAME, []),
    formerEmployee: false,
    canAddToVacancy: true,
    canSubmitToPosition: false,
    canTransfer: true,
    canSetFormerEmployee: true,
    canClearFormerEmployee: true,
    canMerge: true,
    canDelete: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
  cards.set(ID, ok(initial));
  return initial;
}
async function open(kind: CardDialog) {
  fireEvent.click(screen.getByRole('button', { name: kind }));
  await waitFor(() => expect(entered).toBe(true));
}
it.each([
  'add',
  'transfer',
  'former',
  'merge',
  'delete',
] satisfies CardDialog[])(
  'releases first %s activation through the real renderer and returns focus',
  async (kind) => {
    allowAll();
    mount();
    await ready(NAME);
    await open(kind);
    expect(observed.size).toBe(0);
    await act(async () => release());
    await screen.findByTestId(kind);
    expect(observed.get(kind)?.candidate.id).toBe(ID);
    fireEvent.click(screen.getByTestId(kind));
    await waitFor(() => expect(screen.queryByTestId(kind)).toBeNull());
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: kind }),
    );
    expect(
      fetchMock.mock.calls.some(([, options]) => options?.method === 'POST'),
    ).toBe(false);
  },
);
it('keeps independent flags open and routes completion callbacks', async () => {
  allowAll();
  mount();
  await ready(NAME);
  await open('add');
  await open('transfer');
  await open('delete');
  await act(async () => release());
  for (const kind of ['add', 'transfer', 'delete'])
    await screen.findByTestId(kind);
  act(() => observed.get('add')?.onAdded?.());
  expect(screen.queryByTestId('add')).toBeNull();
  expect(screen.getByTestId('transfer')).toBeDefined();
  expect(screen.getByTestId('delete')).toBeDefined();
  act(() => observed.get('transfer')?.onLeft?.());
  expect(onDeleted).toHaveBeenCalledOnce();
  expect(screen.queryByTestId('delete')).toBeNull();
});
it.each(['former', 'merge'] satisfies CardDialog[])(
  'retains frozen %s version and transient history before actual host import resolves',
  async (kind) => {
    const initial = allowAll();
    mount();
    await ready(NAME);
    await open(kind);
    await act(async () => {
      client.setQueryData(queryKeys.candidate(ID), { ...initial, version: 2 });
      client.setQueryData(queryKeys.candidate(ID), initial);
    });
    await act(async () => release());
    await screen.findByTestId(kind);
    expect(observed.get(kind)?.opening?.version).toBe(1);
    expect(observed.get(kind)?.history?.snapshot()).toBe('stale');
    const history = observed.get(kind)?.history;
    fireEvent.click(screen.getByTestId(kind));
    expect(history?.capture().isCurrent()).toBe(false);
  },
);
it.each(['actor', 'grants'])(
  'prevents publication after transient %s retirement while host import is held',
  async (change) => {
    allowAll();
    mount();
    await ready(NAME);
    await open('former');
    const initial = meSchema.parse(client.getQueryData(queryKeys.me()));
    act(() => {
      client.setQueryData(
        queryKeys.me(),
        change === 'actor'
          ? { ...initial, user: { ...initial.user, id: OTHER } }
          : { ...initial, grants: [] },
      );
      client.setQueryData(queryKeys.me(), initial);
    });
    await act(async () => release());
    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { level: 1, name: NAME }),
      ).toBeNull(),
    );
    expect(observed.size).toBe(0);
  },
);
it('drops the old held opening on selection change and mounts only a reopened generation', async () => {
  allowAll();
  const view = mount({ requested: appId(1) });
  await ready(NAME);
  await open('former');
  view.update({ requested: appId(2) });
  await open('merge');
  await act(async () => release());
  await screen.findByTestId('merge');
  expect(observed.has('former')).toBe(false);
  expect(observed.get('merge')?.opening?.mode).toBe('merge');
});
it('does not mount a late host after the card unmounts', async () => {
  allowAll();
  const view = mount();
  await ready(NAME);
  await open('former');
  view.unmount();
  await act(async () => release());
  expect(observed.size).toBe(0);
});
it.each(['host', 'inner'] as const)(
  'keeps five independent localized %s failure handlers',
  async (layer) => {
    allowAll();
    mount();
    await ready(NAME);
    const errors = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const { toast } = await import('@/lib/toast');
    const failed = vi.spyOn(toast, 'error');
    for (const kind of [
      'add',
      'transfer',
      'former',
      'merge',
      'delete',
    ] satisfies CardDialog[]) {
      if (layer === 'host') {
        await open(kind);
        if (kind === 'add')
          await act(async () =>
            rejectHost(new Error('controlled renderer chunk failure')),
          );
      } else {
        failInner = kind;
        await open(kind);
        await act(async () => release());
      }
      const label =
        kind === 'add'
          ? messages.applications.add.loadFailed
          : messages.candidates[kind].loadFailed;
      await waitFor(() =>
        expect(failed).toHaveBeenCalledWith(label, { id: 'team:chunk' }),
      );
      expect(screen.queryByTestId(kind)).toBeNull();
      failed.mockClear();
    }
    expect(observed.size).toBe(0);
    errors.mockRestore();
  },
);

it('restores the unflag opener after clearing the former dialog', async () => {
  allowAll();
  mount();
  await ready(NAME);
  await open('unflag');
  await act(async () => release());
  await screen.findByTestId('former');
  expect(observed.get('former')?.opening?.mode).toBe('clear');
  fireEvent.click(screen.getByTestId('former'));
  expect(document.activeElement).toBe(
    screen.getByRole('button', { name: 'unflag' }),
  );
});
it.each(['delete', 'merge'] satisfies CardDialog[])(
  'routes %s departure through the parent and unmounts the host',
  async (kind) => {
    allowAll();
    mount();
    await ready(NAME);
    await open(kind);
    await act(async () => release());
    await screen.findByTestId(kind);
    act(() => {
      if (kind === 'delete') observed.get(kind)?.onDeleted?.();
      else observed.get(kind)?.onMergedAway?.(OTHER);
    });
    expect(screen.queryByTestId(kind)).toBeNull();
    expect(screen.queryByRole('heading', { level: 1, name: NAME })).toBeNull();
    expect(onDeleted).toHaveBeenCalledTimes(kind === 'delete' ? 1 : 0);
  },
);

it.each(['host', 'inner'] as const)(
  'preserves three simultaneous operation failure owners at the %s boundary',
  async (layer) => {
    allowAll();
    mount();
    await ready(NAME);
    const errors = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const { toast } = await import('@/lib/toast');
    const failed = vi.spyOn(toast, 'error');
    await open('add');
    await open('transfer');
    await open('former');
    if (layer === 'inner') {
      failInner = 'add';
      await act(async () => release());
      await waitFor(() =>
        expect(failed).toHaveBeenCalledWith(
          messages.applications.add.loadFailed,
          { id: 'team:chunk' },
        ),
      );
      await screen.findByTestId('transfer');
      await screen.findByTestId('former');
      expect(observed.get('former')?.history?.capture().isCurrent()).toBe(true);
    } else {
      await act(async () =>
        rejectHost(new Error('controlled renderer chunk failure')),
      );
      await waitFor(() => expect(failed).toHaveBeenCalledTimes(3));
      for (const label of [
        messages.applications.add.loadFailed,
        copy.transfer.loadFailed,
        copy.former.loadFailed,
      ])
        expect(failed).toHaveBeenCalledWith(label, { id: 'team:chunk' });
      expect(observed.size).toBe(0);
    }
    errors.mockRestore();
  },
);
