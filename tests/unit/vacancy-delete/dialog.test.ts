import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DeleteVacancyDialog from '@/components/vacancies/delete-vacancy-dialog';
import { queryKeys } from '@/lib/query-keys';
import type { Me } from '@/lib/schemas/me';
import messages from '@/messages/uk.json';
import {
  ID,
  json,
  mountTeam,
  problem,
  stubApi,
  vacancy,
} from '../../support/team-harness';

const router = vi.hoisted(() => ({
  replace: vi.fn(),
  refresh: vi.fn(),
  push: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => `/vacancies/${'x'}`,
}));
const toast = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  info: vi.fn(),
}));
vi.mock('@/lib/toast', () => ({ toast }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const t = messages.vacancies.deleteDialog;
const PREVIEW = `GET /vacancies/${ID}/delete-preview`;
const DELETE = `POST /vacancies/${ID}/delete`;
const A1 = '11111111-1111-4111-8111-111111111111';
const A2 = '22222222-2222-4222-8222-222222222222';
const A3 = '33333333-3333-4333-8333-333333333333';
const person = (id: string, fullName: string) => ({ id, fullName });
const preview = (overrides: Record<string, unknown> = {}) => ({
  vacancyVersion: 4,
  baseline: 'seal-1',
  moveTargets: [],
  rejectionReasons: [
    { code: 'DUPLICATE', label: 'Дублікат', requiresComment: false },
    { code: 'OTHER', label: 'Інше', requiresComment: true },
  ],
  applications: [
    {
      id: A1,
      version: 1,
      candidate: person(
        'c0000001-0000-4000-8000-000000000000',
        'Катерина Бойко',
      ),
      owner: person('a0000001-0000-4000-8000-000000000000', 'Олена Рекрутер'),
      decidable: true,
    },
    {
      id: A2,
      version: 3,
      candidate: person('c0000002-0000-4000-8000-000000000000', 'Іван Шевчук'),
      owner: person('a0000001-0000-4000-8000-000000000000', 'Олена Рекрутер'),
      decidable: true,
    },
    {
      id: A3,
      version: 1,
      candidate: person(
        'c0000003-0000-4000-8000-000000000000',
        'Петро Мельник',
      ),
      owner: person('a0000009-0000-4000-8000-000000000000', 'Інший Рекрутер'),
      decidable: false,
    },
  ],
  ...overrides,
});

function mount({ preview: inPane = false } = {}) {
  const onClose = vi.fn();
  const view = mountTeam(
    createElement(DeleteVacancyDialog, {
      vacancy: vacancy({ canDelete: true }),
      preview: inPane,
      onClose,
      onCloseAutoFocus: () => undefined,
    }),
  );
  return { ...view, onClose };
}

const posts = (api: ReturnType<typeof stubApi>) =>
  api.calls.filter(({ method }) => method === 'POST');

const confirm = () => screen.getByRole('button', { name: t.confirm });

describe('delete vacancy dialog [STORY-ARCH-03-1, D152]', () => {
  it('shows only the listed applications, the pool choice by default and the read-only ones with their note', async () => {
    stubApi({ [PREVIEW]: () => json(preview()) });
    mount();
    const dialog = await screen.findByRole('alertdialog');
    expect(await within(dialog).findByTestId('delete-count')).toBeTruthy();
    expect(within(dialog).getByText(t.irreversible)).toBeTruthy();
    expect(
      within(dialog)
        .getByRole('radio', { name: t.toPool })
        .getAttribute('aria-checked'),
    ).toBe('true');
    expect(within(dialog).getByText(t.othersHeading)).toBeTruthy();
    expect(within(dialog).getByText('Петро Мельник')).toBeTruthy();
    expect(within(dialog).queryByText('Катерина Бойко')).toBeNull();
  });

  it('sends the pool decision for every decidable application once, with one key, and goes to the list', async () => {
    const api = stubApi({
      [PREVIEW]: () => json(preview()),
      [DELETE]: () => json({ id: ID }),
    });
    const { onClose } = mount();
    await screen.findByTestId('delete-count');
    await userEvent.dblClick(confirm());
    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith('/vacancies'),
    );
    await userEvent.click(confirm());
    const sent = posts(api);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body).toEqual({
      expectedVersion: 4,
      baseline: 'seal-1',
      readOnlyApplications: [{ applicationId: A3, expectedVersion: 1 }],
      applications: [
        { applicationId: A1, expectedVersion: 1, decision: { action: 'POOL' } },
        { applicationId: A2, expectedVersion: 3, decision: { action: 'POOL' } },
      ],
    });
    expect(toast.success).toHaveBeenCalledWith(t.toast.done, expect.anything());
    expect(onClose).not.toHaveBeenCalled();
    expect(confirm().getAttribute('aria-busy')).toBe('true');
  });

  it('closes itself and stays on the list when the deletion starts in the preview pane', async () => {
    stubApi({
      [PREVIEW]: () => json(preview()),
      [DELETE]: () => json({ id: ID }),
    });
    const { onClose } = mount({ preview: true });
    await screen.findByTestId('delete-count');
    await userEvent.click(confirm());
    await waitFor(() => expect(onClose).toHaveBeenCalledWith('closed'));
    expect(router.replace).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledTimes(1);
  });

  it('shows no toast and does not navigate when the answer arrives after the dialog is gone, and still updates the cache', async () => {
    let answer: (response: Response) => void = () => undefined;
    const api = stubApi({
      [PREVIEW]: () => json(preview()),
      [DELETE]: () =>
        new Promise<Response>((resolve) => {
          answer = resolve;
        }),
    });
    const { unmount, queryClient } = mount();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    await screen.findByTestId('delete-count');
    await userEvent.click(confirm());
    await waitFor(() => expect(posts(api)).toHaveLength(1));
    unmount();
    answer(json({ id: ID }));
    await waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({
        queryKey: queryKeys.candidatesAll(),
      }),
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('keeps the confirm button refused until a reject has a reason, and a comment where the reason needs one', async () => {
    const api = stubApi({
      [PREVIEW]: () => json(preview()),
      [DELETE]: () => json({ id: ID }),
    });
    mount();
    await screen.findByTestId('delete-count');
    await userEvent.click(screen.getByRole('radio', { name: t.reject }));
    await userEvent.click(confirm());
    expect(api.calls.some(({ method }) => method === 'POST')).toBe(false);
    expect(confirm().getAttribute('aria-disabled')).toBe('true');
  });

  it('lists every decidable application under «Налаштувати окремо»', async () => {
    stubApi({ [PREVIEW]: () => json(preview()) });
    mount();
    await screen.findByTestId('delete-count');
    await userEvent.click(screen.getByRole('button', { name: t.customize }));
    const list = await screen.findByTestId('delete-overrides');
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(within(list).getByText('Катерина Бойко')).toBeTruthy();
    expect(within(list).queryByText('Петро Мельник')).toBeNull();
    expect(screen.getByRole('button', { name: t.customizeHide })).toBeTruthy();
  });

  it('answers 409 STALE_STATE by reloading the real list and explaining it, without leaving', async () => {
    let reads = 0;
    const api = stubApi({
      [PREVIEW]: () => {
        reads += 1;
        return json(
          reads === 1
            ? preview()
            : preview({
                vacancyVersion: 5,
                applications: preview().applications.slice(0, 1),
              }),
        );
      },
      [DELETE]: () => problem(409, 'STALE_STATE'),
    });
    mount();
    await screen.findByTestId('delete-count');
    await userEvent.click(confirm());
    expect(await screen.findByText(t.error.stale)).toBeTruthy();
    await waitFor(() => expect(reads).toBe(2));
    expect(router.replace).not.toHaveBeenCalled();
    expect(api.calls.filter(({ method }) => method === 'POST')).toHaveLength(1);
  });

  it('retries a network failure with the same Idempotency-Key and a changed choice with a new one', async () => {
    const keys: (string | null)[] = [];
    let attempt = 0;
    const spy = stubApi({
      [PREVIEW]: () => json(preview()),
      [DELETE]: () => {
        attempt += 1;
        if (attempt === 1) throw new TypeError('Failed to fetch');
        return problem(500, 'INTERNAL');
      },
    });
    spy.spy.mockImplementation((input, init) => {
      const headers = new Headers(init?.headers);
      if ((init?.method ?? 'GET') === 'POST')
        keys.push(headers.get('Idempotency-Key'));
      const path = String(input).replace(/^\/api\/v1/, '');
      if (path.endsWith('/delete-preview'))
        return Promise.resolve(json(preview()));
      attempt += 1;
      return attempt === 1
        ? Promise.reject(new TypeError('Failed to fetch'))
        : Promise.resolve(problem(500, 'INTERNAL'));
    });
    mount();
    await screen.findByTestId('delete-count');
    await userEvent.click(confirm());
    expect(await screen.findByText(t.error.network)).toBeTruthy();
    await userEvent.click(confirm());
    expect(await screen.findByText(t.error.failed)).toBeTruthy();
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });

  it('refuses to delete and explains it when the preview says an application is past NEW', async () => {
    const api = stubApi({
      [PREVIEW]: () => problem(409, 'VACANCY_HAS_ACTIVE_APPLICATIONS'),
    });
    mount();
    expect(await screen.findByText(t.blocked)).toBeTruthy();
    await userEvent.click(confirm());
    expect(api.calls.some(({ method }) => method === 'POST')).toBe(false);
    expect(confirm().getAttribute('aria-disabled')).toBe('true');
  });

  it('offers a retry when the preview cannot load and sends nothing', async () => {
    const api = stubApi({ [PREVIEW]: () => problem(500, 'INTERNAL') });
    mount();
    expect(await screen.findByText(t.loadFailed)).toBeTruthy();
    expect(screen.getByRole('button', { name: t.retry })).toBeTruthy();
    await userEvent.click(confirm());
    expect(api.calls.some(({ method }) => method === 'POST')).toBe(false);
  });

  it('deletes a vacancy without applications with an empty decision list', async () => {
    const api = stubApi({
      [PREVIEW]: () => json(preview({ applications: [] })),
      [DELETE]: () => json({ id: ID }),
    });
    mount();
    await waitFor(() =>
      expect(confirm().getAttribute('aria-disabled')).toBeNull(),
    );
    await userEvent.click(confirm());
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(api.calls.find(({ method }) => method === 'POST')!.body).toEqual({
      expectedVersion: 4,
      baseline: 'seal-1',
      applications: [],
      readOnlyApplications: [],
    });
  });
});

const T1 = '44444444-4444-4444-8444-444444444444';
const T2 = '55555555-5555-4555-8555-555555555555';
const TARGETS = [
  {
    id: T1,
    number: 'V-0012',
    title: 'Медіабаєр — Google',
    teamLead: person('b0000001-0000-4000-8000-000000000000', 'Василь Мороз'),
  },
  { id: T2, number: 'V-0013', title: 'Медіабаєр — TikTok', teamLead: null },
];
const FIRST_OPTION = 'V-0012 · Медіабаєр — Google · тімлід Василь Мороз';
const SECOND_OPTION = 'V-0013 · Медіабаєр — TikTok · без тімліда';

async function choose(label: string | RegExp, option: string) {
  await userEvent.click(screen.getByRole('combobox', { name: label }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
}
const targetName = new RegExp(`^${t.targetLabel}`);
const move = (targetVacancyId: string) => ({
  action: 'MOVE',
  targetVacancyId,
});

describe('delete dialog moves applications [STORY-ARCH-03-2, D199]', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = () => undefined;
    Element.prototype.hasPointerCapture = () => false;
  });

  it('disables the move with the reason when there is no target', async () => {
    stubApi({ [PREVIEW]: () => json(preview()) });
    mount();
    await screen.findByTestId('delete-count');
    const radio = screen.getByRole('radio', { name: t.toMove });
    expect(radio.hasAttribute('disabled')).toBe(true);
    const reason = document.getElementById(
      radio.getAttribute('aria-describedby')!,
    );
    expect(reason?.textContent).toBe(t.noTargets);
    expect(screen.queryByRole('combobox', { name: targetName })).toBeNull();
  });

  it('asks for the target before it sends and then moves every decidable application there', async () => {
    const api = stubApi({
      [PREVIEW]: () => json(preview({ moveTargets: TARGETS })),
      [DELETE]: () => json({ id: ID }),
    });
    const { queryClient } = mount();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    await screen.findByTestId('delete-count');
    await userEvent.click(screen.getByRole('radio', { name: t.toMove }));
    expect(screen.getByText(t.blocker.target)).toBeTruthy();
    await userEvent.click(confirm());
    expect(posts(api)).toHaveLength(0);
    await choose(targetName, FIRST_OPTION);
    expect(screen.queryByText(t.blocker.target)).toBeNull();
    await userEvent.click(confirm());
    await waitFor(() => expect(posts(api)).toHaveLength(1));
    expect(posts(api)[0]!.body).toMatchObject({
      applications: [
        { applicationId: A1, decision: move(T1) },
        { applicationId: A2, decision: move(T1) },
      ],
      readOnlyApplications: [{ applicationId: A3, expectedVersion: 1 }],
    });
    for (const queryKey of [
      queryKeys.vacancyAll(),
      queryKeys.candidateAll(),
      queryKeys.applicationsAll(),
      queryKeys.tasksMe(),
    ])
      await waitFor(() =>
        expect(invalidate).toHaveBeenCalledWith({ queryKey }),
      );
  });

  it('keeps the shared target by default and lets one application differ', async () => {
    const api = stubApi({
      [PREVIEW]: () => json(preview({ moveTargets: TARGETS })),
      [DELETE]: () => json({ id: ID }),
    });
    mount();
    await screen.findByTestId('delete-count');
    await userEvent.click(screen.getByRole('radio', { name: t.toMove }));
    await choose(targetName, FIRST_OPTION);
    await userEvent.click(screen.getByRole('button', { name: t.customize }));
    const list = await screen.findByTestId('delete-overrides');
    const second = within(list).getAllByRole('listitem')[1]!;
    await userEvent.click(
      within(second).getByRole('combobox', { name: targetName }),
    );
    await userEvent.click(
      await screen.findByRole('option', { name: SECOND_OPTION }),
    );
    await userEvent.click(confirm());
    await waitFor(() => expect(posts(api)).toHaveLength(1));
    expect(posts(api)[0]!.body).toMatchObject({
      applications: [
        { applicationId: A1, decision: move(T1) },
        { applicationId: A2, decision: move(T2) },
      ],
    });
  });

  const invalidTarget = () =>
    problem(400, 'VALIDATION_FAILED', [
      {
        path: 'body.applications.0.decision.targetVacancyId',
        code: 'invalid_target',
      },
    ]);

  async function draftWithMoveAndOverride() {
    await screen.findByTestId('delete-count');
    await userEvent.click(screen.getByRole('radio', { name: t.toMove }));
    await choose(targetName, FIRST_OPTION);
    await userEvent.click(screen.getByRole('button', { name: t.customize }));
    const second = within(
      await screen.findByTestId('delete-overrides'),
    ).getAllByRole('listitem')[1]!;
    await userEvent.click(
      within(second).getByRole('combobox', {
        name: t.perApplication.replace('{name}', 'Іван Шевчук'),
      }),
    );
    await userEvent.click(
      await screen.findByRole('option', { name: `${t.reject}: Інше` }),
    );
    await userEvent.type(
      within(second).getByRole('textbox', {
        name: new RegExp(`^${t.commentLabel}`),
      }),
      'Бюджет закрито',
    );
    await userEvent.click(confirm());
  }

  const comment = () =>
    screen.getByRole<HTMLTextAreaElement>('textbox', {
      name: new RegExp(`^${t.commentLabel}`),
    });

  it.each([
    ['a closed target', () => problem(409, 'VACANCY_NOT_OPEN')],
    ['a target outside the position', invalidTarget],
  ])(
    'keeps the whole draft after %s, clears only the gone target and blocks confirm',
    async (_name, answer) => {
      let read = 0;
      const api = stubApi({
        [PREVIEW]: () => {
          read += 1;
          return json(
            preview({
              moveTargets: read === 1 ? TARGETS : TARGETS.slice(1),
            }),
          );
        },
        [DELETE]: answer,
      });
      mount();
      await draftWithMoveAndOverride();
      const message = await screen.findByText(t.error.targetGone);
      expect(message.closest('[role="alert"]')).toBeTruthy();
      expect(read).toBe(2);
      expect(
        screen
          .getByRole('radio', { name: t.toMove })
          .getAttribute('aria-checked'),
      ).toBe('true');
      expect(comment().value).toBe('Бюджет закрито');
      expect(screen.queryByText(FIRST_OPTION)).toBeNull();
      expect(screen.getByText(t.blocker.target)).toBeTruthy();
      expect(confirm().getAttribute('aria-disabled')).toBe('true');
      await userEvent.click(confirm());
      expect(posts(api)).toHaveLength(1);
      await userEvent.click(
        screen.getAllByRole('combobox', { name: targetName })[0]!,
      );
      await userEvent.click(
        await screen.findByRole('option', { name: SECOND_OPTION }),
      );
      await userEvent.click(confirm());
      await waitFor(() => expect(posts(api)).toHaveLength(2));
      expect(posts(api)[1]!.body).toMatchObject({
        applications: [
          { applicationId: A1, decision: move(T2) },
          {
            applicationId: A2,
            decision: {
              action: 'REJECT',
              reasonCode: 'OTHER',
              comment: 'Бюджет закрито',
            },
          },
        ],
      });
    },
  );

  it('keeps the move refused when no target is left, never falling back to the reserve', async () => {
    let read = 0;
    const api = stubApi({
      [PREVIEW]: () => {
        read += 1;
        return json(preview({ moveTargets: read === 1 ? TARGETS : [] }));
      },
      [DELETE]: () => problem(409, 'VACANCY_NOT_OPEN'),
    });
    mount();
    await draftWithMoveAndOverride();
    expect(await screen.findByText(t.error.targetGone)).toBeTruthy();
    expect(screen.getByText(t.noTargets)).toBeTruthy();
    expect(
      screen
        .getByRole('radio', { name: t.toPool })
        .getAttribute('aria-checked'),
    ).toBe('false');
    expect(screen.queryByRole('combobox', { name: targetName })).toBeNull();
    expect(comment().value).toBe('Бюджет закрито');
    expect(confirm().getAttribute('aria-disabled')).toBe('true');
    await userEvent.click(confirm());
    expect(posts(api)).toHaveLength(1);
    await userEvent.click(screen.getByRole('radio', { name: t.toPool }));
    expect(confirm().getAttribute('aria-disabled')).toBeNull();
  });

  it('blocks at once and says why when the preview lists more than the limit', async () => {
    const [listed] = preview().applications;
    const api = stubApi({
      [PREVIEW]: () =>
        json(
          preview({
            applications: Array.from({ length: 501 }, (_, index) => ({
              ...listed!,
              id: `11111111-1111-4111-8111-${String(index).padStart(12, '0')}`,
            })),
          }),
        ),
    });
    mount();
    expect(await screen.findByText(t.error.tooMany)).toBeTruthy();
    expect(confirm().getAttribute('aria-disabled')).toBe('true');
    await userEvent.click(confirm());
    expect(posts(api)).toHaveLength(0);
  });

  it.each([
    [
      'a closed target',
      () => problem(409, 'VACANCY_NOT_OPEN'),
      t.error.targetGone,
      2,
    ],
    [
      'a group conflict',
      () => problem(409, 'ACTIVE_APPLICATION_IN_GROUP'),
      t.error.inGroup,
      1,
    ],
    [
      'too many applications',
      () => problem(409, 'VACANCY_DELETE_TOO_MANY'),
      t.error.tooMany,
      1,
    ],
  ])('explains %s', async (_name, answer, message, reads) => {
    let read = 0;
    stubApi({
      [PREVIEW]: () => {
        read += 1;
        return json(preview({ moveTargets: TARGETS }));
      },
      [DELETE]: answer,
    });
    mount();
    await screen.findByTestId('delete-count');
    await userEvent.click(confirm());
    expect(await screen.findByText(message)).toBeTruthy();
    await waitFor(() => expect(read).toBe(reads));
    expect(router.replace).not.toHaveBeenCalled();
    if (message === t.error.tooMany)
      expect(confirm().getAttribute('aria-disabled')).toBe('true');
  });
});

const CANDIDATE = 'Катерина Бойко';
const ME: Me = {
  user: {
    id: 'a0000001-0000-4000-8000-000000000000',
    email: 'head@demo',
    fullName: 'Олена Рекрутер',
    timezone: 'Europe/Kyiv',
  },
  roles: [],
  mfaRequired: false,
  grants: [
    {
      permission: 'vacancy.delete',
      scope: 'GLOBAL',
      stage: null,
      verticalIds: null,
    },
  ],
};

async function openOverrides() {
  await screen.findByTestId('delete-count');
  await userEvent.click(screen.getByRole('button', { name: t.customize }));
  expect(await screen.findByText(CANDIDATE)).toBeTruthy();
}

function expectNoProtectedData(
  queryClient: ReturnType<typeof mount>['queryClient'],
) {
  expect(screen.queryByText(CANDIDATE)).toBeNull();
  expect(screen.queryByText('Петро Мельник')).toBeNull();
  expect(screen.queryByText(/Олена Рекрутер/)).toBeNull();
  expect(screen.queryByTestId('delete-count')).toBeNull();
  expect(
    JSON.stringify(
      queryClient
        .getQueryCache()
        .findAll({ queryKey: queryKeys.vacancyDeletePreview(ID) })
        .map((query) => query.state.data ?? null),
    ),
  ).not.toContain(CANDIDATE);
}

const refetchPreview = (queryClient: ReturnType<typeof mount>['queryClient']) =>
  act(async () => {
    await queryClient.refetchQueries({
      queryKey: queryKeys.vacancyDeletePreview(ID),
    });
  });

describe('delete dialog submits what was confirmed [ARCH-03, D164]', () => {
  const sealed = (reads: () => number, outcomes: readonly number[]) => {
    const sent: { body: unknown; key: string | null }[] = [];
    const api = stubApi({});
    api.spy.mockImplementation((input, init) => {
      if (String(input).endsWith('/delete-preview'))
        return Promise.resolve(json(preview({ baseline: `seal-${reads()}` })));
      sent.push({
        body: JSON.parse(String(init?.body)) as unknown,
        key: new Headers(init?.headers).get('Idempotency-Key'),
      });
      const status = outcomes[sent.length - 1];
      return status
        ? Promise.resolve(problem(status, 'STALE_STATE'))
        : Promise.reject(new TypeError('Failed to fetch'));
    });
    return sent;
  };
  const counter = () => {
    let reads = 0;
    return () => (reads += 1);
  };

  it('repeats the same body and key after a network failure even when a background read returned a new baseline', async () => {
    const sent = sealed(counter(), []);
    const { queryClient } = mount();
    await screen.findByTestId('delete-count');
    await userEvent.click(confirm());
    expect(await screen.findByText(t.error.network)).toBeTruthy();
    await refetchPreview(queryClient);
    await userEvent.click(confirm());
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toEqual(sent[0]);
    expect(sent[0]!.body).toMatchObject({ baseline: 'seal-1' });
  });

  it('sends the new baseline with a new key after 409 STALE_STATE', async () => {
    const sent = sealed(counter(), [409, 409]);
    mount();
    await screen.findByTestId('delete-count');
    await userEvent.click(confirm());
    expect(await screen.findByText(t.error.stale)).toBeTruthy();
    await waitFor(() =>
      expect(confirm().getAttribute('aria-disabled')).toBeNull(),
    );
    await userEvent.click(confirm());
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]!.body).toMatchObject({ baseline: 'seal-2' });
    expect(sent[1]!.key).not.toBe(sent[0]!.key);
  });
});

describe('delete dialog loses access [ARCH-03, N1]', () => {
  it.each([
    [403, 'FORBIDDEN', t.error.forbidden],
    [404, 'NOT_FOUND', t.error.gone],
    [401, 'MFA_REQUIRED', t.error.mfaRequired],
  ] as const)(
    'drops names and decisions after a background %i %s and offers no retry',
    async (status, code, message) => {
      let denied = false;
      const api = stubApi({
        [PREVIEW]: () => (denied ? problem(status, code) : json(preview())),
      });
      const { queryClient, onClose } = mount();
      await openOverrides();
      denied = true;
      await refetchPreview(queryClient);
      expect(await screen.findByText(message)).toBeTruthy();
      expectNoProtectedData(queryClient);
      expect(screen.queryByRole('button', { name: t.retry })).toBeNull();
      await userEvent.click(confirm());
      expect(posts(api)).toHaveLength(0);
      expect(onClose).not.toHaveBeenCalled();
      denied = false;
      await refetchPreview(queryClient);
      expectNoProtectedData(queryClient);
    },
  );

  it('rechecks the card after a 404 and leaves it alone after an action-only 403', async () => {
    for (const [status, rechecks] of [
      [403, false],
      [404, true],
    ] as const) {
      let denied = false;
      stubApi({
        [PREVIEW]: () => (denied ? problem(status, 'DENIED') : json(preview())),
      });
      const { queryClient, unmount } = mount();
      queryClient.setQueryData(queryKeys.vacancy(ID), vacancy());
      await screen.findByTestId('delete-count');
      denied = true;
      await refetchPreview(queryClient);
      await waitFor(() =>
        expect(screen.queryByTestId('delete-count')).toBeNull(),
      );
      expect(queryClient.getQueryData(queryKeys.vacancy(ID))).toBeDefined();
      expect(
        queryClient.getQueryState(queryKeys.vacancy(ID))!.isInvalidated,
      ).toBe(rechecks);
      unmount();
    }
  });

  it.each([
    ['another actor', { user: { ...ME.user, id: A1 } }],
    ['other grants', { grants: [] }],
  ] as const)('closes and drops the data for %s', async (_name, change) => {
    stubApi({ [PREVIEW]: () => json(preview()) });
    const { queryClient, onClose } = mount();
    queryClient.setQueryData(queryKeys.me(), ME);
    await openOverrides();
    act(() => {
      queryClient.setQueryData(queryKeys.me(), { ...ME, ...change });
    });
    await waitFor(() => expect(onClose).toHaveBeenCalledWith(null));
    expectNoProtectedData(queryClient);
  });

  it('closes and drops the data when the session ends', async () => {
    let lost = false;
    stubApi({
      [PREVIEW]: () =>
        lost ? problem(401, 'UNAUTHENTICATED') : json(preview()),
    });
    const { queryClient, onClose } = mount();
    await openOverrides();
    lost = true;
    await refetchPreview(queryClient);
    await waitFor(() => expect(onClose).toHaveBeenCalledWith(null));
    expectNoProtectedData(queryClient);
  });

  it('keeps a held preview answer out after the access changed', async () => {
    let answer: (response: Response) => void = () => undefined;
    stubApi({
      [PREVIEW]: () =>
        new Promise<Response>((resolve) => {
          answer = resolve;
        }),
    });
    const { queryClient, onClose } = mount();
    queryClient.setQueryData(queryKeys.me(), ME);
    await screen.findByText(t.loading);
    act(() => {
      queryClient.setQueryData(queryKeys.me(), { ...ME, grants: [] });
    });
    await waitFor(() => expect(onClose).toHaveBeenCalledWith(null));
    await act(async () => {
      answer(json(preview()));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expectNoProtectedData(queryClient);
  });

  it('drops the data when the delete itself is refused', async () => {
    stubApi({
      [PREVIEW]: () => json(preview()),
      [DELETE]: () => problem(403, 'FORBIDDEN'),
    });
    const { queryClient } = mount();
    await openOverrides();
    await userEvent.click(confirm());
    expect(await screen.findByText(t.error.forbidden)).toBeTruthy();
    expectNoProtectedData(queryClient);
  });

  it('closes without a toast when the deletion succeeds after the preview was refused', async () => {
    let answer: (response: Response) => void = () => undefined;
    let denied = false;
    const api = stubApi({
      [PREVIEW]: () => (denied ? problem(403, 'FORBIDDEN') : json(preview())),
      [DELETE]: () =>
        new Promise<Response>((resolve) => {
          answer = resolve;
        }),
    });
    const { queryClient, onClose } = mount();
    await screen.findByTestId('delete-count');
    await userEvent.click(confirm());
    await waitFor(() => expect(posts(api)).toHaveLength(1));
    denied = true;
    await refetchPreview(queryClient);
    expect(await screen.findByText(t.error.forbidden)).toBeTruthy();
    answer(json({ id: ID }));
    await waitFor(() => expect(onClose).toHaveBeenCalledWith('closed'));
    expect(toast.success).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
    expectNoProtectedData(queryClient);
  });

  it('shows no late toast and does not navigate after the access changed', async () => {
    let answer: (response: Response) => void = () => undefined;
    const api = stubApi({
      [PREVIEW]: () => json(preview()),
      [DELETE]: () =>
        new Promise<Response>((resolve) => {
          answer = resolve;
        }),
    });
    const { queryClient, onClose } = mount();
    queryClient.setQueryData(queryKeys.me(), ME);
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    await screen.findByTestId('delete-count');
    await userEvent.click(confirm());
    await waitFor(() => expect(posts(api)).toHaveLength(1));
    act(() => {
      queryClient.setQueryData(queryKeys.me(), { ...ME, grants: [] });
    });
    await waitFor(() => expect(onClose).toHaveBeenCalledWith(null));
    answer(json({ id: ID }));
    await waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({
        queryKey: queryKeys.candidatesAll(),
      }),
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
  });
});

describe('delete dialog explains a blocked confirm [ARCH-03]', () => {
  const describedText = () => {
    const id = confirm().getAttribute('aria-describedby');
    return id ? document.getElementById(id)?.textContent : null;
  };

  it.each([
    ['loading', () => new Promise<Response>(() => undefined), t.loading],
    ['load failure', () => problem(500, 'INTERNAL'), t.loadFailed],
    [
      'blocked preview',
      () => problem(409, 'VACANCY_HAS_ACTIVE_APPLICATIONS'),
      t.blocked,
    ],
    ['forbidden', () => problem(403, 'FORBIDDEN'), t.error.forbidden],
    ['gone', () => problem(404, 'NOT_FOUND'), t.error.gone],
    ['MFA required', () => problem(401, 'MFA_REQUIRED'), t.error.mfaRequired],
  ] as const)(
    'describes the refused confirm button in the %s state with the visible text',
    async (_name, route, text) => {
      stubApi({ [PREVIEW]: route });
      mount();
      await screen.findByText(text);
      expect(confirm().getAttribute('aria-disabled')).toBe('true');
      expect(describedText()).toBe(text);
      expect(screen.getAllByText(text)).toHaveLength(1);
    },
  );

  it('names the missing reason and then the missing comment', async () => {
    Element.prototype.scrollIntoView = () => undefined;
    Element.prototype.hasPointerCapture = () => false;
    stubApi({ [PREVIEW]: () => json(preview()) });
    mount();
    await screen.findByTestId('delete-count');
    await userEvent.click(screen.getByRole('radio', { name: t.reject }));
    expect(describedText()).toBe(t.blocker.reason);
    await userEvent.click(
      screen.getByRole('combobox', { name: new RegExp(`^${t.reasonLabel}`) }),
    );
    await userEvent.click(await screen.findByRole('option', { name: 'Інше' }));
    expect(describedText()).toBe(t.blocker.comment);
    await userEvent.type(
      screen.getByRole('textbox', { name: new RegExp(`^${t.commentLabel}`) }),
      'Бюджет',
    );
    expect(confirm().getAttribute('aria-describedby')).toBeNull();
  });

  it.each([
    [404, 'NOT_FOUND', t.error.gone],
    [403, 'FORBIDDEN', t.error.forbidden],
    [401, 'MFA_REQUIRED', t.error.mfaRequired],
  ] as const)(
    'shows the own message without retry when the preview answers %i',
    async (status, code, message) => {
      stubApi({ [PREVIEW]: () => problem(status, code) });
      mount();
      expect(await screen.findByText(message)).toBeTruthy();
      expect(screen.queryByRole('button', { name: t.retry })).toBeNull();
    },
  );
});

describe('delete dialog refuses characters in a rejection comment [D113]', () => {
  const commentBox = () =>
    screen.getByRole<HTMLTextAreaElement>('textbox', {
      name: new RegExp(t.commentLabel),
    });
  const chooseReject = async () => {
    await screen.findByTestId('delete-count');
    await userEvent.click(screen.getByRole('radio', { name: t.reject }));
    await userEvent.click(
      screen.getByRole('combobox', { name: new RegExp(t.reasonLabel) }),
    );
    await userEvent.click(
      await screen.findByRole('option', {
        name: preview().rejectionReasons.find((item) => item.requiresComment)!
          .label,
      }),
    );
  };

  it('sends nothing, then puts a server refusal on the field', async () => {
    const api = stubApi({
      [PREVIEW]: () => json(preview()),
      [DELETE]: () =>
        Response.json(
          {
            code: 'VALIDATION_FAILED',
            errors: [
              { path: 'body.applications.0.decision.comment', code: 'custom' },
            ],
          },
          { status: 400 },
        ),
    });
    mount();
    await chooseReject();
    fireEvent.change(commentBox(), { target: { value: 'a\u200Bb' } });
    await userEvent.click(confirm());
    await waitFor(() =>
      expect(commentBox().getAttribute('aria-invalid')).toBe('true'),
    );
    expect(screen.getByText(messages.common.invalidChars)).toBeTruthy();
    expect(document.activeElement).toBe(commentBox());
    expect((commentBox() as HTMLTextAreaElement).value).toBe('a\u200Bb');
    expect(posts(api)).toEqual([]);
    fireEvent.change(commentBox(), { target: { value: 'Текст' } });
    await userEvent.click(confirm());
    await waitFor(() => expect(posts(api)).toHaveLength(1));
    await waitFor(() =>
      expect(commentBox().getAttribute('aria-invalid')).toBe('true'),
    );
    expect(screen.getByText(messages.common.invalidChars)).toBeTruthy();
    expect(document.activeElement).toBe(commentBox());
    expect((commentBox() as HTMLTextAreaElement).value).toBe('Текст');
  });
});

describe('delete dialog keeps a typed comment visible [D113]', () => {
  it('stays focused while the bad character and then the whole text are removed', async () => {
    stubApi({ [PREVIEW]: () => json(preview()) });
    mount();
    await screen.findByTestId('delete-count');
    await userEvent.click(screen.getByRole('radio', { name: t.reject }));
    const choose = async (requiresComment: boolean) => {
      await userEvent.click(
        screen.getByRole('combobox', { name: new RegExp(t.reasonLabel) }),
      );
      await userEvent.click(
        await screen.findByRole('option', {
          name: preview().rejectionReasons.find(
            (item) => item.requiresComment === requiresComment,
          )!.label,
        }),
      );
    };
    const box = () =>
      screen.queryByRole<HTMLTextAreaElement>('textbox', {
        name: new RegExp(t.commentLabel),
      });
    await choose(true);
    fireEvent.change(box()!, { target: { value: 'a\u200Bb' } });
    await choose(false);
    const field = box()!;
    expect(field.getAttribute('aria-required')).toBeNull();
    expect(screen.queryByText(t.commentRequiredHint)).toBeNull();
    field.focus();
    for (const value of ['ab', '']) {
      fireEvent.change(field, { target: { value } });
      expect(box()).toBe(field);
      expect(document.activeElement).toBe(field);
    }
  });
});
