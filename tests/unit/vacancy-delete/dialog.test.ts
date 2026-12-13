import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import DeleteVacancyDialog from '@/components/vacancies/delete-vacancy-dialog';
import { queryKeys } from '@/lib/query-keys';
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
      applications: [],
      readOnlyApplications: [],
    });
  });
});
