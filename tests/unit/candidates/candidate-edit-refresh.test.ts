import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCandidateEdit } from '@/components/candidates/form/use-candidate-edit';
import { invalidationFilters } from '@/lib/realtime-invalidation';
import type { StoredCandidate } from '@/lib/candidate-form';
import { toast } from '@/lib/toast';
import messages from '@/messages/uk.json';

const router = { refresh: vi.fn(), replace: vi.fn() };
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

const ID = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

const stored: StoredCandidate = {
  id: ID,
  version: 1,
  verticalId: OTHER,
  fullName: 'Оксана Мельничук',
  email: 'oksana@example.com',
  phone: null,
  telegram: null,
  linkedinUrl: null,
  portfolioUrls: [],
  location: 'Київ',
  currentCompany: null,
  currentTitle: null,
  expectedSalary: null,
  summaryDoc: null,
  tags: [],
  sourceChannel: null,
  consentGivenOn: null,
};

const card = (version: number) =>
  Response.json({
    id: ID,
    publicNo: '1',
    fullName: stored.fullName,
    currentTitle: null,
    currentCompany: null,
    location: null,
    linkedinUrl: null,
    portfolioUrls: [],
    tags: [],
    sourceChannel: null,
    expectedSalary: null,
    owner: { id: OTHER, fullName: 'Марія', isActive: true },
    lastActivityAt: '2026-12-07T10:00:00.000Z',
    version,
    photoFileId: null,
    canEdit: true,
    canDelete: false,
    canTransfer: false,
    canSetFormerEmployee: false,
    canClearFormerEmployee: false,
    canMerge: false,
    verticalId: '00000000-0000-4000-8000-000000000002',
    canAddToVacancy: false,
    canSubmitToPosition: false,
    applications: [],
  });

const offline = () => Promise.reject(new TypeError('offline'));
const fetchMock = vi.fn<typeof fetch>();
let next: StoredCandidate | null = null;

function mount(client = new QueryClient()) {
  return renderHook(
    () => {
      const [current, setCurrent] = useState(stored);
      router.refresh.mockImplementation(() => {
        if (next) setCurrent(next);
      });
      return useCandidateEdit(current, { current: null }, OTHER);
    },
    {
      wrapper: ({ children }: { children: ReactNode }) =>
        createElement(
          QueryClientProvider,
          { client },
          createElement(NextIntlClientProvider, {
            locale: 'uk',
            messages,
            children,
          }),
        ),
    },
  );
}

type View = ReturnType<typeof mount>;

const type = (view: View, location: string) =>
  act(async () => {
    view.result.current.handle.form.setValue('location', location, {
      shouldDirty: true,
    });
  });
const location = (view: View) =>
  view.result.current.handle.form.getValues('location');
const connectionToasts = () =>
  vi
    .mocked(toast.error)
    .mock.calls.filter(
      ([title]) => title === messages.candidates.form.toast.noConnection,
    );
const idle = (view: View) =>
  waitFor(() => expect(view.result.current.pending).toBe(false));

beforeEach(() => {
  next = null;
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('«Оновити» on the edit form always ends [STORY-CAND-01-2]', () => {
  const reload = async (view: View) => {
    await type(view, 'Одеса');
    await act(async () => view.result.current.reload());
    await idle(view);
  };

  it('unlocks with a retry when the read fails and keeps the input', async () => {
    fetchMock.mockImplementation(offline);
    const view = mount();
    await reload(view);
    expect(view.result.current.stale).toBe(true);
    expect(location(view)).toBe('Одеса');
    expect(router.refresh).not.toHaveBeenCalled();
    expect(connectionToasts()).toHaveLength(1);
    await act(async () => connectionToasts()[0]![1]!.action!.onAction());
    await idle(view);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('unlocks without a toast when the stored version is the same', async () => {
    fetchMock.mockImplementation(async () => card(1));
    const view = mount();
    await reload(view);
    expect(view.result.current.stale).toBe(false);
    expect(location(view)).toBe('Одеса');
    expect(router.refresh).not.toHaveBeenCalled();
    expect(connectionToasts()).toHaveLength(0);
  });

  it('unlocks with a retry when the page brings no new version', async () => {
    fetchMock.mockImplementation(async () => card(2));
    const view = mount();
    await reload(view);
    expect(router.refresh).toHaveBeenCalledOnce();
    expect(view.result.current.stale).toBe(true);
    expect(location(view)).toBe('Одеса');
    expect(connectionToasts()).toHaveLength(1);
  });

  it('adopts the new version the page brings', async () => {
    fetchMock.mockImplementation(async () => card(2));
    next = { ...stored, version: 2, location: 'Харків' };
    const view = mount();
    await reload(view);
    expect(view.result.current.stale).toBe(false);
    expect(location(view)).toBe('Харків');
    expect(connectionToasts()).toHaveLength(0);
  });
});

describe('the check after a lost answer always ends [STORY-CAND-01-2]', () => {
  const verify = async (read: () => Promise<Response>) => {
    let patches = 0;
    fetchMock.mockImplementation((_url, init) => {
      if (init?.method !== 'PATCH') return read();
      patches += 1;
      return patches === 1
        ? offline()
        : Promise.resolve(
            Response.json({ code: 'STALE_STATE' }, { status: 409 }),
          );
    });
    const view = mount();
    await type(view, 'Одеса');
    await act(async () => view.result.current.submit());
    await idle(view);
    vi.mocked(toast.error).mockClear();
    await act(async () => view.result.current.submit());
    return view;
  };

  it.each([
    ['the read fails', offline, 1, 0],
    ['the stored version is the same', async () => card(1), 0, 0],
    ['the page brings no new version', async () => card(2), 1, 1],
  ] as const)(
    'shows the stale state and no success when %s',
    async (_name, read, toasts, refreshes) => {
      const view = await verify(read);
      await idle(view);
      expect(view.result.current.stale).toBe(true);
      expect(view.result.current.done).toBe(false);
      expect(location(view)).toBe('Одеса');
      expect(toast.success).not.toHaveBeenCalled();
      expect(router.replace).not.toHaveBeenCalled();
      expect(router.refresh).toHaveBeenCalledTimes(refreshes);
      expect(connectionToasts()).toHaveLength(toasts);
    },
  );

  it('reports success only when the page shows the change stored', async () => {
    next = { ...stored, version: 2, location: 'Одеса' };
    const view = await verify(async () => card(2));
    await waitFor(() => expect(view.result.current.done).toBe(true));
    expect(toast.success).toHaveBeenCalledWith(messages.candidates.edit.saved);
  });
});

describe('a live change while the edit form is open [ADR-007]', () => {
  it.each(['created', 'updated', 'files_changed'])(
    'keeps the typed value after candidate %s and reads nothing',
    async (kind) => {
      const client = new QueryClient();
      const view = mount(client);
      await type(view, 'Одеса');
      await act(async () => {
        for (const filter of invalidationFilters([
          {
            entityType: 'candidate',
            entityId: ID,
            verticalId: OTHER,
            kind,
            mutationId: null,
            at: '2026-12-23T10:00:00.000Z',
          },
        ]))
          await client.invalidateQueries(filter);
      });
      expect(location(view)).toBe('Одеса');
      expect(view.result.current.stale).toBe(false);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );
});
