// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Editor } from '@tiptap/core';
import type { UseEditorOptions } from '@tiptap/react';
import type * as TiptapReact from '@tiptap/react';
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
  useId,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type Ref,
} from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RichTextEditor } from '@/components/rich-text/rich-text-editor';
import { VacancyCreateForm } from '@/components/vacancies/vacancy-create-form';
import { VacancyEditForm } from '@/components/vacancies/vacancy-edit-form';
import { vacancyFormValues } from '@/lib/vacancy-edit-form';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import messages from '@/messages/uk.json';

// These wait for real lazy chunks, whose first load can take seconds on a busy machine; no assertion here is about speed.
configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 30_000 });

type Record = {
  options: UseEditorOptions;
  editor: Editor | null;
  live: boolean;
};
const lifecycle = vi.hoisted(() => ({
  records: new Map<string, Record>(),
  listeners: new Set<() => void>(),
  revision: 0,
  connect: false,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/vacancies/new',
}));
vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));
vi.mock('@/components/vacancies/vacancy-conditions-slot', () => ({
  VacancyConditionsSlot: ({
    onStatusChange,
  }: {
    onStatusChange: (status: 'ready') => void;
  }) => {
    useLayoutEffect(() => {
      onStatusChange('ready');
    }, [onStatusChange]);
    return null;
  },
}));
// Actual runtime and Core Editor run; this adapter deterministically separates instance/create and EditorContent connection commits.
vi.mock('@tiptap/react', async (original) => {
  const actual = await original<typeof TiptapReact>();
  return {
    ...actual,
    useEditor: (options: UseEditorOptions) => {
      const key = useId();
      let record = lifecycle.records.get(key);
      if (!record) {
        record = { options, editor: null, live: false };
        lifecycle.records.set(key, record);
      }
      record.options = options;
      useSyncExternalStore(
        (listener) => {
          lifecycle.listeners.add(listener);
          return () => {
            lifecycle.listeners.delete(listener);
          };
        },
        () => lifecycle.revision,
        () => lifecycle.revision,
      );
      useLayoutEffect(() => {
        record.live = true;
        return () => {
          record.live = false;
        };
      }, [record]);
      return record.editor;
    },
    EditorContent: ({
      editor,
      ref,
    }: {
      editor: Editor | null;
      ref?: Ref<HTMLDivElement>;
    }) => {
      const host = useRef<HTMLDivElement | null>(null);
      useLayoutEffect(() => {
        if (editor && host.current && lifecycle.connect) {
          host.current.append(editor.view.dom);
          Reflect.set(editor, 'isEditorContentInitialized', true);
        }
        return () => {
          if (editor) Reflect.set(editor, 'isEditorContentInitialized', false);
        };
      });
      return createElement('div', {
        ref: (node: HTMLDivElement | null) => {
          host.current = node;
          if (typeof ref === 'function') ref(node);
          else if (ref) ref.current = node;
        },
      });
    },
  };
});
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
  needsMfa: false,
  ...changes,
});

const t = messages.vacancyForm;
let fetcher: ReturnType<typeof vi.fn<typeof fetch>>;
beforeEach(() => {
  lifecycle.records.clear();
  lifecycle.listeners.clear();
  lifecycle.revision = 0;
  lifecycle.connect = false;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  Range.prototype.getClientRects = () =>
    Object.assign([], { item: () => null });
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  fetcher = vi.fn<typeof fetch>(async () =>
    Response.json(draft({ version: 4 })),
  );
  vi.stubGlobal('fetch', fetcher);
});
afterEach(() => {
  cleanup();
  for (const record of lifecycle.records.values()) record.editor?.destroy();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const notify = () => {
  lifecycle.revision += 1;
  for (const listener of lifecycle.listeners) listener();
};
const activeRecords = () =>
  [...lifecycle.records.values()].filter((record) => record.live);
async function instantiate() {
  await act(async () => {
    for (const record of activeRecords())
      record.editor ??= new Editor({
        ...record.options,
        onCreate: () => {},
        element: document.createElement('div'),
      });
    notify();
  });
}
async function createEvents() {
  await act(async () => {
    for (const record of activeRecords()) {
      if (!record.editor) throw new Error('Editor missing');
      record.editor.isInitialized = false;
      record.options.onCreate?.({ editor: record.editor });
      record.editor.isInitialized = true;
    }
  });
}
async function connect() {
  await act(async () => {
    lifecycle.connect = true;
    notify();
  });
}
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
const buttons = (kind: 'create' | 'draft') =>
  (kind === 'create'
    ? [t.actions.saveDraft, t.actions.create]
    : [t.edit.actions.save, t.edit.actions.publish]
  ).map((name) => screen.getByRole('button', { name }));
const writes = () =>
  fetcher.mock.calls.filter(
    ([, init]) => init?.method === 'POST' || init?.method === 'PATCH',
  );

describe('D117 actual runtime initialization gap', () => {
  it.each(['create', 'draft'] as const)(
    'keeps %s actions unavailable until create AND connected content; next explicit press writes once',
    async (kind) => {
      mount(kind);
      await waitFor(() => expect(activeRecords()).toHaveLength(2));
      for (const button of buttons(kind))
        expect(button.hasAttribute('disabled')).toBe(true);
      expect(screen.getByRole('link', { name: t.actions.leave })).toBeTruthy();
      const title = screen.getByLabelText(t.titleField.label, { exact: false });
      fireEvent.change(title, { target: { value: 'New explicit title' } });
      for (const button of buttons(kind)) fireEvent.click(button);
      fireEvent.keyDown(title, { key: 'Enter', ctrlKey: true });
      fireEvent.keyDown(title, { key: 'Enter', metaKey: true });
      const reason = document.getElementById(
        buttons(kind)[0]!.getAttribute('aria-describedby')!,
      )!;
      expect(reason.textContent).toBe(t.contentAvailability.loading);
      expect(document.activeElement).toBe(reason);
      await instantiate();
      for (const button of buttons(kind))
        expect(button.hasAttribute('disabled')).toBe(true);
      await createEvents();
      for (const button of buttons(kind))
        expect(button.hasAttribute('disabled')).toBe(true);
      expect(writes()).toHaveLength(0);
      await connect();
      await waitFor(() =>
        expect(buttons(kind)[0]!.hasAttribute('disabled')).toBe(false),
      );
      expect(writes()).toHaveLength(0);
      fireEvent.click(buttons(kind)[0]!);
      await waitFor(() => expect(writes()).toHaveLength(1));
    },
  );

  it('publishes valid readiness before availability, without waiting for isInitialized after create', async () => {
    const order: string[] = [];
    render(
      createElement(NextIntlClientProvider, {
        locale: 'uk',
        messages,
        children: createElement(RichTextEditor, {
          id: 'initialization-order',
          fieldLabel: 'Editor',
          initialDocument: null,
          resetKey: 'one',
          disabled: false,
          onChange: vi.fn(),
          onReadyChange: (ready) => {
            if (ready) order.push('ready');
          },
          onAvailabilityChange: (status) => {
            if (status === 'available') order.push('available');
          },
        }),
      }),
    );
    await waitFor(() => expect(activeRecords()).toHaveLength(1));
    expect(order).toEqual([]);
    await instantiate();
    await connect();
    expect(order).toEqual([]);
    await createEvents();
    expect(order).toEqual(['ready', 'available']);
  });
  it('keeps initialized invalid content available, focusable and reversible, then accepts a valid explicit correction', async () => {
    mount('draft');
    await waitFor(() => expect(activeRecords()).toHaveLength(2));
    await instantiate();
    await connect();
    const description = screen.getByRole('textbox', {
      name: messages.vacancies.contentEdit.description,
    });
    const editor: unknown = Reflect.get(description, 'editor');
    if (!(editor instanceof Editor)) throw new Error('Real editor missing');
    await act(async () => {
      editor.commands.insertContent('x'.repeat(50_001));
    });
    await createEvents();
    await waitFor(() =>
      expect(buttons('draft')[0]!.hasAttribute('disabled')).toBe(false),
    );
    expect(editor.isEditable).toBe(true);
    const field = description.closest(
      '[data-slot="form-field"]',
    )!.parentElement!;
    expect(
      within(field).getByText(messages.vacancies.contentEdit.errors.too_large),
    ).toBeTruthy();
    await act(async () => {
      editor.commands.insertContent('y');
    });
    fireEvent.click(buttons('draft')[0]!);
    await waitFor(() => expect(document.activeElement).toBe(description));
    expect(writes()).toHaveLength(0);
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
    expect(editor.getText()).toHaveLength(50_002);
    await act(async () => {
      editor.commands.setContent({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Valid correction' }],
          },
        ],
      });
    });
    fireEvent.click(buttons('draft')[0]!);
    await waitFor(() => expect(writes()).toHaveLength(1));
  });

  it('does not let late old create callbacks unlock a replacement parent', async () => {
    const old = mount('draft');
    await waitFor(() => expect(activeRecords()).toHaveLength(2));
    await instantiate();
    const previous = activeRecords();
    old.unmount();
    mount('draft');
    await waitFor(() => expect(activeRecords()).toHaveLength(2));
    await act(async () => {
      for (const record of previous) {
        if (!record.editor) throw new Error('Old editor missing');
        record.options.onCreate?.({ editor: record.editor });
      }
    });
    for (const button of buttons('draft'))
      expect(button.hasAttribute('disabled')).toBe(true);
    await instantiate();
    await createEvents();
    for (const button of buttons('draft'))
      expect(button.hasAttribute('disabled')).toBe(true);
    await connect();
    await waitFor(() =>
      expect(buttons('draft')[0]!.hasAttribute('disabled')).toBe(false),
    );
    expect(writes()).toHaveLength(0);
  });

  it('invalidates availability on destroy and ignores a late create event from that instance', async () => {
    const available = vi.fn();
    const ready = vi.fn();
    render(
      createElement(NextIntlClientProvider, {
        locale: 'uk',
        messages,
        children: createElement(RichTextEditor, {
          id: 'destroy-control',
          fieldLabel: 'Editor',
          initialDocument: null,
          resetKey: 'one',
          disabled: false,
          onChange: vi.fn(),
          onReadyChange: ready,
          onAvailabilityChange: available,
        }),
      }),
    );
    await waitFor(() => expect(activeRecords()).toHaveLength(1));
    await instantiate();
    await connect();
    await createEvents();
    expect(available).toHaveBeenLastCalledWith('available');
    const [record] = activeRecords();
    if (!record?.editor) throw new Error('Editor missing');
    const editor = record.editor;
    await act(async () => {
      editor.destroy();
      record.options.onCreate?.({ editor });
    });
    expect(ready).toHaveBeenLastCalledWith(false);
    expect(available).toHaveBeenLastCalledWith('loading');
    expect(
      available.mock.calls.filter(([status]) => status === 'available'),
    ).toHaveLength(1);
  });
});
