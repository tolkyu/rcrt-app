import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CandidateCardView } from '@/components/candidates/candidate-card-view';
import type * as access from '@/components/candidates/use-candidate-card-access';
import { ApiError } from '@/lib/api-client';
import {
  candidateCardQuery,
  candidateHistoryQuery,
} from '@/lib/queries/candidate-card';
import { makeQueryClient } from '@/lib/query-client';
import {
  candidateCardSchema,
  candidateHistoryPageSchema,
} from '@/lib/schemas/candidate-card';
import { effectiveGrantSchema, type Me } from '@/lib/schemas/me';
import messages from '../../../../messages/uk.json' with { type: 'json' };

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
  await act(async () => {
    for (const item of heldCards.splice(0))
      item.resolve(json(buildCard(item.id, 'late', [])));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  for (const item of clients.splice(0)) item.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('candidate card view [CAND-04-2]', () => {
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
    for (const text of ['Редагувати', 'Поділитися'])
      expect(container.textContent).not.toContain(text);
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
