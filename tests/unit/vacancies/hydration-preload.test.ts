// @vitest-environment jsdom
import { NextIntlClientProvider } from 'next-intl';
import { createElement, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { render, cleanup, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DraftHeaderActions } from '@/components/vacancies/draft-header-actions';
import { StatusHeaderActions } from '@/components/vacancies/status-header-actions';
import { UrgencySection } from '@/components/vacancies/urgency-section';
import { VacancyConditionsPlaceholder } from '@/components/vacancies/vacancy-conditions-placeholder';
import { VacancyConditionsSlot } from '@/components/vacancies/vacancy-conditions-slot';
import { VacancyFormContentSlot } from '@/components/vacancies/vacancy-form-content-slot';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import { emptyVacancyForm } from '@/lib/vacancy-form';
import messages from '@/messages/uk.json';

const imports = vi.hoisted(() => ({
  conditions: vi.fn(),
  conditionsMount: vi.fn(),
  urgency: vi.fn(),
  draft: vi.fn(),
  status: vi.fn(),
  content: vi.fn(),
}));
vi.mock('@/lib/use-hydrated', () => ({ useHydrated: () => false }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({}),
  usePathname: () => '/vacancies',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/components/vacancies/vacancy-conditions-group', () => {
  imports.conditions();
  return {
    VacancyConditionsBody: ({ fallback }: { fallback?: ReactNode }) => {
      imports.conditionsMount();
      return fallback;
    },
  };
});
vi.mock('@/components/vacancies/urgency-toggle', () => {
  imports.urgency();
  return { default: () => null };
});
vi.mock('@/components/vacancies/draft-actions', () => {
  imports.draft();
  return { default: () => null };
});
vi.mock('@/components/vacancies/status-actions', () => {
  imports.status();
  return { default: () => null };
});
vi.mock('@/components/vacancies/vacancy-form-content', () => {
  imports.content();
  return { default: () => null };
});

const vacancy: VacancyDetail = {
  id: '11111111-1111-4111-8111-111111111111',
  number: 'V-0001',
  title: 'Медіабаєр',
  status: 'DRAFT',
  vertical: { id: '22222222-2222-4222-8222-222222222222', name: 'Гемблінг' },
  position: { id: '33333333-3333-4333-8333-333333333333', name: 'Медіабаєр' },
  teamLead: null,
  recruiters: [],
  priority: 'NORMAL',
  source: 'APP',
  openedAt: null,
  createdAt: '2026-11-02T08:00:00.000Z',
  updatedAt: '2026-11-02T08:00:00.000Z',
  headcount: 1,
  seniority: null,
  workFormat: null,
  employmentType: null,
  location: null,
  salaryMinMinor: null,
  salaryMaxMinor: null,
  salaryCurrency: null,
  probationDays: 90,
  recruiterInitiated: true,
  version: 1,
  canChangeUrgency: true,
  canSelfAssign: false,
  canAssignRecruiters: false,
  canSetTeamLead: false,
  statusActions: [],
  needsMfa: false,
};
const noop = () => {};
function show(child: ReactNode) {
  return render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages,
      children: child,
    }),
  );
}
function Conditions() {
  const form = useForm({ defaultValues: emptyVacancyForm('', false) });
  return createElement(VacancyConditionsSlot, {
    ...form,
    errors: {},
    fieldError: () => undefined,
    announce: false,
    pending: false,
    showProbation: false,
    normalizeSalary: undefined,
    onStatusChange: noop,
    frames: {
      withProbation: createElement(VacancyConditionsPlaceholder, {
        showProbation: true,
      }),
      withoutProbation: createElement(VacancyConditionsPlaceholder, {
        showProbation: false,
      }),
    },
  });
}
afterEach(cleanup);

describe('eligible chunks start while the client hydration gate is still closed', () => {
  const cases: [keyof typeof imports, () => ReactNode][] = [
    ['conditions', () => createElement(Conditions)],
    [
      'urgency',
      () =>
        createElement(UrgencySection, {
          vacancy,
          preview: false,
          Heading: 'h2',
          onRemoved: noop,
        }),
    ],
    [
      'draft',
      () =>
        createElement(DraftHeaderActions, {
          vacancy,
          plan: { stage: 'DRAFT', publishBlocked: null },
          preview: false,
          card: { removed: noop, restored: noop },
          publishRef: null,
        }),
    ],
    [
      'status',
      () =>
        createElement(StatusHeaderActions, {
          vacancy: { ...vacancy, status: 'OPEN', statusActions: ['HOLD'] },
          preview: false,
        }),
    ],
    [
      'content',
      () =>
        createElement(VacancyFormContentSlot, {
          baseline: { descriptionDoc: null, requirementsDoc: null },
          disabled: false,
          onDirtyChange: noop,
          handleRef: { current: null },
        }),
    ],
  ];
  it.each(cases)(
    '%s preloads once without exposing controls',
    async (name, child) => {
      expect(imports[name]).not.toHaveBeenCalled();
      const view = show(child());
      await waitFor(() => expect(imports[name]).toHaveBeenCalledOnce());
      if (name === 'conditions') {
        await waitFor(() => expect(imports.conditionsMount).toHaveBeenCalled());
        expect(view.container.textContent).toContain(messages.states.loading);
      }
      expect(view.container.querySelector('button,input,select')).toBeNull();
      view.rerender(
        createElement(NextIntlClientProvider, {
          locale: 'uk',
          timeZone: 'Europe/Kyiv',
          messages,
          children: child(),
        }),
      );
      await Promise.resolve();
      expect(imports[name]).toHaveBeenCalledOnce();
    },
  );
});
