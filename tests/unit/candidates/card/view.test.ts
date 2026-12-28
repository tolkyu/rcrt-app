import {
  useCandidateActionLifetime,
  type CandidateActionOpening,
} from '@/components/candidates/use-candidate-action-lifetime';
import type { CandidateActionHistory } from '@/components/candidates/candidate-action-opening';
import {
  dehydrate,
  hydrate,
  QueryClientProvider,
  type QueryClient,
} from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type * as navigation from 'next/navigation';
import { createElement, isValidElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as commentThread from '@/components/candidates/candidate-comment-thread';
import type * as noteEditor from '@/components/candidates/use-private-note-editor';
import { useShareLink } from '@/components/share/use-share-link';
import { CandidateCardView } from '@/components/candidates/candidate-card-view';
import type * as access from '@/components/candidates/use-candidate-card-access';
import type * as historyFeed from '@/components/history/history-feed';
import type * as lazyDialog from '@/components/vacancies/lazy-dialog';
import { toast } from '@/lib/toast';
import { refreshApplicationCaches } from '@/lib/application-refresh';
import { ApiError } from '@/lib/api-client';
import {
  candidateCardQuery,
  candidateHistoryQuery,
} from '@/lib/queries/candidate-card';
import { queryKeys } from '@/lib/query-keys';
import { makeQueryClient } from '@/lib/query-client';
import {
  candidateCardSchema,
  candidateHistoryPageSchema,
} from '@/lib/schemas/candidate-card';
import { effectiveGrantSchema, meSchema, type Me } from '@/lib/schemas/me';
import messages from '../../../../messages/uk.json' with { type: 'json' };

vi.mock('next/navigation', async (load) => ({
  ...(await load<typeof navigation>()),
  usePathname: () => `/candidates/${ID}`,
  useSearchParams: () => new URLSearchParams(),
}));

type AccessOptions = Parameters<typeof access.useCandidateCardAccess>[0];
const captured = vi.hoisted(() => ({ options: undefined as unknown }));
vi.mock('@/components/candidates/use-candidate-card-access', async (load) => {
  const actual = await load<typeof access>();
  return {
    ...actual,
    useCandidateCardAccess: (options: AccessOptions) => {
      captured.options = options;
      return actual.useCandidateCardAccess(options);
    },
  };
});

function OpeningProbe({
  opening,
  history,
}: {
  opening: CandidateActionOpening;
  history: CandidateActionHistory;
}) {
  const lifetime = useCandidateActionLifetime(opening, history);
  return createElement(
    'span',
    { 'data-testid': 'opening-failure' },
    lifetime.failure ?? 'live',
  );
}
type ObservedHistory = {
  snapshot: () => string | null;
  capture: () => { isCurrent: () => boolean };
};
const lazyOpening = vi.hoisted(
  (): {
    held: boolean;
    probe?: boolean;
    opening: unknown;
    history?: ObservedHistory;
    close?: () => void;
    failed?: () => void;
    started?: () => void;
  } => ({
    held: false,
    opening: undefined as unknown,
  }),
);
vi.mock('@/components/vacancies/lazy-dialog', async (load) => {
  const actual = await load<typeof lazyDialog>();
  return {
    ...actual,
    LazyDialog: (props: Parameters<typeof actual.LazyDialog>[0]) => {
      if (
        props.open &&
        isValidElement<{
          dialog?: {
            opening?: CandidateActionOpening;
            history?: CandidateActionHistory;
            onClose?: () => void;
          };
          opening?: CandidateActionOpening;
          history?: CandidateActionHistory;
          onClose?: () => void;
          onMessage?: (change: string, version: number) => void;
        }>(props.children) &&
        (props.children.props.dialog ?? props.children.props).opening
      ) {
        const dialog = props.children.props.dialog ?? props.children.props;
        const { opening, history } = dialog;
        lazyOpening.opening = opening;
        lazyOpening.history = history;
        lazyOpening.close = dialog.onClose;
        lazyOpening.failed = props.onFailed;
        const { onMessage } = props.children.props;
        lazyOpening.started = () => onMessage?.('invite', 0);
        if (!lazyOpening.held && lazyOpening.probe && opening && history)
          return createElement(OpeningProbe, { opening, history });
      }
      return lazyOpening.held ? null : createElement(actual.LazyDialog, props);
    },
  };
});

const historyChunk = vi.hoisted(() => ({ broken: false }));
vi.mock('@/components/history/history-feed', async (load) => {
  const actual = await load<typeof historyFeed>();
  return {
    HistoryFeed: (props: Parameters<typeof actual.HistoryFeed>[0]) => {
      if (historyChunk.broken) throw new Error('chunk');
      return createElement(actual.HistoryFeed, props);
    },
  };
});

const blockChunk = vi.hoisted(() => ({ broken: '' }));
vi.mock('@/components/candidates/candidate-comment-thread', async (load) => {
  const actual = await load<typeof commentThread>();
  return {
    CommentThread: (props: Parameters<typeof actual.CommentThread>[0]) => {
      if (blockChunk.broken === 'comments') throw new Error('chunk');
      return createElement(actual.CommentThread, props);
    },
  };
});
vi.mock('@/components/candidates/use-private-note-editor', async (load) => {
  const actual = await load<typeof noteEditor>();
  return {
    usePrivateNoteEditor: (
      ...args: Parameters<typeof actual.usePrivateNoteEditor>
    ) => {
      if (blockChunk.broken === 'notes') throw new Error('chunk');
      return actual.usePrivateNoteEditor(...args);
    },
  };
});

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
  openComments?: boolean;
  onApplicationChange?: (id: string) => void;
};
function tree({
  id = ID,
  effective = grants,
  requested,
  openComments,
  onApplicationChange,
}: Props) {
  const children: ReactNode = createElement(CandidateCardView, {
    candidateId: id,
    grants: effective,
    requestedApplication: requested,
    ...(openComments === undefined ? {} : { openComments }),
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

const ids = () =>
  [...document.querySelectorAll('[data-event-id]')].map((node) =>
    node.getAttribute('data-event-id'),
  );
const ready = (name: string) =>
  screen.findByRole('heading', { level: 1, name });
const hiddenOnMobile = (element: Element) =>
  element.closest('.hidden') !== null;
const NAME = 'Ігор Бондаренко';

beforeEach(() => {
  lazyOpening.held = false;
  lazyOpening.probe = false;
  historyChunk.broken = false;
  blockChunk.broken = '';
  cards.clear();
  heldCards.length = 0;
  requests.length = 0;
  historyStatus = 200;
  captured.options = undefined;
  cards.set(ID, ok(buildCard(ID, NAME, twoApps)));
  cards.set(OTHER, ok(buildCard(OTHER, 'Інший Кандидат', twoApps)));
  fetchMock.mockImplementation(async (input) => {
    const url = new URL(String(input), 'https://example.org');
    requests.push(url.pathname);
    if (url.pathname.endsWith('/delete')) return json({ id: ID });
    if (url.pathname.endsWith('/files'))
      return json({ canUpload: false, cvVersions: [], attachments: [] });
    if (url.pathname.endsWith('/history'))
      return historyStatus === 200
        ? json(history)
        : json({ code: 'INTERNAL' }, historyStatus);
    if (url.pathname.endsWith('/private-notes')) return json({ items: [] });
    if (url.pathname.endsWith('/comments'))
      return json({ items: [], nextCursor: null, closedNotice: false });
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
  await act(async () => {
    for (const item of heldCards.splice(0))
      item.resolve(json(buildCard(item.id, 'late', [])));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  for (const item of clients.splice(0)) item.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('cancellation text on the full card [PIPE-05]', () => {
  it('is not requested when the reader does not manage the application', async () => {
    cards.set(
      ID,
      ok(buildCard(ID, NAME, [application(1, 'REJECTED', 'V-0001')])),
    );
    mount();
    await ready(NAME);
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(
      requests.filter((path) => path.includes('cancellation-text')),
    ).toEqual([]);
  });

  it.each([
    ['a reader without the right to write', 403, 'FORBIDDEN'],
    ['a reader who lost the application', 404, 'NOT_FOUND'],
  ])(
    'keeps the card when the text is refused to %s after a stale read',
    async (_reader, status, code) => {
      cards.set(
        ID,
        ok(
          buildCard(ID, NAME, [
            {
              ...application(1, 'REJECTED', 'V-0001'),
              canManageInterview: true,
            },
          ]),
        ),
      );
      const answerCard = fetchMock.getMockImplementation()!;
      fetchMock.mockImplementation(async (input, init) =>
        String(input).includes('/cancellation-text')
          ? (requests.push('cancellation-text'), json({ code }, status))
          : answerCard(input, init),
      );
      mount();
      await ready(NAME);
      await waitFor(() => expect(requests).toContain('cancellation-text'));
      await waitFor(() => expect(client.isFetching()).toBe(0));
      expect(
        screen.getByRole('heading', { level: 1, name: NAME }),
      ).toBeTruthy();
      expect(client.getQueryData(queryKeys.candidate(ID))).toBeDefined();
      expect(
        screen.queryByRole('heading', {
          name: messages.applications.pipeline.cancellation.title,
        }),
      ).toBeNull();
    },
  );
});

describe('candidate card view [CAND-04-2]', () => {
  it('keeps the card when the lazy history feed fails [PERF-04]', async () => {
    historyChunk.broken = true;
    const silent = vi.spyOn(console, 'error').mockImplementation(() => {});
    mount();
    await ready(NAME);
    expect(await screen.findByText(copy.history.error)).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: NAME })).toBeTruthy();
    silent.mockRestore();
  });

  it.each(['comments', 'notes'] as const)(
    'shows the load error of the %s block when its chunk fails [PERF-04]',
    async (block) => {
      blockChunk.broken = block;
      const silent = vi.spyOn(console, 'error').mockImplementation(() => {});
      mount();
      await ready(NAME);
      expect(await screen.findByText(copy[block].loadError)).toBeTruthy();
      expect(
        screen.getByRole('heading', { level: 1, name: NAME }),
      ).toBeTruthy();
      silent.mockRestore();
    },
  );

  it('offers «Редагувати» only with canEdit and follows a refetch [D159]', async () => {
    const card = (canEdit: boolean) =>
      ok({ ...buildCard(ID, NAME, twoApps), canEdit });
    const link = () => screen.queryByRole('link', { name: copy.actions.edit });
    cards.set(ID, card(true));
    mount();
    await ready(NAME);
    expect(link()?.getAttribute('href')).toBe(`/candidates/${ID}/edit`);
    cards.set(ID, card(false));
    await act(async () => {
      await client.refetchQueries();
    });
    await waitFor(() => expect(link()).toBeNull());
  });

  it('offers «Додати до вакансії» only with canAddToVacancy, before the other actions, and opens the picker of the candidate vertical [STORY-CAND-03-1]', async () => {
    const name = copy.actions.addToVacancy;
    cards.set(
      ID,
      ok({
        ...buildCard(ID, NAME, twoApps),
        canEdit: true,
        canDelete: true,
        canAddToVacancy: true,
        canSubmitToPosition: false,
      }),
    );
    mount();
    await ready(NAME);
    const add = screen.getByRole('button', { name });
    const edit = screen.getByRole('link', { name: copy.actions.edit });
    expect(add.parentElement).toBe(edit.parentElement);
    expect(
      add.compareDocumentPosition(edit) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    fireEvent.click(add);
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByRole('heading', {
        name: messages.applications.add.title,
      }),
    ).toBeDefined();
    await waitFor(() => expect(requests).toContain('/api/v1/vacancies'));
  });

  it('shows no add action without the server permission [STORY-CAND-03-1]', async () => {
    mount();
    await ready(NAME);
    expect(
      screen.queryByRole('button', { name: copy.actions.addToVacancy }),
    ).toBeNull();
  });

  it('puts «Редагувати» before «Видалити» in the header actions [D159, D65]', async () => {
    cards.set(
      ID,
      ok({ ...buildCard(ID, NAME, twoApps), canEdit: true, canDelete: true }),
    );
    mount();
    await ready(NAME);
    const edit = screen.getByRole('link', { name: copy.actions.edit });
    const remove = screen.getByRole('button', { name: copy.actions.delete });
    expect(edit.parentElement).toBe(remove.parentElement);
    expect(
      edit.compareDocumentPosition(remove) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('renders header, strip, selector, stepper, feed and profile with no placeholder controls', async () => {
    const { container } = mount();
    await ready(NAME);
    await waitFor(() => expect(ids()).toEqual(['5', '4']));
    expect(screen.getByText('V-0001 · Вакансія 1')).toBeTruthy();
    expect(
      screen.getByRole<HTMLSelectElement>('combobox', {
        name: copy.card.application,
      }).value,
    ).toBe(appId(1));
    expect(
      container
        .querySelector('[data-view="full"] [aria-current="step"]')
        ?.getAttribute('data-stage'),
    ).toBe('IN_WORK');
    expect(
      screen.getByRole('heading', { level: 2, name: copy.history.title }),
    ).toBeTruthy();
    expect(
      screen.getByRole('heading', { level: 2, name: copy.card.tabs.profile }),
    ).toBeTruthy();
    expect(
      screen.getByRole('heading', { level: 2, name: copy.cv.title }),
    ).toBeTruthy();
    expect(
      container.querySelector('[role="tab"], [role="tablist"]'),
    ).toBeNull();
    expect(container.textContent).not.toContain('Редагувати');
    expect(screen.getByRole('button', { name: 'Поділитися' })).toBeTruthy();
    const named = [
      ...container.querySelectorAll('button, [role="radio"], select, a'),
    ];
    expect(named.length).toBeGreaterThan(0);
    for (const element of named)
      expect(
        element.getAttribute('aria-label') ||
          element.textContent?.trim() ||
          element.getAttribute('id'),
      ).toBeTruthy();
    expect(screen.getAllByRole('radio', { name: /.+/ }).length).toBe(
      named.filter((item) => item.getAttribute('role') === 'radio').length,
    );
  });

  it('shows a skeleton while the card is pending and no data', async () => {
    cards.set(ID, () => 'hold');
    mount();
    const status = await screen.findByRole('status');
    expect(status.textContent).toBe(copy.card.loading);
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
    expect(ids()).toHaveLength(0);
  });

  it('shows a card error with a live retry and recovers', async () => {
    cards.set(ID, () => json({ code: 'INTERNAL' }, 500));
    mount();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(messages.states.errorTitle);
    cards.set(ID, ok(buildCard(ID, NAME, twoApps)));
    fireEvent.click(
      within(alert).getByRole('button', { name: messages.common.retry }),
    );
    await ready(NAME);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the neutral not-found state for a denied card without any name', async () => {
    cards.set(ID, () => json({ code: 'NOT_FOUND' }, 404));
    const { container } = mount();
    await screen.findByText(messages.errors.notFoundTitle);
    expect(container.textContent).not.toContain(NAME);
    expect(ids()).toHaveLength(0);
    expect(refresh).toHaveBeenCalled();
  });

  it('removes header, profile and feed already painted when a later read is denied', async () => {
    mount();
    await ready(NAME);
    await waitFor(() => expect(ids()).toHaveLength(2));
    cards.set(ID, () => json({ code: 'FORBIDDEN' }, 403));
    await act(async () => {
      await client
        .fetchQuery({ ...candidateCardQuery(ID), retry: false })
        .catch((error: unknown) => expect(error).toBeInstanceOf(ApiError));
    });
    await screen.findByText(messages.errors.notFoundTitle);
    expect(document.body.textContent).not.toContain(NAME);
    expect(document.body.textContent).not.toContain('a@example.com');
    expect(ids()).toHaveLength(0);
  });

  it('closes the whole view when the verified grants change', async () => {
    const view = mount();
    await ready(NAME);
    view.update({ effective: grantsFor([OTHER]) });
    await screen.findByText(messages.errors.notFoundTitle);
    expect(document.body.textContent).not.toContain(NAME);
    expect(ids()).toHaveLength(0);
  });

  it('never shows the previous candidate while a different identity loads', async () => {
    const view = mount();
    await ready(NAME);
    cards.set(OTHER, () => 'hold');
    view.update({ id: OTHER });
    expect(document.body.textContent).not.toContain(NAME);
    expect(ids()).toHaveLength(0);
    await waitFor(() => expect(heldCards).toHaveLength(1));
    await act(async () => {
      for (const item of heldCards.splice(0))
        item.resolve(json(buildCard(item.id, 'Інший Кандидат', twoApps)));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await ready('Інший Кандидат');
    expect(document.body.textContent).not.toContain(NAME);
  });

  it('applies the same 100-application cap to the selector, strip and stepper', async () => {
    const many = Array.from({ length: 101 }, (_, index) =>
      application(
        index + 1,
        index === 100 ? 'OFFER' : 'IN_WORK',
        `V-${String(index + 1).padStart(4, '0')}`,
      ),
    );
    cards.set(ID, ok(buildCard(ID, NAME, many)));
    const { container } = mount({ requested: appId(101) });
    await ready(NAME);
    const select = screen.getByRole<HTMLSelectElement>('combobox');
    expect(select.options).toHaveLength(100);
    expect(select.value).toBe(appId(1));
    expect(screen.getAllByText('V-0001 · Вакансія 1').length).toBeGreaterThan(
      0,
    );
    expect(container.textContent).not.toContain('V-0101');
    expect(
      container
        .querySelector('[data-view="full"] [aria-current="step"]')
        ?.getAttribute('data-stage'),
    ).toBe('IN_WORK');
  });

  it.each([
    ['hidden', appId(99)],
    ['malformed', 'not-a-uuid'],
    ['repeated', [appId(1), appId(2)]],
  ])(
    'falls back to the first application for a %s request without acknowledging it',
    async (_name, requested) => {
      const { container } = mount({ requested });
      await ready(NAME);
      expect(screen.getByRole<HTMLSelectElement>('combobox').value).toBe(
        appId(1),
      );
      expect(container.textContent).not.toContain('not-a-uuid');
      expect(container.innerHTML).not.toContain(appId(99));
    },
  );

  it('keeps selector, strip and stepper in step when the visible application changes', async () => {
    const onChange = vi.fn();
    const { container } = mount({ onApplicationChange: onChange });
    await ready(NAME);
    fireEvent.change(screen.getByRole('combobox'), {
      target: { value: appId(2) },
    });
    expect(onChange).toHaveBeenCalledWith(appId(2));
    expect(screen.getAllByText('V-0002 · Вакансія 2').length).toBeGreaterThan(
      0,
    );
    expect(
      container
        .querySelector('[data-view="full"] [aria-current="step"]')
        ?.getAttribute('data-stage'),
    ).toBe('OFFER');
  });

  it('shows Info or History on small screens and everything at desktop width', async () => {
    mount();
    await ready(NAME);
    const info = screen.getByText('V-0001 · Вакансія 1').closest('dl');
    const feed = screen.getByRole('heading', { name: copy.history.title });
    const profile = screen.getByRole('heading', {
      level: 2,
      name: copy.card.tabs.profile,
    });
    expect(info && hiddenOnMobile(info)).toBe(false);
    expect(hiddenOnMobile(profile)).toBe(false);
    expect(hiddenOnMobile(feed)).toBe(true);
    fireEvent.click(
      screen.getByRole('radio', { name: copy.card.tabs.history }),
    );
    expect(info && hiddenOnMobile(info)).toBe(true);
    expect(hiddenOnMobile(profile)).toBe(true);
    expect(hiddenOnMobile(feed)).toBe(false);
  });

  it('resets filter, tab and selection together when the local state is cleared', async () => {
    mount();
    await ready(NAME);
    fireEvent.click(
      screen.getByRole('radio', { name: copy.card.tabs.history }),
    );
    fireEvent.click(
      screen.getByRole('radio', { name: copy.history.filters.stages }),
    );
    fireEvent.change(screen.getByRole('combobox'), {
      target: { value: appId(2) },
    });
    expect(
      screen
        .getByRole('radio', { name: copy.history.filters.stages })
        .getAttribute('aria-checked'),
    ).toBe('true');
    const options = captured.options as AccessOptions;
    act(() => {
      void options.clearLocal();
    });
    expect(
      screen
        .getByRole('radio', { name: copy.history.filters.all })
        .getAttribute('aria-checked'),
    ).toBe('true');
    expect(screen.getByRole<HTMLSelectElement>('combobox').value).toBe(
      appId(1),
    );
    expect(
      screen
        .getByRole('radio', { name: copy.card.tabs.info })
        .getAttribute('aria-checked'),
    ).toBe('true');
  });

  it('keeps the same nodes and focus when the history filter changes', async () => {
    mount();
    const heading = await ready(NAME);
    await waitFor(() => expect(ids()).toHaveLength(2));
    const stages = screen.getByRole('radio', {
      name: copy.history.filters.stages,
    });
    stages.focus();
    fireEvent.click(stages);
    expect(screen.queryByText(copy.card.loading)).toBeNull();
    expect(document.activeElement).toBe(stages);
    expect(screen.getByRole('heading', { level: 1 })).toBe(heading);
    await waitFor(() =>
      expect(stages.getAttribute('aria-checked')).toBe('true'),
    );
    expect(document.activeElement).toBe(stages);
    expect(screen.getByRole('heading', { level: 1 })).toBe(heading);
    expect(document.body.textContent?.includes(copy.card.loading)).toBe(false);
  });

  it('moves focus to the card heading after a successful card retry', async () => {
    cards.set(ID, () => json({ code: 'INTERNAL' }, 500));
    mount();
    const alert = await screen.findByRole('alert');
    cards.set(ID, ok(buildCard(ID, NAME, twoApps)));
    fireEvent.click(
      within(alert).getByRole('button', { name: messages.common.retry }),
    );
    const heading = await ready(NAME);
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  it('shows the skeleton with one status when the session is lost', async () => {
    cards.set(ID, () => json({ code: 'SESSION_EXPIRED' }, 401));
    mount();
    await waitFor(() => expect(screen.getAllByRole('status')).toHaveLength(1));
    expect(screen.getByRole('status').textContent).toBe(copy.card.loading);
    expect(document.body.textContent).not.toContain(
      messages.errors.notFoundTitle,
    );
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  });

  it('keeps the card and shows a compact history retry when only the history refetch fails', async () => {
    mount();
    await ready(NAME);
    await waitFor(() => expect(ids()).toHaveLength(2));
    historyStatus = 500;
    await act(async () => {
      await client.refetchQueries({
        queryKey: candidateHistoryQuery(ID, 'all').queryKey,
        exact: true,
      });
    });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(copy.history.error);
    expect(screen.getByRole('heading', { level: 1, name: NAME })).toBeTruthy();
    expect(ids()).toHaveLength(2);
    historyStatus = 200;
    fireEvent.click(
      within(alert).getByRole('button', { name: copy.history.retry }),
    );
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('keeps the painted card when a background card refetch fails', async () => {
    mount();
    await ready(NAME);
    cards.set(ID, () => json({ code: 'INTERNAL' }, 500));
    await act(async () => {
      await client.refetchQueries({
        queryKey: candidateCardQuery(ID).queryKey,
        exact: true,
      });
    });
    expect(screen.getByRole('heading', { level: 1, name: NAME })).toBeTruthy();
    expect(screen.queryByText(copy.card.loading)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(messages.errors.notFoundTitle)).toBeNull();
  });
});

describe('delete action on the card [STORY-CAND-DEL-1]', () => {
  const name = messages.candidates.actions.delete;

  it('shows no action without the server permission', async () => {
    mount();
    await ready(NAME);
    expect(screen.queryByRole('button', { name })).toBeNull();
  });

  it('opens the confirmation from the header when the server allows it', async () => {
    cards.set(ID, () =>
      json({ ...buildCard(ID, NAME, twoApps), canDelete: true }),
    );
    mount();
    await ready(NAME);
    fireEvent.click(screen.getByRole('button', { name }));
    const dialog = await screen.findByRole('alertdialog');
    expect(
      within(dialog).getByRole('heading', {
        name: messages.candidates.delete.title,
      }),
    ).toBeDefined();
    expect(within(dialog).getByText(NAME)).toBeDefined();
  });

  it('stops reading after the delete, keeps nothing and shows not found on return', async () => {
    cards.set(ID, () =>
      json({ ...buildCard(ID, NAME, twoApps), canDelete: true }),
    );
    const view = mount();
    await ready(NAME);
    fireEvent.click(screen.getByRole('button', { name }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.change(within(dialog).getByRole('textbox'), {
      target: { value: 'Дубль' },
    });
    const before = requests.length;
    fireEvent.click(
      within(dialog).getByRole('button', {
        name: messages.candidates.delete.confirm,
      }),
    );
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(requests.slice(before)).toEqual([`/api/v1/candidates/${ID}/delete`]);
    expect(screen.queryByText(NAME)).toBeNull();
    expect(
      client.getQueryData(candidateCardQuery(ID).queryKey),
    ).toBeUndefined();
    expect(
      client.getQueryData(candidateHistoryQuery(ID, 'all').queryKey),
    ).toBeUndefined();

    view.unmount();
    render(tree({}));
    await screen.findByText(messages.errors.notFoundTitle);
    expect(screen.queryByText(NAME)).toBeNull();
    expect(requests.slice(before)).toHaveLength(1);
  });
});

it.each([
  ['resolve', 'grants'],
  ['reject', 'grants'],
  ['resolve', 'actor'],
  ['reject', 'actor'],
  ['resolve', 'session'],
  ['reject', 'session'],
  ['resolve', 'candidate'],
  ['reject', 'candidate'],
  ['resolve', 'unmount'],
  ['reject', 'unmount'],
] as const)(
  'suppresses clipboard %s after %s retirement',
  async (settlement, retirement) => {
    let settle: () => void = () => undefined;
    const pending = new Promise<void>((resolve, reject) => {
      settle = () =>
        settlement === 'resolve' ? resolve() : reject(new Error('denied'));
    });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => pending },
    });
    const success = vi.spyOn(toast, 'success');
    const view = mount();
    await ready(NAME);
    fireEvent.click(screen.getByRole('button', { name: copy.actions.share }));
    await act(async () => {
      if (retirement === 'grants')
        view.update({ effective: grantsFor([OTHER]) });
      else if (retirement === 'candidate') view.update({ id: OTHER });
      else if (retirement === 'unmount') view.unmount();
      else if (retirement === 'actor')
        client.setQueryData(
          queryKeys.me(),
          meSchema.parse({
            user: {
              id: OTHER,
              email: 'other@fixture.test',
              fullName: 'Other',
              timezone: 'Europe/Kyiv',
            },
            roles: [],
            mfaRequired: false,
            grants,
          }),
        );
      else
        client
          .getQueryCache()
          .find({ queryKey: queryKeys.candidate(ID), exact: true })
          ?.setState({
            error: new ApiError(401, 'SESSION_EXPIRED'),
            status: 'error',
          });
    });
    await act(async () => {
      settle();
      await pending.catch(() => undefined);
    });
    expect(success).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('textbox', { name: copy.share.linkLabel }),
    ).toBeNull();
  },
);

it.each(['grants', 'actor', 'session', 'mfa', 'read403', 'read404'] as const)(
  'does not send a held close after %s retirement',
  async (retirement) => {
    cards.set(
      ID,
      ok(
        buildCard(ID, NAME, [
          { ...application(1, 'NEW', 'V-0001'), canWithdraw: true },
        ]),
      ),
    );
    const view = mount();
    await ready(NAME);
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const cancellation = vi
      .spyOn(client, 'cancelQueries')
      .mockImplementationOnce(() => held);
    fireEvent.click(screen.getByRole('button', { name: copy.close.withdraw }));
    const confirm = await screen.findByRole('button', {
      name: copy.close.withdrawConfirm,
    });
    fireEvent.click(confirm);
    await act(async () => {
      if (retirement === 'grants')
        view.update({ effective: grantsFor([OTHER]) });
      else if (retirement === 'actor')
        client.setQueryData(
          queryKeys.me(),
          meSchema.parse({
            user: {
              id: OTHER,
              email: 'other@fixture.test',
              fullName: 'Other',
              timezone: 'Europe/Kyiv',
            },
            roles: [],
            mfaRequired: false,
            grants,
          }),
        );
      else
        client
          .getQueryCache()
          .find({ queryKey: queryKeys.candidate(ID), exact: true })
          ?.setState({
            error: new ApiError(
              retirement === 'read403'
                ? 403
                : retirement === 'read404'
                  ? 404
                  : 401,
              retirement === 'mfa'
                ? 'MFA_REQUIRED'
                : retirement === 'session'
                  ? 'SESSION_EXPIRED'
                  : 'DENIED',
            ),
            status: 'error',
          });
    });
    await act(async () => {
      release();
      await held;
    });
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).endsWith('/withdraw')),
    ).toBe(false);
    cancellation.mockRestore();
  },
);

const closeableCard = (active = true) =>
  buildCard(
    ID,
    NAME,
    [1, 2].map((n) => ({
      ...application(n, 'NEW', `V-000${n}`),
      canWithdraw: active,
      canReactivate: false,
      canManageInterview: false,
    })),
  );
const closedReply = () =>
  json({
    id: appId(1),
    candidateId: ID,
    vacancyId: VACANCY,
    verticalId: OTHER,
    positionId: null,
    stage: 'WITHDRAWN',
    ownerId: PERSON,
    sourcerId: PERSON,
    sourceType: 'DIRECT',
    version: 2,
    stageEnteredAt: '2026-11-20T08:00:00.000Z',
    createdAt: '2026-11-20T08:00:00.000Z',
  });

it('disposes a requested selection draft and opens a fresh empty form', async () => {
  cards.set(ID, ok(closeableCard()));
  const view = mount({ requested: appId(1) });
  await ready(NAME);
  fireEvent.click(screen.getByRole('button', { name: copy.close.withdraw }));
  const input = await screen.findByRole('textbox');
  fireEvent.change(input, { target: { value: 'Private draft' } });
  view.update({ requested: appId(2) });
  await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: copy.close.withdraw }));
  expect((await screen.findByRole('textbox')).textContent).toBe('');
});

it.each([
  'selection',
  'candidate',
  'unmount',
  'actor',
  'grants',
  'session',
] as const)(
  'invalidates original targets after late POST retired by %s',
  async (retirement) => {
    cards.set(ID, ok(closeableCard()));
    const normal = fetchMock.getMockImplementation();
    let finish: (response: Response) => void = () => undefined;
    const held = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    fetchMock.mockImplementation((input, init) =>
      String(input).endsWith('/withdraw')
        ? held
        : normal
          ? normal(input, init)
          : Promise.reject(new Error('missing transport')),
    );
    const view = mount({ requested: appId(1) });
    await ready(NAME);
    const invalidations = vi.spyOn(client, 'invalidateQueries');
    const success = vi.spyOn(toast, 'success');
    fireEvent.click(screen.getByRole('button', { name: copy.close.withdraw }));
    fireEvent.click(
      await screen.findByRole('button', { name: copy.close.withdrawConfirm }),
    );
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([url]) => String(url).endsWith('/withdraw')),
      ).toBe(true),
    );
    await act(async () => {
      if (retirement === 'selection') view.update({ requested: appId(2) });
      else if (retirement === 'candidate') view.update({ id: OTHER });
      else if (retirement === 'unmount') view.unmount();
      else if (retirement === 'grants')
        view.update({ effective: grantsFor([OTHER]) });
      else if (retirement === 'actor')
        client.setQueryData(
          queryKeys.me(),
          meSchema.parse({
            user: {
              id: OTHER,
              email: 'other@fixture.test',
              fullName: 'Other',
              timezone: 'Europe/Kyiv',
            },
            roles: [],
            mfaRequired: false,
            grants,
          }),
        );
      else
        client
          .getQueryCache()
          .find({ queryKey: queryKeys.candidate(ID), exact: true })
          ?.setState({
            error: new ApiError(401, 'SESSION_EXPIRED'),
            status: 'error',
          });
    });
    await act(async () => {
      finish(closedReply());
      await held;
    });
    await waitFor(() =>
      expect(
        invalidations.mock.calls.some(
          ([filters]) =>
            JSON.stringify(filters?.queryKey) ===
            JSON.stringify(queryKeys.candidate(ID)),
        ),
      ).toBe(true),
    );
    expect(success).not.toHaveBeenCalled();
    expect(screen.queryByRole('textbox')).toBeNull();
  },
);

it('cancels a held detail GET started during POST even when transport ignores AbortSignal', async () => {
  cards.set(ID, ok(closeableCard()));
  const normal = fetchMock.getMockImplementation();
  let finish: (response: Response) => void = () => undefined;
  const held = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  fetchMock.mockImplementation((input, init) =>
    String(input).endsWith('/withdraw')
      ? held
      : normal
        ? normal(input, init)
        : Promise.reject(new Error('missing transport')),
  );
  mount({ requested: appId(1) });
  await ready(NAME);
  fireEvent.click(screen.getByRole('button', { name: copy.close.withdraw }));
  fireEvent.click(
    await screen.findByRole('button', { name: copy.close.withdrawConfirm }),
  );
  await waitFor(() =>
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).endsWith('/withdraw')),
    ).toBe(true),
  );
  cards.set(ID, () => 'hold');
  const oldRead = client.refetchQueries({
    queryKey: queryKeys.candidate(ID),
    exact: true,
  });
  await waitFor(() => expect(heldCards).toHaveLength(1));
  cards.set(ID, ok(closeableCard(false)));
  await act(async () => {
    finish(closedReply());
    await held;
  });
  await waitFor(() =>
    expect(
      screen.queryByRole('button', { name: copy.close.withdraw }),
    ).toBeNull(),
  );
  await act(async () => {
    heldCards.splice(0)[0]?.resolve(json(closeableCard()));
    await oldRead;
  });
  expect(
    screen.queryByRole('button', { name: copy.close.withdraw }),
  ).toBeNull();
});

it('preserves a healthy close draft on ordinary callback and DTO rerender', async () => {
  cards.set(ID, ok(closeableCard()));
  const view = mount({ requested: appId(1) });
  await ready(NAME);
  fireEvent.click(screen.getByRole('button', { name: copy.close.withdraw }));
  fireEvent.change(await screen.findByRole('textbox'), {
    target: { value: 'Healthy draft' },
  });
  view.update({ requested: appId(1), onApplicationChange: () => undefined });
  await act(async () => {
    client.setQueryData(queryKeys.candidate(ID), closeableCard());
  });
  expect(screen.getByRole('textbox').textContent).toBe('Healthy draft');
});

it('clears an already visible share fallback on verified grant denial', async () => {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: () => Promise.reject(new Error('denied')) },
  });
  const view = mount();
  await ready(NAME);
  fireEvent.click(screen.getByRole('button', { name: copy.actions.share }));
  await screen.findByRole('textbox', { name: copy.share.linkLabel });
  view.update({ effective: grantsFor([OTHER]) });
  await waitFor(() =>
    expect(
      screen.queryByRole('textbox', { name: copy.share.linkLabel }),
    ).toBeNull(),
  );
});

it('keeps a newer share locked when an older clipboard promise settles', async () => {
  const resolves: (() => void)[] = [];
  const writeText = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        resolves.push(resolve);
      }),
  );
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  });
  const success = vi.spyOn(toast, 'success');
  const hook = renderHook(() =>
    useShareLink(`/vacancies/${VACANCY}`, messages.vacancies.shareCopied),
  );
  let first: Promise<void> = Promise.resolve();
  let second: Promise<void> = Promise.resolve();
  act(() => {
    first = hook.result.current.copy();
  });
  act(() => {
    hook.result.current.retire();
    second = hook.result.current.copy();
  });
  await act(async () => {
    resolves[0]?.();
    await first;
  });
  expect(hook.result.current.copying).toBe(true);
  await act(async () => {
    await hook.result.current.copy();
  });
  expect(writeText).toHaveBeenCalledTimes(2);
  expect(writeText).toHaveBeenLastCalledWith(
    new URL(`/vacancies/${VACANCY}`, window.location.origin).href,
  );
  await act(async () => {
    resolves[1]?.();
    await second;
  });
  expect(success).toHaveBeenCalledTimes(1);
});

it('does not resurrect private fields when an application disappears and later returns', async () => {
  cards.set(ID, ok(closeableCard()));
  mount({ requested: appId(1) });
  await ready(NAME);
  fireEvent.click(screen.getByRole('button', { name: copy.close.withdraw }));
  fireEvent.change(await screen.findByRole('textbox'), {
    target: { value: 'Removed draft' },
  });
  await act(async () => {
    client.setQueryData(queryKeys.candidate(ID), buildCard(ID, NAME, []));
  });
  expect(screen.queryByRole('textbox')).toBeNull();
  await act(async () => {
    client.setQueryData(queryKeys.candidate(ID), closeableCard());
  });
  expect(screen.queryByRole('textbox')).toBeNull();
});

it.each(['denied', 'network'] as const)(
  'ignores a late %s failure after selection retirement',
  async (failure) => {
    cards.set(ID, ok(closeableCard()));
    const normal = fetchMock.getMockImplementation();
    let resolve: (response: Response) => void = () => undefined;
    let reject: (error: Error) => void = () => undefined;
    const held = new Promise<Response>((ok, fail) => {
      resolve = ok;
      reject = fail;
    });
    fetchMock.mockImplementation((input, init) =>
      String(input).endsWith('/withdraw')
        ? held
        : normal
          ? normal(input, init)
          : Promise.reject(new Error('missing transport')),
    );
    const view = mount({ requested: appId(1) });
    await ready(NAME);
    fireEvent.click(screen.getByRole('button', { name: copy.close.withdraw }));
    fireEvent.click(
      await screen.findByRole('button', { name: copy.close.withdrawConfirm }),
    );
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([url]) => String(url).endsWith('/withdraw')),
      ).toBe(true),
    );
    view.update({ requested: appId(2) });
    await act(async () => {
      if (failure === 'denied') resolve(json({ code: 'FORBIDDEN' }, 403));
      else reject(new TypeError('offline'));
      await held.catch(() => undefined);
    });
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByText(copy.close.error.forbidden)).toBeNull();
    expect(screen.queryByText(copy.close.error.network)).toBeNull();
  },
);

it.each(['withdraw', 'reject'] as const)(
  'retires %s membership event loss before observer delivery',
  async (kind) => {
    const eligible = () =>
      buildCard(
        ID,
        NAME,
        [1, 2].map((n) => ({
          ...application(n, 'NEW', `V-000${n}`),
          canReject: true,
          canWithdraw: true,
          canReactivate: false,
          subState: null,
          meetLinkStored: false,
          onBehalf: false,
          actions: [],
        })),
      );
    cards.set(ID, ok(eligible()));
    const normal = fetchMock.getMockImplementation();
    fetchMock.mockImplementation((input, init) =>
      String(input).endsWith('/rejection-reasons')
        ? Promise.resolve(
            json({
              items: [
                { code: 'NOT_FIT', label: 'Reason', requiresComment: false },
              ],
            }),
          )
        : normal
          ? normal(input, init)
          : Promise.reject(new Error('missing transport')),
    );
    const view = mount({ requested: appId(1) });
    await ready(NAME);
    fireEvent.click(screen.getByRole('button', { name: copy.close[kind] }));
    fireEvent.change(await screen.findByRole('textbox'), {
      target: { value: 'Private transient draft' },
    });
    if (kind === 'reject') {
      const choice = await screen.findByRole('combobox');
      await waitFor(() => expect(choice.getAttribute('disabled')).toBeNull());
      fireEvent.keyDown(choice, { key: 'Enter' });
      fireEvent.click(await screen.findByRole('option', { name: 'Reason' }));
    }
    let release: () => void = () => undefined;
    const cancel = new Promise<void>((resolve) => {
      release = resolve;
    });
    const cancellation = vi
      .spyOn(client, 'cancelQueries')
      .mockImplementationOnce(() => cancel);
    const success = vi.spyOn(toast, 'success');
    fireEvent.click(
      screen.getByRole('button', {
        name:
          kind === 'reject'
            ? copy.close.rejectConfirm
            : copy.close.withdrawConfirm,
      }),
    );
    await act(async () => {
      client.setQueryData(queryKeys.candidate(ID), buildCard(ID, NAME, []));
      client.setQueryData(queryKeys.candidate(ID), eligible());
    });
    expect(screen.queryByRole('textbox')).toBeNull();
    await act(async () => {
      release();
      await cancel;
    });
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).endsWith(`/${kind}`)),
    ).toBe(false);
    expect(success).not.toHaveBeenCalled();
    cancellation.mockRestore();
    view.unmount();
  },
);

it.each(['version', 'eligibility'] as const)(
  'latches membership event %s loss and restoration in one batch',
  async (change) => {
    cards.set(ID, ok(closeableCard()));
    mount({ requested: appId(1) });
    await ready(NAME);
    fireEvent.click(screen.getByRole('button', { name: copy.close.withdraw }));
    fireEvent.change(await screen.findByRole('textbox'), {
      target: { value: 'Private version draft' },
    });
    let release: () => void = () => undefined;
    const cancel = new Promise<void>((resolve) => {
      release = resolve;
    });
    const cancellation = vi
      .spyOn(client, 'cancelQueries')
      .mockImplementationOnce(() => cancel);
    const success = vi.spyOn(toast, 'success');
    fireEvent.click(
      screen.getByRole('button', { name: copy.close.withdrawConfirm }),
    );
    await act(async () => {
      const changed = closeableCard();
      client.setQueryData(queryKeys.candidate(ID), {
        ...changed,
        applications: changed.applications.map((item) =>
          item.id === appId(1)
            ? {
                ...item,
                ...(change === 'version'
                  ? { version: item.version + 1 }
                  : { canWithdraw: false }),
              }
            : item,
        ),
      });
      client.setQueryData(queryKeys.candidate(ID), closeableCard());
    });
    expect(screen.queryByRole('textbox')).toBeNull();
    await act(async () => {
      release();
      await cancel;
    });
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).endsWith('/withdraw')),
    ).toBe(false);
    expect(success).not.toHaveBeenCalled();
    cancellation.mockRestore();
  },
);

it.each([
  'version',
  'applicationRemoval',
  'candidate',
  'candidate404',
  'actor',
  'grants',
  'selection',
] as const)(
  'retains terminal feedback across deferred 409 refetch control %s',
  async (change) => {
    const { notifyManager } = await import('@tanstack/react-query');
    cards.set(ID, ok(closeableCard()));
    const normal = fetchMock.getMockImplementation();
    fetchMock.mockImplementation((input, init) =>
      String(input).endsWith('/withdraw')
        ? Promise.resolve(json({ code: 'STALE_STATE' }, 409))
        : normal
          ? normal(input, init)
          : Promise.reject(new Error('missing transport')),
    );
    const view = mount({ requested: appId(1) });
    await ready(NAME);
    fireEvent.click(screen.getByRole('button', { name: copy.close.withdraw }));
    fireEvent.change(await screen.findByRole('textbox'), {
      target: { value: 'Terminal synthetic private draft' },
    });
    cards.set(ID, () => 'hold');
    fireEvent.click(
      screen.getByRole('button', { name: copy.close.withdrawConfirm }),
    );
    await screen.findByText(copy.close.error.stale);
    await waitFor(() => expect(heldCards.length).toBeGreaterThan(0));
    const before = {
      feedback: !!screen.queryByText(copy.close.error.stale),
      privateField: !!screen.queryByRole('textbox'),
    };
    await act(async () => {
      if (change === 'candidate') view.update({ id: OTHER });
      else if (change === 'selection') view.update({ requested: appId(2) });
      else if (change === 'grants')
        view.update({ effective: grantsFor([OTHER]) });
      else if (change === 'actor') {
        const me = client.getQueryData<Me>(queryKeys.me())!;
        client.setQueryData(queryKeys.me(), {
          ...me,
          user: { ...me.user, id: OTHER },
        });
      }
      const canonical =
        change === 'applicationRemoval'
          ? buildCard(ID, NAME, [])
          : {
              ...closeableCard(false),
              applications: closeableCard(false).applications.map((a) => ({
                ...a,
                version: a.version + 1,
              })),
            };
      cards.set(
        ID,
        change === 'candidate404'
          ? () => json({ code: 'NOT_FOUND' }, 404)
          : ok(canonical),
      );
      for (const held of heldCards.splice(0))
        held.resolve(
          change === 'candidate404'
            ? json({ code: 'NOT_FOUND' }, 404)
            : json(canonical),
        );
      await new Promise<void>((resolve) => notifyManager.schedule(resolve));
    });
    await act(async () => {
      await new Promise<void>((resolve) => notifyManager.schedule(resolve));
    });
    const after = {
      feedback: !!screen.queryByText(copy.close.error.stale),
      privateField: !!screen.queryByRole('textbox'),
      safeClose: !!screen.queryByRole('button', {
        name: messages.common.close,
      }),
    };
    expect(before).toEqual({ feedback: true, privateField: false });
    expect(after.privateField).toBe(false);
    expect(after.feedback).toBe(change === 'version');
    if (change === 'version') {
      expect(screen.queryByRole('combobox')).toBeNull();
      expect(
        screen.queryByRole('button', { name: copy.close.withdrawConfirm }),
      ).toBeNull();
      expect(
        screen.queryByRole('button', { name: messages.common.retry }),
      ).toBeNull();
      expect(screen.queryByText('Terminal synthetic private draft')).toBeNull();
      fireEvent.click(
        screen.getByRole('button', {
          name: messages.common.close,
        }),
      );
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      expect(document.activeElement).toBe(await ready(NAME));
    }
  },
);

it('keeps the opening version when the lazy shell mounts after a refreshed eligible version', async () => {
  cards.set(ID, ok(closeableCard()));
  const view = mount({ requested: appId(1) });
  await ready(NAME);
  lazyOpening.held = true;
  fireEvent.click(screen.getByRole('button', { name: copy.close.withdraw }));
  expect(screen.queryByRole('textbox')).toBeNull();
  await act(async () => {
    const fresh = closeableCard();
    client.setQueryData(queryKeys.candidate(ID), {
      ...fresh,
      applications: fresh.applications.map((item) => ({
        ...item,
        version: item.version + 1,
      })),
    });
  });
  lazyOpening.held = false;
  view.update({ requested: appId(1) });
  await screen.findByText(copy.close.error.stale);
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(
    screen.queryByRole('button', { name: copy.close.withdrawConfirm }),
  ).toBeNull();
  expect(
    screen.getByRole('button', { name: messages.common.close }),
  ).not.toBeNull();
  expect(
    fetchMock.mock.calls.some(([url]) => String(url).endsWith('/withdraw')),
  ).toBe(false);
});

it('freezes the former opening facts while the lazy boundary is held', async () => {
  const initial = {
    ...buildCard(ID, NAME, twoApps),
    canSetFormerEmployee: true,
    formerEmployee: false,
  };
  cards.set(ID, ok(initial));
  const view = mount();
  await ready(NAME);
  lazyOpening.held = true;
  const trigger = screen.getAllByRole('button', { name: copy.actions.more })[0];
  if (!trigger) throw new Error('Missing action menu');
  fireEvent.keyDown(trigger, { key: 'Enter' });
  fireEvent.click(
    await screen.findByRole('menuitem', {
      name: copy.actions.setFormerEmployee,
    }),
  );
  expect(lazyOpening.opening).toMatchObject({
    candidateId: ID,
    version: 1,
    mode: 'set',
    allowed: true,
    formerEmployee: false,
  });
  const opening = lazyOpening.opening;
  await act(async () =>
    client.setQueryData(queryKeys.candidate(ID), { ...initial, version: 2 }),
  );
  view.update({});
  expect(lazyOpening.opening).toEqual(opening);
});

async function holdFormerOpening() {
  const initial = {
    ...buildCard(ID, NAME, twoApps),
    version: 4,
    canSetFormerEmployee: true,
    formerEmployee: false,
  };
  cards.set(ID, ok(initial));
  const view = mount();
  await ready(NAME);
  lazyOpening.held = true;
  const trigger = screen.getAllByRole('button', { name: copy.actions.more })[0];
  if (!trigger) throw new Error('Missing action menu');
  fireEvent.keyDown(trigger, { key: 'Enter' });
  fireEvent.click(
    await screen.findByRole('menuitem', {
      name: copy.actions.setFormerEmployee,
    }),
  );
  return { initial, view };
}
it.each(['version', 'capability', 'former'])(
  'retains %s transient history during held lazy opening',
  async (kind) => {
    const { initial, view } = await holdFormerOpening();
    await act(async () => {
      client.setQueryData(queryKeys.candidate(ID), {
        ...initial,
        ...(kind === 'version'
          ? { version: 5 }
          : kind === 'capability'
            ? { canSetFormerEmployee: false }
            : { formerEmployee: true }),
      });
      client.setQueryData(queryKeys.candidate(ID), initial);
    });
    expect(lazyOpening.history?.snapshot()).toBe('stale');
    lazyOpening.held = false;
    lazyOpening.probe = true;
    view.update({});
    expect((await screen.findByTestId('opening-failure')).textContent).toBe(
      'stale',
    );
  },
);
it.each([
  [403, 'FORBIDDEN'],
  [404, 'NOT_FOUND'],
  [401, 'MFA_REQUIRED'],
  [401, 'SESSION_EXPIRED'],
] as const)(
  'retires held history on %s/%s then restore',
  async (status, code) => {
    const { initial } = await holdFormerOpening();
    const history = lazyOpening.history;
    act(() => {
      client
        .getQueryCache()
        .find({ queryKey: queryKeys.candidate(ID) })
        ?.setState({ status: 'error', error: new ApiError(status, code) });
      client.setQueryData(queryKeys.candidate(ID), initial);
    });
    expect(history).toBeDefined();
    expect(history?.capture().isCurrent()).toBe(false);
  },
);
it('keeps benign pending history live and disposes failed chunk/unmount', async () => {
  const { initial, view } = await holdFormerOpening();
  const history = lazyOpening.history;
  act(() => {
    client.setQueryData(queryKeys.candidate(ID), { ...initial });
    client
      .getQueryCache()
      .find({ queryKey: queryKeys.candidate(ID) })
      ?.setState({ status: 'pending', data: undefined });
    client.setQueryData(queryKeys.candidate(ID), initial);
  });
  expect(history?.snapshot()).toBeNull();
  expect(history?.capture().isCurrent()).toBe(true);
  act(() => lazyOpening.failed?.());
  expect(history?.capture().isCurrent()).toBe(false);
  view.unmount();
  expect(history?.capture().isCurrent()).toBe(false);
});

it('disposes held opening on unmount without reviving after restored cache', async () => {
  const { initial, view } = await holdFormerOpening();
  const history = lazyOpening.history;
  expect(history?.capture().isCurrent()).toBe(true);
  view.unmount();
  client.setQueryData(queryKeys.candidate(ID), initial);
  expect(history?.capture().isCurrent()).toBe(false);
});
it('isolates close/reopen history from callbacks of the old generation', async () => {
  await holdFormerOpening();
  const history = lazyOpening.history;
  const oldClose = lazyOpening.close;
  const oldFailed = lazyOpening.failed;
  act(() => oldClose?.());
  expect(history?.capture().isCurrent()).toBe(false);
  const trigger = screen.getAllByRole('button', { name: copy.actions.more })[0];
  if (!trigger) throw new Error('Missing action menu');
  fireEvent.keyDown(trigger, { key: 'Enter' });
  fireEvent.click(
    await screen.findByRole('menuitem', {
      name: copy.actions.setFormerEmployee,
    }),
  );
  const next = lazyOpening.history;
  expect(next).not.toBe(history);
  expect(next?.capture().isCurrent()).toBe(true);
  act(() => {
    oldClose?.();
    oldFailed?.();
  });
  expect(next?.capture().isCurrent()).toBe(true);
});
it.each([
  ['submit', 'stale'],
  ['withdraw', 'stale'],
  ['submit', 'saved'],
] as const)(
  'blocks old application actions after %s answers %s until a card read succeeds [PIPE-02, D196]',
  async (path, outcome) => {
    const app = {
      ...application(1, 'IN_WORK', 'V-0001'),
      meetLinkStored: true,
      canReject: true,
      canWithdraw: true,
      actions: [
        {
          action: 'SUBMIT_TO_TL',
          to: 'SUBMITTED_TO_TL',
          onBehalf: false,
          undoWindow: null,
        },
      ],
    };
    const other = { ...application(2, 'NEW', 'V-0002'), canWithdraw: true };
    cards.set(ID, ok(buildCard(ID, NAME, [app, other])));
    const post = path === 'submit' ? '/submit-to-tl' : '/withdraw';
    const normal = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((input, init) =>
      String(input).endsWith(post)
        ? Promise.resolve(
            outcome === 'stale'
              ? json({ code: 'STALE_STATE' }, 409)
              : json({
                  id: appId(1),
                  candidateId: ID,
                  vacancyId: VACANCY,
                  verticalId: VACANCY,
                  positionId: null,
                  stage: 'SUBMITTED_TO_TL',
                  ownerId: PERSON,
                  sourcerId: PERSON,
                  sourceType: 'DIRECT',
                  version: 2,
                  stageEnteredAt: '2026-11-20T08:00:00.000Z',
                  createdAt: '2026-11-20T08:00:00.000Z',
                }),
          )
        : normal(input, init),
    );
    const pipeline = messages.applications.pipeline;
    const view = mount({ requested: appId(1) });
    await ready(NAME);
    const controls = () => [
      ...document.querySelectorAll<HTMLElement>(
        '[data-card-action="submit"], [data-close-action]',
      ),
    ];
    const usable = () =>
      controls().filter((element) => !element.closest('[aria-busy="true"]'));
    const [submit] = await screen.findAllByRole('button', {
      name: pipeline.actions.submit,
    });
    fireEvent.click(
      path === 'submit'
        ? submit!
        : screen.getByRole('button', { name: copy.close.withdraw }),
    );
    const dialog = within(
      await screen.findByRole(path === 'submit' ? 'dialog' : 'alertdialog'),
    );
    if (path === 'submit')
      for (const label of [pipeline.submit.notes, pipeline.submit.summary])
        fireEvent.change(dialog.getByLabelText(new RegExp(label)), {
          target: { value: 'Підсумок' },
        });
    else
      fireEvent.change(dialog.getByRole('textbox'), {
        target: { value: 'Відмовився від участі' },
      });
    cards.set(ID, () => 'hold');
    fireEvent.click(
      dialog.getByRole('button', {
        name:
          path === 'submit'
            ? pipeline.submit.confirm
            : copy.close.withdrawConfirm,
      }),
    );
    await waitFor(() => expect(heldCards).toHaveLength(1));
    if (outcome === 'stale')
      fireEvent.click(
        await screen.findByRole('button', { name: messages.common.close }),
      );
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(controls().length).toBeGreaterThan(0);
    expect(usable()).toHaveLength(0);
    for (const control of controls()) {
      expect(fireEvent.keyDown(control, { key: 'Enter' })).toBe(false);
      expect(fireEvent.keyDown(control, { key: 'Tab' })).toBe(true);
      expect(fireEvent.pointerDown(control)).toBe(false);
      fireEvent.click(control);
    }
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    act(() =>
      client.setQueryData(queryKeys.candidate(ID), (card: unknown) => card),
    );

    view.update({ requested: appId(2) });
    await waitFor(() => expect(controls().length).toBeGreaterThan(0));
    expect(usable()).toHaveLength(0);
    view.update({ requested: appId(1) });
    expect(usable()).toHaveLength(0);

    await act(async () =>
      heldCards.splice(0)[0]?.resolve(json({ code: 'INTERNAL' }, 500)),
    );
    cards.set(ID, () => json({ code: 'INTERNAL' }, 500));
    const retry = await screen.findByRole('button', {
      name: messages.common.retry,
    });
    expect(usable()).toHaveLength(0);
    cards.set(
      ID,
      ok(buildCard(ID, NAME, [{ ...app, version: 2, actions: [] }, other])),
    );
    fireEvent.click(retry);
    await waitFor(() => expect(usable().length).toBeGreaterThan(0));
    expect(
      screen.queryByRole('button', { name: messages.common.retry }),
    ).toBeNull();
  },
  20_000,
);
it('moves focus to the stage status when the fresh card removes the focused action [PIPE-02, D196]', async () => {
  const app = application(1, 'IN_WORK', 'V-0001');
  cards.set(ID, ok(buildCard(ID, NAME, [{ ...app, canWithdraw: true }])));
  mount();
  await ready(NAME);
  const button = await screen.findByRole('button', {
    name: copy.close.withdraw,
  });
  button.focus();
  cards.set(ID, () => 'hold');
  act(() => refreshApplicationCaches(client, ID, VACANCY));
  await waitFor(() => expect(heldCards).toHaveLength(1));
  expect(document.activeElement).toBe(button);
  const fresh = { ...app, version: 2, canWithdraw: false };
  await act(async () =>
    heldCards.splice(0)[0]?.resolve(json(buildCard(ID, NAME, [fresh]))),
  );
  await waitFor(() => expect(button.isConnected).toBe(false));
  await waitFor(() =>
    expect(document.activeElement?.hasAttribute('data-pipeline-status')).toBe(
      true,
    ),
  );
});
it.each(['an older cached card', 'no cached card'])(
  'keeps actions live when a write elsewhere is followed by hydration over %s [PIPE-02]',
  async (start) => {
    const card = buildCard(ID, NAME, [
      { ...application(1, 'IN_WORK', 'V-0001'), canWithdraw: true },
    ]);
    cards.set(ID, ok(card));
    const view = mount();
    await ready(NAME);
    await waitFor(() => expect(client.isFetching()).toBe(0));
    view.unmount();
    client.setDefaultOptions({ queries: { staleTime: 30_000 } });
    act(() => refreshApplicationCaches(client, ID, VACANCY));
    if (start === 'no cached card')
      client.removeQueries({ queryKey: queryKeys.candidate(ID), exact: true });
    const server = makeQueryClient(null);
    server.setQueryData(queryKeys.candidate(ID), card, {
      updatedAt: Date.now() + 1_000,
    });
    hydrate(client, dehydrate(server));
    const reads = requests.length;
    render(tree({}));
    const withdraw = await screen.findByRole('button', {
      name: copy.close.withdraw,
    });
    expect(withdraw.closest('[aria-busy="true"]')).toBeNull();
    expect(
      screen.queryByRole('button', { name: messages.common.retry }),
    ).toBeNull();
    expect(requests.slice(reads)).not.toContain(`/api/v1/candidates/${ID}`);
  },
);
it('opens the pipeline dialog from the panel and closes it on cancel', async () => {
  cards.set(
    ID,
    ok(
      buildCard(ID, NAME, [
        {
          ...application(1, 'IN_WORK', 'V-0001'),
          actions: [
            {
              action: 'SUBMIT_TO_TL',
              to: 'SUBMITTED_TO_TL',
              onBehalf: false,
              undoWindow: null,
            },
          ],
        },
      ]),
    ),
  );
  mount();
  await ready(NAME);
  expect(
    document.querySelector('[data-pipeline-status]')?.textContent,
  ).toContain(messages.applications.pipeline.status.inWork);
  fireEvent.click(
    screen.getAllByRole('button', {
      name: messages.applications.pipeline.actions.submit,
    })[0] as HTMLElement,
  );
  const dialog = await screen.findByRole('dialog');
  expect(dialog.textContent).toContain(
    messages.applications.pipeline.submit.title,
  );
  fireEvent.click(screen.getByRole('button', { name: messages.common.cancel }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

describe('ready screening message [D211]', () => {
  const LINK = 'https://meet.google.com/abc-defg-hij';
  const title = messages.applications.pipeline.message.title;
  const fresh = () =>
    buildCard(ID, NAME, [
      {
        ...application(1, 'NEW', 'V-0001'),
        canManageInterview: true,
        actions: [
          {
            action: 'START_SCREENING',
            to: 'IN_WORK',
            onBehalf: false,
            undoWindow: null,
          },
        ],
      },
      application(2, 'OFFER', 'V-0002'),
    ]);
  const inWork = () =>
    buildCard(ID, NAME, [
      {
        ...application(1, 'IN_WORK', 'V-0001'),
        version: 2,
        canManageInterview: true,
        meetLinkStored: true,
        screeningAt: '2099-01-12T13:00:00.000Z',
        screeningMeetUrl: LINK,
      },
      application(2, 'OFFER', 'V-0002'),
    ]);
  const open = async (props: Props) => {
    cards.set(ID, ok(fresh()));
    const view = mount(props);
    await ready(NAME);
    return view;
  };
  const refreshed = () =>
    act(async () => {
      cards.set(ID, ok(inWork()));
      client.setQueryData(queryKeys.candidate(ID), inWork());
    });
  const toggle = () => screen.findByRole('button', { name: title });

  it('opens after this screen starts the screening and closes with another application', async () => {
    const view = await open({ requested: appId(1) });
    lazyOpening.held = true;
    const [start] = await screen.findAllByRole('button', {
      name: messages.applications.pipeline.actions.start,
    });
    fireEvent.click(start!);
    await waitFor(() => expect(lazyOpening.started).toBeTypeOf('function'));
    act(() => lazyOpening.started!());
    await refreshed();
    expect((await toggle()).getAttribute('aria-expanded')).toBe('true');
    view.update({ requested: appId(2) });
    view.update({ requested: appId(1) });
    expect((await toggle()).getAttribute('aria-expanded')).toBe('false');
  });

  const show = (card: ReturnType<typeof inWork>) =>
    act(async () => {
      cards.set(ID, ok(card));
      client.setQueryData(queryKeys.candidate(ID), card);
    });
  const scheduledAt = (
    version: number,
    startsAt = '2099-01-20T13:00:00.000Z',
  ) =>
    buildCard(ID, NAME, [
      {
        ...application(1, 'TL_INTERVIEW', 'V-0001'),
        version,
        canManageInterview: true,
        interview: {
          status: 'SCHEDULED',
          scheduledAt: startsAt,
          durationMinutes: 45,
          meetUrl: LINK,
          result: null,
          completedAt: null,
          recordedOnBehalf: false,
          reschedule: null,
        },
      },
      application(2, 'OFFER', 'V-0002'),
    ]);

  it('closes the interview message once a colleague moves the time', async () => {
    cards.set(ID, ok(scheduledAt(3)));
    mount({ requested: appId(1) });
    await ready(NAME);
    fireEvent.click(await toggle());
    expect((await toggle()).getAttribute('aria-expanded')).toBe('true');
    await show(scheduledAt(3));
    expect((await toggle()).getAttribute('aria-expanded')).toBe('true');
    await show(scheduledAt(4, '2099-01-21T13:00:00.000Z'));
    expect((await toggle()).getAttribute('aria-expanded')).toBe('false');
  });

  it('closes the screening message once a colleague schedules the interview', async () => {
    await open({ requested: appId(1) });
    lazyOpening.held = true;
    const [start] = await screen.findAllByRole('button', {
      name: messages.applications.pipeline.actions.start,
    });
    fireEvent.click(start!);
    await waitFor(() => expect(lazyOpening.started).toBeTypeOf('function'));
    act(() => lazyOpening.started!());
    await refreshed();
    expect((await toggle()).getAttribute('aria-expanded')).toBe('true');
    await show(scheduledAt(3));
    await waitFor(async () =>
      expect((await toggle()).getAttribute('aria-expanded')).toBe('false'),
    );
  });

  it('stays closed when a refetch brings a screening started elsewhere', async () => {
    await open({ requested: appId(1) });
    await refreshed();
    expect((await toggle()).getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText(LINK, { exact: false })).toBeNull();
  });
});

describe('comments deep link [CAND-04, D233]', () => {
  const tab = (name: string) =>
    within(screen.getByRole('radiogroup', { name: copy.card.title })).getByRole(
      'radio',
      { name },
    );
  const commentsHeading = () =>
    screen.findByRole('heading', { level: 2, name: copy.comments.title });
  const scrolled: Element[] = [];
  beforeEach(() => {
    scrolled.length = 0;
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });

  it('opens the comments tab, focuses the heading and scrolls once', async () => {
    const view = mount({ requested: [appId(2)], openComments: true });
    const heading = await commentsHeading();
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(tab(copy.card.tabs.comments).getAttribute('aria-checked')).toBe(
      'true',
    );
    expect(scrolled).toEqual([heading]);
    fireEvent.click(tab(copy.card.tabs.info));
    fireEvent.click(tab(copy.card.tabs.comments));
    view.update({ requested: [appId(2)], openComments: true });
    expect(scrolled).toEqual([heading]);
  });

  it('keeps the info tab and the focus without the link', async () => {
    mount({ requested: [appId(2)] });
    const heading = await commentsHeading();
    expect(tab(copy.card.tabs.info).getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).not.toBe(heading);
    expect(scrolled).toEqual([]);
  });

  it('does not take the focus after the person has already acted', async () => {
    let release = () => undefined as void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const serve = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (input, init) => {
      if (String(input).includes('/comments')) await held;
      return serve(input, init);
    });
    mount({ openComments: true });
    await ready(NAME);
    fireEvent.pointerDown(window);
    release();
    const heading = await commentsHeading();
    await screen.findByText(copy.comments.empty);
    expect(document.activeElement).not.toBe(heading);
    expect(scrolled).toEqual([]);
  });
});
