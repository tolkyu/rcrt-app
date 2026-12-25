// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, useLayoutEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VacancyEditForm } from '@/components/vacancies/vacancy-edit-form';
import type * as EditHookModule from '@/components/vacancies/use-edit-vacancy';
import type { useEditVacancy } from '@/components/vacancies/use-edit-vacancy';
import type { VacancyFormContentSlot } from '@/components/vacancies/vacancy-form-content-slot';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import { vacancyFormValues } from '@/lib/vacancy-edit-form';
import { recordVacancyDenial } from '@/lib/denial-log';
import { makeQueryClient } from '@/lib/query-client';
import { queryKeys } from '@/lib/query-keys';
import messages from '@/messages/uk.json';

const state = vi.hoisted(() => ({
  edit: null as ReturnType<typeof useEditVacancy> | null,
  disposed: 0,
  changed: false,
  router: { refresh: vi.fn(), replace: vi.fn() },
}));
vi.mock('next/navigation', () => ({
  useRouter: () => state.router,
  usePathname: () => '/vacancies/draft/edit',
}));
vi.mock('@/lib/toast', () => ({
  toast: { error: vi.fn(), warning: vi.fn(), success: vi.fn() },
}));
vi.mock('@/components/vacancies/use-edit-vacancy', async (original) => {
  const actual = await original<typeof EditHookModule>();
  return {
    ...actual,
    useEditVacancy: (...args: Parameters<typeof useEditVacancy>) => {
      state.edit = actual.useEditVacancy(...args);
      return state.edit;
    },
  };
});
vi.mock('@/components/vacancies/vacancy-basics-group', () => ({
  VacancyBasicsGroup: () => null,
}));
vi.mock('@/components/vacancies/vacancy-conditions-group', () => ({
  VacancyConditionsBody: ({
    onReadyChange,
  }: {
    onReadyChange: (ready: boolean) => void;
  }) => {
    useLayoutEffect(() => {
      onReadyChange(true);
      return () => onReadyChange(false);
    }, [onReadyChange]);
    return null;
  },
}));
vi.mock('@/components/vacancies/readiness-rail', () => ({
  ReadinessRail: () => null,
  AfterCreateNote: () => null,
}));
vi.mock('@/components/vacancies/vacancy-form-content-slot', () => ({
  VacancyFormContentSlot: (
    props: Parameters<typeof VacancyFormContentSlot>[0],
  ) => {
    const { onAvailabilityChange } = props;
    useLayoutEffect(() => {
      onAvailabilityChange?.('available');
    }, [onAvailabilityChange]);
    useLayoutEffect(() => {
      props.handleRef.current = {
        captureReadiness: () => () => true,
        collect: () =>
          state.changed
            ? {
                requirementsDoc: {
                  type: 'doc',
                  content: [
                    {
                      type: 'paragraph',
                      content: [{ type: 'text', text: 'Local' }],
                    },
                  ],
                },
              }
            : {},
      };
      return () => {
        state.disposed += 1;
        props.handleRef.current = null;
      };
    }, [props.handleRef]);
    return createElement(
      'div',
      { role: 'textbox', 'aria-label': 'Memory editor' },
      'Local buffer and Clear undo',
    );
  },
}));
const VERTICAL = '8b1f5a0e-0c2d-4f6e-9d7a-2b3c4d5e6f70';
const POSITION = '3f1e2d3c-4b5a-4968-8776-655443322110';
const VACANCY = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const draft = (changes: Partial<VacancyDetail> = {}): VacancyDetail => ({
  id: VACANCY,
  number: 'V-0015',
  title: 'Медіабаєр — Facebook',
  vertical: { id: VERTICAL, name: 'Гемблінг' },
  position: { id: POSITION, name: 'Медіабаєр — Facebook' },
  teamLead: null,
  recruiters: [],
  status: 'DRAFT',
  priority: 'NORMAL',
  source: 'APP',
  openedAt: null,
  createdAt: '2026-11-16T08:00:00.000Z',
  updatedAt: '2026-11-16T08:00:00.000Z',
  headcount: 2,
  seniority: 'Мідл',
  workFormat: null,
  employmentType: null,
  location: 'Київ',
  salaryMinMinor: '250000',
  salaryMaxMinor: '400050',
  salaryCurrency: 'USD',
  probationDays: 90,
  recruiterInitiated: true,
  version: 3,
  canChangeUrgency: false,
  canSelfAssign: false,
  canAssignRecruiters: false,
  canSetTeamLead: false,
  statusActions: [],
  canDelete: false,
  canProposeFromPool: false,
  canReadRoutingGroup: false,
  needsMfa: false,
  ...changes,
});

const response = (status: number, value: unknown) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  state.edit = null;
  state.disposed = 0;
  state.changed = false;
});

describe('D117 terminal read boundary with blocked reload storage', () => {
  it.each([
    [403, 'FORBIDDEN', 'notFound', 1],
    [404, 'NOT_FOUND', 'notFound', 1],
    [401, 'UNAUTHENTICATED', 'session', 2],
    [401, 'MFA_REQUIRED', 'notFound', 1],
  ] as const)(
    'disposes editors before denied-key reload for %s %s',
    async (status, code, reason, count) => {
      vi.stubGlobal(
        'ResizeObserver',
        class {
          observe() {}
          disconnect() {}
        },
      );
      const atReload: number[] = [];
      const storage = vi.fn(() => {
        atReload.push(state.disposed);
        expect(screen.queryByRole('textbox')).toBeNull();
        expect(state.disposed).toBe(1);
        throw new Error('Storage blocked');
      });
      const client = makeQueryClient({
        href: () => 'http://localhost/vacancies/draft/edit',
        storage,
        replace: vi.fn(),
      });
      client.setQueryData(queryKeys.me(), { sentinel: 'session-cache' });
      client.setQueryData(queryKeys.vacancy(VACANCY), draft());
      let finishMetadata!: (value: Response) => void;
      const fetcher = vi.fn<typeof fetch>((url) =>
        String(url).endsWith('/content')
          ? Promise.resolve(response(status, { code }))
          : new Promise((resolve) => {
              finishMetadata = resolve;
            }),
      );
      vi.stubGlobal('fetch', fetcher);
      render(
        createElement(NextIntlClientProvider, {
          locale: 'uk',
          timeZone: 'Europe/Kyiv',
          messages,
          children: createElement(QueryClientProvider, {
            client,
            children: createElement(VacancyEditForm, {
              vacancy: draft(),
              initialValues: vacancyFormValues(draft(), false),
              conditionsFrames: { withProbation: null, withoutProbation: null },
              initialContent: { descriptionDoc: null, requirementsDoc: null },
              vertical: {
                id: VERTICAL,
                name: 'Vertical',
                canSetTeamLead: false,
                canSetProbation: false,
              },
              canManagePositions: false,
            }),
          }),
        }),
      );
      await waitFor(() => expect(state.edit?.lib).not.toBeNull());
      expect(screen.getByRole('textbox')).toBeTruthy();
      await act(async () => {
        await state.edit!.reloadLatest();
      });
      expect(state.edit!.unavailable).toBe(reason);
      expect(
        screen
          .getByRole('link', { name: messages.vacancyForm.back })
          .getAttribute('href'),
      ).toMatch(/^\/vacancies/);
      expect(state.disposed).toBe(1);
      expect(storage).toHaveBeenCalled();
      expect(atReload).toEqual([1]);
      expect(
        fetcher.mock.calls.filter(([url]) => String(url).endsWith('/content')),
      ).toHaveLength(count);
      if (code === 'MFA_REQUIRED')
        expect(client.getQueryData(queryKeys.me())).toEqual({
          sentinel: 'session-cache',
        });
      if (reason === 'session')
        expect(client.getQueryData(queryKeys.me())).toBeUndefined();
      await act(async () => {
        finishMetadata(response(200, draft({ version: 6 })));
        await Promise.resolve();
        state.edit!.submit('PUBLISH');
      });
      expect(screen.queryByRole('textbox')).toBeNull();
      expect(
        fetcher.mock.calls.every(
          ([, init]) => !init?.method || init.method === 'GET',
        ),
      ).toBe(true);
      expect(state.router.replace).not.toHaveBeenCalled();
    },
  );
});

describe('D117 metadata-first terminal denial with blocked reload storage', () => {
  it.each([
    [403, 'FORBIDDEN', 'notFound', 1, false],
    [404, 'NOT_FOUND', 'notFound', 1, false],
    [401, 'UNAUTHENTICATED', 'session', 2, false],
    [401, 'MFA_REQUIRED', 'notFound', 1, false],
    [403, 'FORBIDDEN', 'notFound', 1, true],
  ] as const)(
    'disposes editors before denied-key reload for %s %s',
    async (status, code, reason, count, priorDenial) => {
      vi.stubGlobal(
        'ResizeObserver',
        class {
          observe() {}
          disconnect() {}
        },
      );
      const atReload: number[] = [];
      const storage = vi.fn(() => {
        atReload.push(state.disposed);
        expect(screen.queryByRole('textbox')).toBeNull();
        expect(state.disposed).toBe(1);
        throw new Error('Storage blocked');
      });
      const client = makeQueryClient({
        href: () => 'http://localhost/vacancies/draft/edit',
        storage,
        replace: vi.fn(),
      });
      client.setQueryData(queryKeys.me(), { sentinel: 'session-cache' });
      client.setQueryData(queryKeys.vacancy(VACANCY), draft());
      let finishContent!: (value: Response) => void;
      const fetcher = vi.fn<typeof fetch>((url) =>
        String(url).endsWith('/content')
          ? new Promise((resolve) => {
              finishContent = resolve;
            })
          : Promise.resolve().then(() => {
              if (priorDenial) recordVacancyDenial(client, VACANCY);
              return response(status, { code });
            }),
      );
      vi.stubGlobal('fetch', fetcher);
      render(
        createElement(NextIntlClientProvider, {
          locale: 'uk',
          timeZone: 'Europe/Kyiv',
          messages,
          children: createElement(QueryClientProvider, {
            client,
            children: createElement(VacancyEditForm, {
              vacancy: draft(),
              initialValues: vacancyFormValues(draft(), false),
              conditionsFrames: { withProbation: null, withoutProbation: null },
              initialContent: { descriptionDoc: null, requirementsDoc: null },
              vertical: {
                id: VERTICAL,
                name: 'Vertical',
                canSetTeamLead: false,
                canSetProbation: false,
              },
              canManagePositions: false,
            }),
          }),
        }),
      );
      await waitFor(() => expect(state.edit?.lib).not.toBeNull());
      expect(screen.getByRole('textbox')).toBeTruthy();
      await act(async () => {
        await state.edit!.reloadLatest();
      });
      expect(state.edit!.unavailable).toBe(reason);
      expect(state.disposed).toBe(1);
      expect(storage).toHaveBeenCalled();
      expect(atReload).toEqual([1]);
      expect(
        fetcher.mock.calls.filter(([url]) => !String(url).endsWith('/content')),
      ).toHaveLength(count);
      if (code === 'MFA_REQUIRED')
        expect(client.getQueryData(queryKeys.me())).toEqual({
          sentinel: 'session-cache',
        });
      if (reason === 'session')
        expect(client.getQueryData(queryKeys.me())).toBeUndefined();
      await act(async () => {
        finishContent(
          response(200, {
            id: VACANCY,
            version: 6,
            updatedAt: draft().updatedAt,
            status: 'DRAFT',
            canEditContent: false,
            descriptionDoc: null,
            requirementsDoc: null,
          }),
        );
        await Promise.resolve();
        state.edit!.submit('PUBLISH');
      });
      expect(screen.queryByRole('textbox')).toBeNull();
      expect(
        fetcher.mock.calls.every(
          ([, init]) => !init?.method || init.method === 'GET',
        ),
      ).toBe(true);
      expect(state.router.replace).not.toHaveBeenCalled();
    },
  );
});

describe('D117 request continuation across provider replacement', () => {
  it('does not publish with new-session cookies after the old editor unmounts', async () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    state.changed = true;
    let resolveContent!: (response: Response) => void;
    const fetcher = vi.fn<typeof fetch>((url, init) => {
      if (init?.method === 'PATCH')
        return Promise.resolve(response(409, { code: 'STALE_STATE' }));
      if (String(url).endsWith('/content'))
        return new Promise((resolve) => {
          resolveContent = resolve;
        });
      if (init?.method === 'POST')
        return Promise.resolve(
          response(200, draft({ status: 'OPEN', version: 5 })),
        );
      return Promise.resolve(response(200, draft({ version: 4 })));
    });
    vi.stubGlobal('fetch', fetcher);
    const view = () =>
      createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages,
        children: createElement(QueryClientProvider, {
          client: makeQueryClient(null),
          children: createElement(VacancyEditForm, {
            vacancy: draft(),
            initialValues: vacancyFormValues(draft(), false),
            conditionsFrames: { withProbation: null, withoutProbation: null },
            initialContent: { descriptionDoc: null, requirementsDoc: null },
            vertical: {
              id: VERTICAL,
              name: 'Vertical',
              canSetTeamLead: false,
              canSetProbation: false,
            },
            canManagePositions: false,
          }),
        }),
      });
    const old = render(view());
    await waitFor(() => expect(state.edit?.lib).not.toBeNull());
    await act(async () => {
      state.edit!.submit('PUBLISH');
    });
    await waitFor(() => expect(resolveContent).toBeTypeOf('function'));
    old.unmount();
    render(view());
    await act(async () => {
      resolveContent(
        response(200, {
          id: VACANCY,
          version: 4,
          updatedAt: draft().updatedAt,
          status: 'DRAFT',
          canEditContent: false,
          descriptionDoc: null,
          requirementsDoc: {
            type: 'doc',
            content: [
              { type: 'paragraph', content: [{ type: 'text', text: 'Local' }] },
            ],
          },
        }),
      );
      await Promise.resolve();
    });
    expect(
      fetcher.mock.calls.filter(([, init]) => init?.method === 'POST'),
    ).toHaveLength(0);
    expect(state.router.replace).not.toHaveBeenCalled();
  });
});

describe('D117 resource disposal without session confirmation', () => {
  it.each([false, true])(
    'preserves session cache and sends one read when prior denial forbids confirmation; replaced=%s',
    async (replaced) => {
      vi.stubGlobal(
        'ResizeObserver',
        class {
          observe() {}
          disconnect() {}
        },
      );
      const storage = vi.fn(() => {
        throw new Error('Storage blocked');
      });
      const client = makeQueryClient({
        href: () => 'http://localhost/vacancies/draft/edit',
        storage,
        replace: vi.fn(),
      });
      client.setQueryData(queryKeys.me(), { sentinel: 'unrelated-session' });
      let metadata!: (value: Response) => void;
      let docs!: (value: Response) => void;
      const fetcher = vi.fn<typeof fetch>(
        (url) =>
          new Promise((resolve) => {
            if (String(url).endsWith('/content')) docs = resolve;
            else metadata = resolve;
          }),
      );
      vi.stubGlobal('fetch', fetcher);
      const view = (nextClient = client) =>
        createElement(NextIntlClientProvider, {
          locale: 'uk',
          timeZone: 'Europe/Kyiv',
          messages,
          children: createElement(QueryClientProvider, {
            client: nextClient,
            children: createElement(VacancyEditForm, {
              vacancy: draft(),
              initialValues: vacancyFormValues(draft(), false),
              conditionsFrames: { withProbation: null, withoutProbation: null },
              initialContent: { descriptionDoc: null, requirementsDoc: null },
              vertical: {
                id: VERTICAL,
                name: 'Vertical',
                canSetTeamLead: false,
                canSetProbation: false,
              },
              canManagePositions: false,
            }),
          }),
        });
      const old = render(view());
      await waitFor(() => expect(state.edit?.lib).not.toBeNull());
      let pending!: Promise<void>;
      await act(async () => {
        pending = state.edit!.reloadLatest();
      });
      recordVacancyDenial(client, VACANCY);
      const newClient = makeQueryClient(null);
      newClient.setQueryData(queryKeys.me(), { sentinel: 'new-session' });
      if (replaced) {
        old.unmount();
        render(view(newClient));
      }
      await act(async () => {
        metadata(response(401, { code: 'UNAUTHENTICATED' }));
        await pending;
      });
      expect(
        fetcher.mock.calls.filter(([url]) => !String(url).endsWith('/content')),
      ).toHaveLength(1);
      expect(client.getQueryData(queryKeys.me())).toEqual({
        sentinel: 'unrelated-session',
      });
      if (replaced) {
        expect(state.edit!.unavailable).toBeNull();
        expect(newClient.getQueryData(queryKeys.me())).toEqual({
          sentinel: 'new-session',
        });
        expect(screen.getByRole('textbox')).toBeTruthy();
      } else {
        expect(state.edit!.unavailable).toBe('notFound');
        expect(screen.queryByRole('textbox')).toBeNull();
      }
      expect(state.disposed).toBe(1);
      await act(async () => {
        docs(
          response(200, {
            id: VACANCY,
            version: 6,
            updatedAt: draft().updatedAt,
            status: 'DRAFT',
            canEditContent: false,
            descriptionDoc: null,
            requirementsDoc: null,
          }),
        );
        await Promise.resolve();
      });
      if (!replaced) {
        await act(async () => {
          state.edit!.submit('PUBLISH');
        });
        expect(screen.queryByRole('textbox')).toBeNull();
      }
      expect(
        fetcher.mock.calls.every(
          ([, init]) => !init?.method || init.method === 'GET',
        ),
      ).toBe(true);
      expect(state.router.replace).not.toHaveBeenCalled();
    },
  );
});
