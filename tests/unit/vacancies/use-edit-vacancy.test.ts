// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, useRef, type RefObject } from 'react';
import { useForm, type UseFormReturn } from 'react-hook-form';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  FILLED_FIELDS,
  useEditVacancy,
} from '@/components/vacancies/use-edit-vacancy';
import { useVacancyResolver } from '@/components/vacancies/use-vacancy-resolver';
import type { RichTextDoc } from '@/lib/schemas/rich-text';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import type {
  ContentDocs,
  FormContentHandle,
} from '@/lib/vacancy-content-form';
import { recordVacancyDenial } from '@/lib/denial-log';
import { invalidationFilters } from '@/lib/realtime-invalidation';
import { vacancyFormValues } from '@/lib/vacancy-edit-form';
import type { VacancyFormMode, VacancyFormValues } from '@/lib/vacancy-form';
import messages from '@/messages/uk.json';

const { router, toast } = vi.hoisted(() => ({
  router: { replace: vi.fn(), refresh: vi.fn() },
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
  },
}));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/lib/toast', () => ({ toast }));

beforeAll(() =>
  Promise.all([
    import('@/lib/vacancy-edit-submit'),
    import('@/lib/vacancy-form-submit'),
    import('@/components/vacancies/edit-form-feedback'),
  ]),
);

const VERTICAL = '8b1f5a0e-0c2d-4f6e-9d7a-2b3c4d5e6f70';
const POSITION = '3f1e2d3c-4b5a-4968-8776-655443322110';
const ID = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const DETAIL_URL = `/api/v1/vacancies/${ID}`;
const t = messages.vacancyForm;

const draft = (changes: Partial<VacancyDetail> = {}): VacancyDetail => ({
  id: ID,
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
  headcount: 3,
  seniority: null,
  workFormat: null,
  employmentType: null,
  location: 'Київ',
  salaryMinMinor: null,
  salaryMaxMinor: null,
  salaryCurrency: null,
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

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const problem = (status: number, code: string) =>
  json(status, { code, errors: [] });
const doc = (text: string): RichTextDoc => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});
const STORED: ContentDocs = {
  descriptionDoc: doc('Опис'),
  requirementsDoc: null,
};
let storedContent: ContentDocs = STORED;
let contentVersion = 1;
let contentRead: (() => Promise<Response>) | null = null;
const content: { current: FormContentHandle | null } = { current: null };

interface Probe {
  form: UseFormReturn<VacancyFormValues>;
  edit: ReturnType<typeof useEditVacancy>;
  dirty: boolean;
  conditions: () => RefObject<{ ready: boolean; generation: number }>;
}

function Harness({
  onRender,
  probation = false,
}: {
  onRender: (probe: Probe) => void;
  probation?: boolean;
}) {
  const mode = useRef<VacancyFormMode>('DRAFT');
  const guard = useRef(null);
  const form = useForm<VacancyFormValues>({
    resolver: useVacancyResolver(mode, FILLED_FIELDS),
    mode: 'onTouched',
    defaultValues: vacancyFormValues(draft(), false),
  });
  const conditions = useRef({ ready: true, generation: 0 });
  const edit = useEditVacancy({
    form,
    modeRef: mode,
    guard: guard as RefObject<null>,
    vacancy: draft(),
    conditions,
    initialContent: STORED,
    content,
    shown: { teamLead: false, probation },
  });
  onRender({
    form,
    edit,
    conditions: () => conditions,
    dirty: form.formState.isDirty,
  });
  void form.formState.errors;
  return null;
}

let fetchSpy: ReturnType<typeof vi.fn<typeof fetch>>;
let queryClient: QueryClient;
let latest: Probe | null = null;
const current = () => latest!;

async function mount() {
  const tree = (probation: boolean) =>
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages,
      children: createElement(QueryClientProvider, {
        client: queryClient,
        children: createElement(Harness, {
          probation,
          onRender: (probe) => {
            latest = probe;
          },
        }),
      }),
    });
  const view = render(tree(false));
  await waitFor(() => expect(current().edit.lib).not.toBeNull());
  return {
    ...view,
    role: (probation: boolean) => view.rerender(tree(probation)),
  };
}

const answers = (...list: Response[]) => {
  for (const answer of list) fetchSpy.mockResolvedValueOnce(answer);
};
const calls = () =>
  fetchSpy.mock.calls.map(([url, init]) => ({
    url: String(url),
    method: init?.method ?? 'GET',
    body: init?.body ? (JSON.parse(String(init.body)) as unknown) : undefined,
  }));

const press = async (action: VacancyFormMode) => {
  await act(async () => {
    current().edit.submit(action);
  });
};
const type = (field: keyof VacancyFormValues, value: string) =>
  act(async () => {
    current().form.setValue(field, value, { shouldDirty: true });
  });
const lastToast = (kind: 'error' | 'warning' | 'success') =>
  toast[kind].mock.calls.at(-1) as [
    string,
    {
      action?: { label: string; onAction: () => void };
      id?: string;
      description?: string;
    },
  ];

beforeEach(() => {
  fetchSpy = vi.fn<typeof fetch>();
  storedContent = STORED;
  contentVersion = 1;
  contentRead = null;
  content.current = { collect: () => ({}), captureReadiness: () => () => true };
  vi.stubGlobal('fetch', (url: RequestInfo | URL, init?: RequestInit) =>
    String(url).endsWith('/content')
      ? contentRead
        ? contentRead()
        : Promise.resolve(
            json(200, {
              id: ID,
              version: contentVersion,
              updatedAt: '2026-11-16T08:00:00.000Z',
              status: 'DRAFT',
              canEditContent: false,
              ...storedContent,
            }),
          )
      : fetchSpy(url, init),
  );
  queryClient = new QueryClient();
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('useEditVacancy: what the form does after each answer [S3.3 review]', () => {
  it('adopts the saved draft when the publish is refused after a good save: clean form, flagged field, next publish uses the new version', async () => {
    await mount();
    await type('location', 'Харків');
    answers(
      json(200, draft({ location: 'Харків', version: 4 })),
      problem(409, 'POSITION_INACTIVE'),
    );
    await press('PUBLISH');
    await waitFor(() =>
      expect(current().form.formState.errors.positionId?.message).toBe(
        'positionInactive',
      ),
    );
    expect(current().dirty).toBe(false);
    expect(current().form.getValues('location')).toBe('Харків');
    expect(current().edit.baseline.version).toBe(4);
    expect(calls().map(({ method }) => method)).toEqual(['PATCH', 'POST']);
    expect(lastToast('error')[0]).toBe(messages.vacancyForm.edit.toast.refused);

    answers(json(200, { ...draft({ version: 5 }), status: 'OPEN' }));
    await press('PUBLISH');
    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith(`/vacancies/${ID}`),
    );
    expect(calls().at(-1)).toMatchObject({
      method: 'POST',
      body: { expectedVersion: 4 },
    });
  });

  it('reloads the stored draft after a stale answer: the form takes its values and the next save carries its version', async () => {
    await mount();
    await type('location', 'Харків');
    answers(
      problem(409, 'STALE_STATE'),
      json(200, draft({ location: 'Одеса', version: 5 })),
    );
    await press('DRAFT');
    await waitFor(() => expect(current().edit.stale).toBe(true));
    expect(lastToast('warning')[1].id).toBe(`stale:vacancy:${ID}`);
    expect(lastToast('warning')[1].description).toBeUndefined();
    expect(current().form.getValues('location')).toBe('Харків');

    contentVersion = 6;
    answers(json(200, draft({ location: 'Одеса', version: 6 })));
    await act(async () => {
      await current().edit.reloadLatest();
    });
    expect(current().form.getValues('location')).toBe('Одеса');
    expect(current().edit.baseline.version).toBe(6);
    expect(current().edit.stale).toBe(false);

    await type('location', 'Дніпро');
    answers(json(200, draft({ location: 'Дніпро', version: 7 })));
    await press('DRAFT');
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(calls().at(-1)).toMatchObject({
      method: 'PATCH',
      body: { location: 'Дніпро', expectedVersion: 6 },
    });
  });

  it('a draft that was published elsewhere refreshes the page into the not-a-draft state, no toast', async () => {
    await mount();
    await type('location', 'Харків');
    answers(problem(409, 'VACANCY_NOT_DRAFT'));
    await press('DRAFT');
    await waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
    expect(toast.error).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('a reload that finds the draft already published refreshes the page too', async () => {
    await mount();
    await type('location', 'Харків');
    answers(
      problem(409, 'STALE_STATE'),
      json(200, draft({ location: 'Одеса', version: 5 })),
    );
    await press('DRAFT');
    await waitFor(() => expect(current().edit.stale).toBe(true));
    answers(json(200, { ...draft({ version: 6 }), status: 'OPEN' }));
    await act(async () => {
      await current().edit.reloadLatest();
    });
    expect(router.refresh).toHaveBeenCalledOnce();
    expect(current().form.getValues('location')).toBe('Харків');
  });

  it('the «Повторити» of a failed reload runs the reload again, never the save', async () => {
    await mount();
    await type('location', 'Харків');
    answers(
      problem(409, 'STALE_STATE'),
      json(200, draft({ location: 'Одеса', version: 5 })),
    );
    await press('DRAFT');
    await waitFor(() => expect(current().edit.stale).toBe(true));

    answers(problem(500, 'INTERNAL'));
    await act(async () => {
      await current().edit.reloadLatest();
    });
    const [title, options] = lastToast('error');
    expect(title).toBe(t.toast.failed);
    expect(options.action?.label).toBe(t.toast.retry);
    const before = calls().length;

    contentVersion = 6;
    answers(json(200, draft({ location: 'Одеса', version: 6 })));
    await act(async () => {
      options.action!.onAction();
    });
    await waitFor(() => expect(current().edit.baseline.version).toBe(6));
    expect(calls().slice(before)).toEqual([
      { url: DETAIL_URL, method: 'GET', body: undefined },
    ]);
    expect(current().form.getValues('location')).toBe('Одеса');
  });

  it('the «Повторити» of a failed save runs the save again with the same change', async () => {
    await mount();
    await type('location', 'Харків');
    fetchSpy.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await press('DRAFT');
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    const [title, options] = lastToast('error');
    expect(title).toBe(t.toast.noConnection);

    answers(json(200, draft({ location: 'Харків', version: 4 })));
    await act(async () => {
      options.action!.onAction();
    });
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(calls().map(({ method }) => method)).toEqual(['PATCH', 'PATCH']);
  });

  it('a retry after a lost answer finds the change stored and finishes as a save, with no stale warning [BUG-S3-5]', async () => {
    await mount();
    await type('location', 'Харків');
    fetchSpy.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await press('DRAFT');
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    const { action } = lastToast('error')[1];

    contentVersion = 4;
    answers(
      problem(409, 'STALE_STATE'),
      json(200, draft({ location: 'Харків', version: 4 })),
    );
    await act(async () => {
      action!.onAction();
    });
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(toast.warning).not.toHaveBeenCalled();
    expect(current().edit.stale).toBe(false);
    expect(lastToast('success')[0]).toBe(t.toast.draftSaved);
    expect(String(router.replace.mock.calls[0]![0])).toContain('status=DRAFT');
  });

  it.each([
    ['headcount', '', 'headcountRange'],
    ['headcount', '0', 'headcountRange'],
  ] as const)(
    'a cleared %s is a required-field error and nothing is sent [S3.3 review]',
    async (field, value, code) => {
      await mount();
      await type(field, value);
      await press('DRAFT');
      await waitFor(() =>
        expect(current().form.formState.errors[field]?.message).toBe(code),
      );
      expect(fetchSpy).not.toHaveBeenCalled();
    },
  );

  it('fields stay locked while a reload runs, and a press during it is ignored', async () => {
    await mount();
    let release = () => {};
    fetchSpy.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          release = () => resolve(json(200, draft({ version: 4 })));
        }),
    );
    let reload: Promise<void> = Promise.resolve();
    await act(async () => {
      reload = current().edit.reloadLatest();
    });
    await waitFor(() => expect(current().edit.pending).toBe(true));
    await press('DRAFT');
    expect(fetchSpy).toHaveBeenCalledOnce();
    await act(async () => {
      release();
      await reload;
    });
    expect(current().edit.pending).toBe(false);
  });
});

describe('useEditVacancy: «Опис» and «Вимоги» in the draft form [VAC-01, D117]', () => {
  it('sends only the changed documents with the other fields in one PATCH', async () => {
    content.current = {
      collect: () => ({ requirementsDoc: doc('Вимоги') }),
      captureReadiness: () => () => true,
    };
    await mount();
    await type('location', 'Харків');
    answers(json(200, draft({ location: 'Харків', version: 4 })));
    await press('DRAFT');
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(calls()).toEqual([
      {
        url: DETAIL_URL,
        method: 'PATCH',
        body: {
          location: 'Харків',
          requirementsDoc: doc('Вимоги'),
          expectedVersion: 3,
        },
      },
    ]);
  });

  it('a content-only change is a save of its own, and a cleared field is sent as null', async () => {
    content.current = {
      collect: () => ({ descriptionDoc: null }),
      captureReadiness: () => () => true,
    };
    await mount();
    answers(json(200, draft({ version: 4 })));
    await press('DRAFT');
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(calls()).toEqual([
      {
        url: DETAIL_URL,
        method: 'PATCH',
        body: { descriptionDoc: null, expectedVersion: 3 },
      },
    ]);
  });

  it('an invalid document blocks the send and the next press works again', async () => {
    const collect = vi.fn<FormContentHandle['collect']>(() => null);
    content.current = { collect, captureReadiness: () => () => true };
    await mount();
    await type('location', 'Харків');
    await press('DRAFT');
    expect(collect).toHaveBeenCalledOnce();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(current().edit.pending).toBe(false);

    collect.mockReturnValue({});
    answers(json(200, draft({ location: 'Харків', version: 4 })));
    await press('DRAFT');
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(calls()).toHaveLength(1);
  });

  it('an absent editor chunk blocks metadata writes until a new deliberate press after mount', async () => {
    content.current = null;
    await mount();
    await type('location', 'Харків');
    await press('DRAFT');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(current().edit.pending).toBe(false);
    content.current = {
      collect: () => ({}),
      captureReadiness: () => () => true,
    };
    answers(json(200, draft({ location: 'Харків', version: 4 })));
    await press('DRAFT');
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(calls()).toHaveLength(1);
  });

  it('a refused publish after a good save makes the sent documents the new baseline', async () => {
    content.current = {
      collect: () => ({ requirementsDoc: doc('Вимоги') }),
      captureReadiness: () => () => true,
    };
    await mount();
    answers(
      json(200, draft({ version: 4 })),
      problem(409, 'POSITION_INACTIVE'),
    );
    await press('PUBLISH');
    await waitFor(() => expect(current().edit.baseline.version).toBe(4));
    expect(current().edit.contentBaseline).toEqual({
      descriptionDoc: doc('Опис'),
      requirementsDoc: doc('Вимоги'),
    });
  });

  it.each([true, false])(
    'uses the latest committed probation visibility when a reload completes: %s',
    async (probation) => {
      const view = await mount();
      await act(async () => view.role(!probation));
      let finish: (response: Response) => void = () => {
        throw new Error('No content read pending');
      };
      let started = false;
      contentRead = () => {
        started = true;
        return new Promise((resolve) => {
          finish = resolve;
        });
      };
      answers(json(200, draft({ version: 6 })));
      let reloading: Promise<void> = Promise.resolve();
      await act(async () => {
        reloading = current().edit.reloadLatest();
      });
      await waitFor(() => expect(started).toBe(true));
      await act(async () => view.role(probation));
      await act(async () => {
        finish(
          json(200, {
            id: ID,
            status: 'DRAFT',
            version: 6,
            updatedAt: '2026-11-16T08:00:00.000Z',
            canEditContent: false,
            ...storedContent,
          }),
        );
        await reloading;
      });
      expect(current().edit.baseline.version).toBe(6);
      expect(current().form.getValues('probationDays')).toBe(
        probation ? '90' : '',
      );
    },
  );

  it('«Завантажити актуальну» also takes the stored documents', async () => {
    await mount();
    await type('location', 'Харків');
    answers(problem(409, 'STALE_STATE'), json(200, draft({ version: 5 })));
    await press('DRAFT');
    await waitFor(() => expect(current().edit.stale).toBe(true));

    storedContent = { descriptionDoc: null, requirementsDoc: doc('Нові') };
    contentVersion = 6;
    answers(json(200, draft({ version: 6 })));
    await act(async () => {
      await current().edit.reloadLatest();
    });
    expect(current().edit.contentBaseline).toEqual(storedContent);
    expect(current().edit.baseline.version).toBe(6);
  });
});

describe('D117 paired reload security', () => {
  it.each(['metadata-first', 'content-first'])(
    'keeps dirty buffers for mismatched revisions: %s',
    async (order) => {
      await mount();
      await type('location', 'Local buffer');
      let metadata!: (response: Response) => void;
      let docs!: (response: Response) => void;
      fetchSpy.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            metadata = resolve;
          }),
      );
      contentRead = () =>
        new Promise((resolve) => {
          docs = resolve;
        });
      let loading!: Promise<void>;
      await act(async () => {
        loading = current().edit.reloadLatest();
      });
      const a = () =>
        metadata(json(200, draft({ version: 6, location: 'Remote' })));
      const b = () =>
        docs(
          json(200, {
            id: ID,
            version: 7,
            updatedAt: draft().updatedAt,
            status: 'DRAFT',
            canEditContent: false,
            ...STORED,
          }),
        );
      await act(async () => {
        (order === 'metadata-first' ? a : b)();
      });
      await act(async () => {
        (order === 'metadata-first' ? b : a)();
        await loading;
      });
      expect(current().edit.baseline.version).toBe(3);
      expect(current().form.getValues('location')).toBe('Local buffer');
      expect(current().dirty).toBe(true);
      expect(current().edit.stale).toBe(true);
      expect(calls().every(({ method }) => method === 'GET')).toBe(true);
    },
  );
});

describe('D117 lazy continuation ownership', () => {
  it('starts no coordinated read if access changes while its module is awaited', async () => {
    await mount();
    let pending!: Promise<void>;
    await act(async () => {
      pending = current().edit.reloadLatest();
      recordVacancyDenial(queryClient, ID);
      await pending;
    });
    expect(calls()).toHaveLength(0);
    expect(current().edit.baseline.version).toBe(3);
  });
});

describe('D117 edit cancellation releases only its recoverable lock [C2]', () => {
  it.each([
    'patch-body-failure',
    'patch-role-epoch',
    'canonical-body-failure',
    'canonical-role-epoch',
  ])(
    'accepts a new explicit press after %s without automatic replay',
    async (path) => {
      await mount();
      await type('location', 'Retained local buffer');
      let finish!: (response: Response) => void;
      if (path.startsWith('canonical')) {
        answers(
          problem(409, 'STALE_STATE'),
          json(200, draft({ location: 'Retained local buffer', version: 4 })),
        );
        contentRead = () =>
          new Promise((resolve) => {
            finish = resolve;
          });
      } else
        fetchSpy.mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              finish = resolve;
            }),
        );
      await press('PUBLISH');
      await waitFor(() => expect(finish).toBeTypeOf('function'));
      expect(current().edit.pendingMode).toBe('PUBLISH');
      const gate = current().conditions();
      gate.current = { ready: false, generation: gate.current.generation + 1 };
      if (path.endsWith('role-epoch'))
        gate.current = { ready: true, generation: gate.current.generation + 1 };
      await act(async () => {
        finish(
          path.startsWith('canonical')
            ? json(200, {
                id: ID,
                version: 4,
                updatedAt: draft().updatedAt,
                status: 'DRAFT',
                canEditContent: false,
                ...STORED,
              })
            : problem(500, 'INTERNAL'),
        );
      });
      await waitFor(() => expect(current().edit.pendingMode).toBeNull());
      expect(current().form.getValues('location')).toBe(
        'Retained local buffer',
      );
      expect(current().dirty).toBe(true);
      expect(calls().filter(({ method }) => method === 'POST')).toHaveLength(0);
      const before = calls().length;
      gate.current = { ready: true, generation: gate.current.generation + 1 };
      await act(async () => {
        await Promise.resolve();
      });
      expect(calls()).toHaveLength(before);
      contentRead = null;
      answers(
        json(200, draft({ location: 'Retained local buffer', version: 4 })),
      );
      await press('DRAFT');
      await waitFor(() => expect(router.replace).toHaveBeenCalledOnce());
      expect(
        calls()
          .slice(before)
          .map(({ method }) => method),
      ).toEqual(['PATCH']);
    },
  );

  it('an old owner cannot clear the pending state or lock of a replacement owner', async () => {
    const old = await mount();
    await type('location', 'Old owner buffer');
    let oldReply!: (response: Response) => void;
    fetchSpy.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          oldReply = resolve;
        }),
    );
    await press('PUBLISH');
    await waitFor(() => expect(oldReply).toBeTypeOf('function'));
    old.unmount();
    queryClient = new QueryClient();
    await mount();
    await type('location', 'New owner buffer');
    let newReply!: (response: Response) => void;
    fetchSpy.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          newReply = resolve;
        }),
    );
    await press('DRAFT');
    await waitFor(() => expect(newReply).toBeTypeOf('function'));
    await act(async () => {
      oldReply(problem(500, 'INTERNAL'));
    });
    expect(current().edit.pendingMode).toBe('DRAFT');
    await press('PUBLISH');
    expect(calls()).toHaveLength(2);
    expect(current().form.getValues('location')).toBe('New owner buffer');
    await act(async () => {
      newReply(json(200, draft({ location: 'New owner buffer', version: 4 })));
    });
    await waitFor(() => expect(router.replace).toHaveBeenCalledOnce());
  });
});

describe('a live change while the draft form is open [ADR-007]', () => {
  it.each(['draft_changed', 'updated'])(
    'keeps the typed value after vacancy %s and sends nothing',
    async (kind) => {
      await mount();
      await type('location', 'Харків');
      await act(async () => {
        for (const filter of invalidationFilters([
          {
            entityType: 'vacancy',
            entityId: ID,
            verticalId: null,
            kind,
            mutationId: null,
            at: '2026-12-23T10:00:00.000Z',
          },
        ]))
          await queryClient.invalidateQueries(filter);
      });
      expect(current().form.getValues('location')).toBe('Харків');
      expect(current().dirty).toBe(true);
      expect(calls()).toEqual([]);
    },
  );
});
