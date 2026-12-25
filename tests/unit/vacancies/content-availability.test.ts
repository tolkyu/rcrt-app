// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import {
  createElement,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type * as ReactModule from 'react';
import type { ComponentType } from 'react';
import type * as LoadedComponentModule from '@/lib/use-loaded-component';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RichTextEditorProps } from '@/components/rich-text/rich-text-editor';
import { RichTextEditor } from '@/components/rich-text/rich-text-editor';
import { VacancyCreateForm } from '@/components/vacancies/vacancy-create-form';
import { VacancyEditForm } from '@/components/vacancies/vacancy-edit-form';
import { vacancyFormValues } from '@/lib/vacancy-edit-form';
import { parseEditorDocument } from '@/lib/rich-text-editor-document';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import messages from '@/messages/uk.json';

configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 30_000 });

type Availability = 'loading' | 'failed' | 'available';
const state = vi.hoisted(() => ({
  outer: 'available' as Availability,
  conditions: 'ready' as 'ready' | 'loading' | 'failed',
  failRuntimeImports: false,
  runtimeImport: null as Promise<void> | null,
  outerPromise: null as Promise<void> | null,
  wrappers: new Map<unknown, unknown>(),
  runtime: {} as Record<string, Availability>,
  promises: {} as Record<string, Promise<void>>,
  invalidInitial: false,
  router: { replace: vi.fn(), refresh: vi.fn() },
}));
vi.mock('react', async (original) => {
  const actual = await original<typeof ReactModule>();
  const lazy: typeof actual.lazy = (load) =>
    actual.lazy(async () => {
      if (String(load).includes('rich-text-editor-runtime')) {
        if (state.runtimeImport) await state.runtimeImport;
        if (state.failRuntimeImports) throw new Error('Runtime import failed');
      }
      return load();
    });
  return { ...actual, lazy };
});
vi.mock('@/lib/use-loaded-component', async (original) => {
  const actual = await original<typeof LoadedComponentModule>();
  const useLoadedComponent: typeof actual.useLoadedComponent = <Props>(
    load: () => Promise<ComponentType<Props>>,
  ) => {
    if (!String(load).includes('vacancy-form-content'))
      return actual.useLoadedComponent(load);
    let held = state.wrappers.get(load) as typeof load | undefined;
    if (!held) {
      held = async () => {
        if (state.outerPromise) await state.outerPromise;
        if (state.outer === 'failed') throw new Error('Outer chunk failed');
        return load();
      };
      state.wrappers.set(load, held);
    }
    return actual.useLoadedComponent(held);
  };
  return { useLoadedComponent };
});
vi.mock('next/navigation', () => ({
  useRouter: () => state.router,
  usePathname: () => '/vacancies/new',
}));
vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));
vi.mock('@/components/vacancies/vacancy-conditions-slot', () => ({
  VacancyConditionsSlot: ({
    onStatusChange,
  }: {
    onStatusChange: (status: 'ready' | 'loading' | 'failed') => void;
  }) => {
    const status = state.conditions;
    useLayoutEffect(() => {
      onStatusChange(status);
      return () => onStatusChange('loading');
    }, [onStatusChange, status]);
    return null;
  },
}));
vi.mock('@/components/rich-text/rich-text-editor-runtime', () => ({
  default: function Runtime(props: RichTextEditorProps) {
    if (state.runtime[props.id] === 'loading') throw state.promises[props.id];
    if (state.runtime[props.id] === 'failed')
      throw new Error('Runtime chunk failed');
    return createElement(RuntimeMemory, props);
  },
}));
function RuntimeMemory(props: RichTextEditorProps) {
  const [value, setValue] = useState('Buffer');
  const ready = useRef(props.onReadyChange);
  const availability = useRef(props.onAvailabilityChange);
  useLayoutEffect(() => {
    ready.current = props.onReadyChange;
    availability.current = props.onAvailabilityChange;
  });
  useEffect(() => {
    let live = true;
    queueMicrotask(() => {
      if (live) {
        ready.current(!state.invalidInitial);
        availability.current?.('available');
      }
    });
    return () => {
      live = false;
      ready.current(false);
      availability.current?.('loading');
    };
  }, []);
  return createElement(
    'div',
    null,
    createElement('textarea', {
      id: props.id,
      'aria-labelledby': props['aria-labelledby'],
      'aria-label': props.fieldLabel,
      value,
      onChange: (event: { target: { value: string } }) => {
        setValue(event.target.value);
        props.onChange(
          parseEditorDocument({
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: event.target.value }],
              },
            ],
          }),
        );
      },
    }),
    createElement(
      'button',
      {
        type: 'button',
        'data-testid': `invalid-${props.id}`,
        onClick: () =>
          props.onChange(
            parseEditorDocument({
              type: 'doc',
              content: [
                {
                  type: 'paragraph',
                  content: [
                    {
                      type: 'text',
                      text: 'unsafe',
                      marks: [
                        {
                          type: 'link',
                          attrs: { href: 'javascript:alert(1)' },
                        },
                      ],
                    },
                  ],
                },
              ],
            }),
          ),
      },
      'invalid',
    ),
  );
}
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

const DESCRIPTION = 'vacancy-content-description';
const t = messages.vacancyForm;
let fetcher: ReturnType<typeof vi.fn<typeof fetch>>;
beforeEach(() => {
  state.conditions = 'ready';
  state.failRuntimeImports = false;
  state.runtimeImport = null;
  state.outer = 'available';
  state.outerPromise = null;
  state.wrappers.clear();
  state.runtime = {};
  state.promises = {};
  state.invalidInitial = false;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  fetcher = vi.fn<typeof fetch>(async () => Response.json(draft()));
  vi.stubGlobal('fetch', fetcher);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});
function mount(kind: 'create' | 'draft') {
  const shared = {
    conditionsFrames: { withProbation: null, withoutProbation: null },
    canManagePositions: false,
  };
  return render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages,
      children: createElement(QueryClientProvider, {
        client: new QueryClient(),
        children:
          kind === 'create'
            ? createElement(VacancyCreateForm, {
                ...shared,
                initialVerticalId: VERTICAL,
                initialDraftCount: 0,
                verticals: [
                  {
                    id: VERTICAL,
                    name: 'Vertical',
                    canSetTeamLead: false,
                    canSetProbation: false,
                  },
                ],
              })
            : createElement(VacancyEditForm, {
                ...shared,
                vacancy: draft(),
                initialValues: vacancyFormValues(draft(), false),
                initialContent: { descriptionDoc: null, requirementsDoc: null },
                vertical: {
                  id: VERTICAL,
                  name: 'Vertical',
                  canSetTeamLead: false,
                  canSetProbation: false,
                },
              }),
      }),
    }),
  );
}
function buttons(kind: 'create' | 'draft'): [HTMLElement, HTMLElement] {
  const names =
    kind === 'create'
      ? [t.actions.saveDraft, t.actions.create]
      : [t.edit.actions.save, t.edit.actions.publish];
  return [
    screen.getByRole('button', { name: names[0] }),
    screen.getByRole('button', { name: names[1] }),
  ];
}

const writes = () =>
  fetcher.mock.calls.filter(
    ([, init]) => init?.method === 'POST' || init?.method === 'PATCH',
  );
function delayed(field: string) {
  let resolve!: () => void;
  state.runtime[field] = 'loading';
  state.promises[field] = new Promise((done) => {
    resolve = done;
  });
  return async () => {
    await act(async () => {
      state.runtime[field] = 'available';
      resolve();
    });
  };
}

describe('D117 runtime availability reaches the actual form footer', () => {
  it.each(['create', 'draft'] as const)(
    'disables native actions and explains an actual runtime delay: %s',
    async (kind) => {
      const release = delayed(DESCRIPTION);
      mount(kind);
      await screen.findByRole('textbox', {
        name: messages.vacancies.contentEdit.requirements,
      });
      for (const button of buttons(kind)) {
        expect(button.hasAttribute('disabled')).toBe(true);
        const id = button.getAttribute('aria-describedby');
        expect(id).toBeTruthy();
        expect(document.getElementById(id!)?.getAttribute('role')).toBe(
          'status',
        );
        fireEvent.click(button);
      }
      expect(screen.getByRole('link', { name: t.actions.leave })).toBeTruthy();
      fireEvent.keyDown(
        screen.getByLabelText(t.titleField.label, { exact: false }),
        { key: 'Enter', ctrlKey: true },
      );
      await release();
      await waitFor(() =>
        expect(buttons(kind)[0].hasAttribute('disabled')).toBe(false),
      );
      expect(writes()).toHaveLength(0);
    },
  );

  it('keeps failure until both runtime retries recover, without remounting healthy editor memory', async () => {
    state.failRuntimeImports = true;
    mount('draft');
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2));
    expect(buttons('draft')[0].hasAttribute('disabled')).toBe(true);
    state.failRuntimeImports = false;
    fireEvent.click(
      screen.getAllByRole('button', { name: messages.richText.retry })[0]!,
    );
    const description = await screen.findByRole('textbox', {
      name: messages.vacancies.contentEdit.description,
    });
    fireEvent.change(description, { target: { value: 'Kept text' } });
    const field = description.closest(
      '[data-slot="form-field"]',
    )!.parentElement!;
    fireEvent.click(
      within(field).getByRole('button', {
        name: messages.vacancies.contentEdit.clear,
      }),
    );
    const reason = document.getElementById(
      buttons('draft')[0].getAttribute('aria-describedby')!,
    )!;
    expect(reason.textContent).toContain(
      messages.vacancyForm.contentAvailability.failed,
    );
    let finish!: () => void;
    state.runtimeImport = new Promise((resolve) => {
      finish = resolve;
    });
    const release = async () => {
      await act(async () => {
        state.runtimeImport = null;
        finish();
      });
    };
    fireEvent.click(
      screen.getByRole('button', { name: messages.richText.retry }),
    );
    expect(buttons('draft')[0].hasAttribute('disabled')).toBe(true);
    await release();
    await waitFor(() =>
      expect(buttons('draft')[0].hasAttribute('disabled')).toBe(false),
    );
    fireEvent.click(
      within(field).getByRole('button', {
        name: messages.vacancies.contentEdit.undoClear,
      }),
    );
    expect(
      screen.getByRole('textbox', {
        name: messages.vacancies.contentEdit.description,
      }),
    ).toBe(description);
    expect(description).toHaveProperty('value', 'Kept text');
    expect(writes()).toHaveLength(0);
  });

  it('reports outer delay/failure/retry, with no deferred submission', async () => {
    let resolve!: () => void;
    state.outerPromise = new Promise((done) => {
      resolve = done;
    });
    state.outer = 'failed';
    mount('create');
    expect(buttons('create')[0].hasAttribute('disabled')).toBe(true);
    await act(async () => {
      resolve();
    });
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2));
    expect(buttons('create')[0].hasAttribute('disabled')).toBe(true);
    const retries = screen.getAllByRole('button', {
      name: messages.richText.retry,
    });
    expect(
      retries.map((retry) =>
        retry
          .getAttribute('aria-describedby')
          ?.split(' ')
          .map((id) => document.getElementById(id)?.textContent),
      ),
    ).toEqual([
      [expect.stringContaining(messages.vacancies.contentEdit.description)],
      [expect.stringContaining(messages.vacancies.contentEdit.requirements)],
    ]);
    state.outer = 'available';
    state.outerPromise = null;
    fireEvent.click(
      screen.getAllByRole('button', { name: messages.richText.retry })[0]!,
    );
    await screen.findByRole('textbox', {
      name: messages.vacancies.contentEdit.description,
    });
    await waitFor(() =>
      expect(buttons('create')[0].hasAttribute('disabled')).toBe(false),
    );
    expect(writes()).toHaveLength(0);
  });

  it('keeps conditions failure explanation ahead of an editor failure', async () => {
    state.conditions = 'failed';
    state.outer = 'failed';
    mount('create');
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2));
    const reason = document.getElementById(
      buttons('create')[0].getAttribute('aria-describedby')!,
    )!;
    expect(reason.textContent).toBe(messages.states.errorTitle);
    expect(buttons('create')[0].hasAttribute('disabled')).toBe(true);
  });

  it('cannot unlock replacement parent availability from an old lazy resolution', async () => {
    let oldLoaded!: () => void;
    state.outerPromise = new Promise((resolve) => {
      oldLoaded = resolve;
    });
    const old = mount('draft');
    old.unmount();
    state.outerPromise = null;
    let newLoaded!: () => void;
    state.runtimeImport = new Promise((resolve) => {
      newLoaded = resolve;
    });
    mount('draft');
    await act(async () => {
      oldLoaded();
    });
    expect(buttons('draft')[0].hasAttribute('disabled')).toBe(true);
    await act(async () => {
      state.runtimeImport = null;
      newLoaded();
    });
    await waitFor(() =>
      expect(buttons('draft')[0].hasAttribute('disabled')).toBe(false),
    );
    expect(writes()).toHaveLength(0);
  });

  it('keeps invalid loaded input available, errors focusable and Clear/Undo usable', async () => {
    mount('draft');
    const description = await screen.findByRole('textbox', {
      name: messages.vacancies.contentEdit.description,
    });
    await waitFor(() =>
      expect(buttons('draft')[0].hasAttribute('disabled')).toBe(false),
    );
    fireEvent.click(screen.getByTestId(`invalid-${DESCRIPTION}`));
    expect(buttons('draft')[0].hasAttribute('disabled')).toBe(false);
    fireEvent.click(buttons('draft')[0]);
    await waitFor(() => expect(document.activeElement).toBe(description));
    expect(writes()).toHaveLength(0);
    const field = description.closest(
      '[data-slot="form-field"]',
    )!.parentElement!;
    fireEvent.click(
      within(field).getByRole('button', {
        name: messages.vacancies.contentEdit.clear,
      }),
    );
    fireEvent.click(
      within(field).getByRole('button', {
        name: messages.vacancies.contentEdit.undoClear,
      }),
    );
    expect(
      screen.getByRole('textbox', {
        name: messages.vacancies.contentEdit.description,
      }),
    ).toBe(description);
    expect(description).toHaveProperty('value', 'Buffer');
  });
});

it('uses initialized runtime availability independently of initial invalid readiness', async () => {
  state.invalidInitial = true;
  const available = vi.fn();
  const ready = vi.fn();
  render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      messages,
      children: createElement(RichTextEditor, {
        id: DESCRIPTION,
        fieldLabel: 'Description',
        initialDocument: null,
        resetKey: 'initial',
        disabled: false,
        onChange: vi.fn(),
        onReadyChange: ready,
        onAvailabilityChange: available,
      }),
    }),
  );
  await screen.findByRole('textbox', { name: 'Description' });
  await waitFor(() => expect(ready).toHaveBeenCalledWith(false));
  expect(available).toHaveBeenLastCalledWith('available');
});
