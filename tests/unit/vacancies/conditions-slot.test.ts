// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, useLayoutEffect, useState } from 'react';
import type { UseFormProps, UseFormReturn } from 'react-hook-form';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as FormModule from 'react-hook-form';
import type * as ConditionsModule from '@/components/vacancies/vacancy-conditions-group';
import type { VacancyFormContentSlot } from '@/components/vacancies/vacancy-form-content-slot';
import { VacancyCreateForm } from '@/components/vacancies/vacancy-create-form';
import { VacancyEditForm } from '@/components/vacancies/vacancy-edit-form';
import { VacancyConditionsPlaceholder } from '@/components/vacancies/vacancy-conditions-placeholder';
import type { VacancyFormValues } from '@/lib/vacancy-form';
import { vacancyFormValues } from '@/lib/vacancy-edit-form';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import messages from '@/messages/uk.json';

const state = vi.hoisted(() => ({
  delayed: null as Promise<void> | null,
  failed: false,
  validation: null as Promise<void> | null,
  contentMounts: 0,
  router: { replace: vi.fn(), refresh: vi.fn() },
}));
let form: UseFormReturn<VacancyFormValues>;
vi.mock('react-hook-form', async (original) => {
  const actual = await original<typeof FormModule>();
  return {
    ...actual,
    useForm: (options: UseFormProps<VacancyFormValues>) => {
      const resolver = options.resolver;
      form = actual.useForm<VacancyFormValues>({
        ...options,
        resolver: resolver
          ? async (...args) => {
              if (state.validation) await state.validation;
              return resolver(...args);
            }
          : undefined,
      });
      return form;
    },
  };
});
vi.mock('next/navigation', () => ({
  useRouter: () => state.router,
  usePathname: () => '/vacancies/new',
}));
vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));
vi.mock('@/components/vacancies/vacancy-conditions-group', async (original) => {
  const actual = await original<typeof ConditionsModule>();
  return {
    ...actual,
    VacancyConditionsBody: (
      props: Parameters<typeof actual.VacancyConditionsBody>[0],
    ) => {
      if (state.delayed) throw state.delayed;
      if (state.failed) throw new Error('Chunk unavailable');
      return createElement(actual.VacancyConditionsBody, props);
    },
  };
});
vi.mock('@/components/vacancies/vacancy-form-content-slot', () => ({
  VacancyFormContentSlot: (
    props: Parameters<typeof VacancyFormContentSlot>[0],
  ) => {
    const [value, setValue] = useState('Rich buffer');
    const { onAvailabilityChange } = props;
    useLayoutEffect(() => {
      onAvailabilityChange?.('available');
    }, [onAvailabilityChange]);
    useLayoutEffect(() => {
      state.contentMounts += 1;
      props.handleRef.current = {
        collect: () => ({}),
        captureReadiness: () => () => true,
      };
      return () => {
        props.handleRef.current = null;
      };
    }, [props.handleRef]);
    return createElement('textarea', {
      'aria-label': 'Rich text stand-in',
      value,
      onChange: (event: { target: { value: string } }) =>
        setValue(event.target.value),
    });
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

const t = messages.vacancyForm;
const frames = {
  withProbation: createElement(VacancyConditionsPlaceholder, {
    showProbation: true,
  }),
  withoutProbation: createElement(VacancyConditionsPlaceholder, {
    showProbation: false,
  }),
};
const props = {
  conditionsFrames: frames,
  initialPositions: undefined,
  canManagePositions: false,
};
let fetcher: ReturnType<typeof vi.fn<typeof fetch>>;
beforeEach(() => {
  state.delayed = null;
  state.failed = false;
  state.validation = null;
  state.contentMounts = 0;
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
function mount(kind: 'create' | 'draft', probation = false) {
  const client = new QueryClient();
  const view = (eligible: boolean) =>
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages,
      children: createElement(QueryClientProvider, {
        client,
        children:
          kind === 'create'
            ? createElement(VacancyCreateForm, {
                ...props,
                initialVerticalId: VERTICAL,
                initialDraftCount: 0,
                verticals: [
                  {
                    id: VERTICAL,
                    name: 'Vertical',
                    canSetTeamLead: false,
                    canSetProbation: eligible,
                  },
                ],
              })
            : createElement(VacancyEditForm, {
                ...props,
                vacancy: draft(),
                initialValues: vacancyFormValues(draft(), eligible),
                initialContent: { descriptionDoc: null, requirementsDoc: null },
                vertical: {
                  id: VERTICAL,
                  name: 'Vertical',
                  canSetTeamLead: false,
                  canSetProbation: eligible,
                },
              }),
      }),
    });
  const result = render(view(probation));
  return { ...result, role: (next: boolean) => result.rerender(view(next)) };
}
const writes = () =>
  fetcher.mock.calls.filter(
    ([, init]) => init?.method === 'POST' || init?.method === 'PATCH',
  );
const save = () => screen.getByRole('button', { name: t.actions.saveDraft });

describe('D117 lazy conditions body', () => {
  it.each(['create', 'draft'] as const)(
    'blocks both buttons and Ctrl/Meta Enter during delay without replay: %s',
    async (kind) => {
      let loaded!: () => void;
      state.delayed = new Promise((resolve) => {
        loaded = resolve;
      });
      mount(kind);
      const names =
        kind === 'create'
          ? [t.actions.saveDraft, t.actions.create]
          : [t.edit.actions.save, t.edit.actions.publish];
      for (const name of names) {
        const button = screen.getByRole('button', { name });
        expect(button.hasAttribute('disabled')).toBe(true);
        fireEvent.click(button);
      }
      const title = screen.getByLabelText(t.titleField.label, { exact: false });
      fireEvent.keyDown(title, { key: 'Enter', ctrlKey: true });
      fireEvent.keyDown(title, { key: 'Enter', metaKey: true });
      expect(writes()).toHaveLength(0);
      await act(async () => {
        state.delayed = null;
        loaded();
      });
      await waitFor(() =>
        expect(
          screen.getByRole('textbox', { name: t.location.label }),
        ).toBeTruthy(),
      );
      await waitFor(() =>
        expect(
          screen
            .getByRole('button', { name: names[0] })
            .hasAttribute('disabled'),
        ).toBe(false),
      );
      expect(writes()).toHaveLength(0);
      if (kind === 'draft') {
        expect(form.getValues('location')).toBe(draft().location);
        expect(form.getValues('salaryCurrency')).toBe('USD');
      }
    },
  );

  it('retains defaults, dirty/touched/errors, basics and rich-text node through body failure and local retry', async () => {
    const view = mount('draft');
    await screen.findByRole('textbox', { name: t.location.label });
    const rich = screen.getByLabelText('Rich text stand-in');
    const originalForm = form;
    await act(async () => {
      form.setValue('title', 'Retained basics', { shouldDirty: true });
      form.setValue('location', 'Local location', {
        shouldDirty: true,
        shouldTouch: true,
      });
      form.setError('location', { type: 'server', message: 'locationLength' });
    });
    state.failed = true;
    view.role(true);
    await screen.findByRole('alert');
    expect(screen.getByLabelText('Rich text stand-in')).toBe(rich);
    expect(form).toBe(originalForm);
    expect(form.getFieldState('location')).toMatchObject({
      isDirty: true,
      isTouched: true,
      error: { message: 'locationLength' },
    });
    state.failed = false;
    fireEvent.click(
      screen.getByRole('button', { name: messages.common.retry }),
    );
    await screen.findByRole('textbox', { name: t.location.label });
    expect(form.getValues()).toMatchObject({
      title: 'Retained basics',
      location: 'Local location',
      salaryCurrency: 'USD',
    });
    expect(form.getFieldState('location')).toMatchObject({
      isDirty: true,
      isTouched: true,
      error: { message: 'locationLength' },
    });
    expect(screen.getByLabelText('Rich text stand-in')).toBe(rich);
    expect(state.contentMounts).toBe(1);
    await act(async () => {
      form.reset({ ...form.getValues(), location: 'Reset baseline' });
    });
    expect(
      screen.getByRole('textbox', { name: t.location.label }),
    ).toHaveProperty('value', 'Reset baseline');
    expect(writes()).toHaveLength(0);
  });

  it('does not resume a pending validation after a role-driven registration epoch changes', async () => {
    const view = mount('create');
    await screen.findByRole('textbox', { name: t.location.label });
    await waitFor(() => expect(save().hasAttribute('disabled')).toBe(false));
    await act(async () => {
      form.setValue('title', 'Ready draft', { shouldDirty: true });
    });
    let finish!: () => void;
    state.validation = new Promise((resolve) => {
      finish = resolve;
    });
    fireEvent.click(save());
    view.role(true);
    await act(async () => {
      state.validation = null;
      finish();
    });
    expect(writes()).toHaveLength(0);
  });
});
