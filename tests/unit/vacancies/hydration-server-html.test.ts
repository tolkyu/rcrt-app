import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, type ReactNode } from 'react';
import { renderToReadableStream } from 'react-dom/server.edge';
import { useForm } from 'react-hook-form';
import { describe, expect, it, vi } from 'vitest';
import { DraftHeaderActions } from '@/components/vacancies/draft-header-actions';
import { StatusHeaderActions } from '@/components/vacancies/status-header-actions';
import { UrgencySection } from '@/components/vacancies/urgency-section';
import { VacancyConditionsPlaceholder } from '@/components/vacancies/vacancy-conditions-placeholder';
import { VacancyConditionsSlot } from '@/components/vacancies/vacancy-conditions-slot';
import { VacancyFormContentSlot } from '@/components/vacancies/vacancy-form-content-slot';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import { emptyVacancyForm } from '@/lib/vacancy-form';
import messages from '@/messages/uk.json';

vi.mock('next/navigation', () => ({
  useRouter: () => ({}),
  usePathname: () => '/vacancies',
  useSearchParams: () => new URLSearchParams(),
}));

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
  canDelete: false,
  canProposeFromPool: false,
  canReadRoutingGroup: false,
  needsMfa: false,
};

const noop = () => {};
async function html(child: ReactNode) {
  const client = new QueryClient();
  try {
    const stream = await renderToReadableStream(
      createElement(
        QueryClientProvider,
        { client },
        createElement(NextIntlClientProvider, {
          locale: 'uk',
          timeZone: 'Europe/Kyiv',
          messages,
          children: child,
        }),
      ),
    );
    await stream.allReady;
    return await new Response(stream).text();
  } finally {
    client.clear();
  }
}

function Conditions({ showProbation }: { showProbation: boolean }) {
  const form = useForm({ defaultValues: emptyVacancyForm('', showProbation) });
  return createElement(VacancyConditionsSlot, {
    ...form,
    errors: {},
    fieldError: () => undefined,
    announce: false,
    pending: false,
    showProbation,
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

describe('lazy vacancy controls cannot accept input in server HTML [hydration]', () => {
  it.each([true, false])(
    'conditions keep the frame, probation=%s',
    async (showProbation) => {
      const output = await html(createElement(Conditions, { showProbation }));
      expect(output).not.toMatch(/<(?:input|button|select)\b/);
      expect(output).toContain(messages.vacancyForm.location.label);
      expect(output).toContain(messages.states.loading);
    },
  );

  it('urgency has no native radio that could change without saving', async () => {
    const output = await html(
      createElement(UrgencySection, {
        vacancy,
        preview: false,
        Heading: 'h2',
        onRemoved: noop,
      }),
    );
    expect(output).not.toContain('type="radio"');
    expect(output).toContain(messages.vacancies.urgency.title);
  });

  it('draft header offers only its existing geometry placeholders', async () => {
    const output = await html(
      createElement(DraftHeaderActions, {
        vacancy,
        plan: { stage: 'DRAFT', publishBlocked: null },
        preview: false,
        card: { removed: noop, restored: noop },
        publishRef: null,
      }),
    );
    expect(output).not.toContain('<button');
    expect(output).toContain('h-11');
  });

  it('published header has no status/menu buttons before hydration', async () => {
    const output = await html(
      createElement(StatusHeaderActions, {
        vacancy: {
          ...vacancy,
          status: 'OPEN',
          statusActions: ['HOLD', 'CANCEL'],
        },
        preview: false,
      }),
    );
    expect(output).not.toContain('<button');
    expect(output).toContain('h-11');
  });

  it('nonempty draft content cannot offer Clear before its handlers exist', async () => {
    const output = await html(
      createElement(VacancyFormContentSlot, {
        baseline: {
          descriptionDoc: {
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'Збережений опис' }],
              },
            ],
          },
          requirementsDoc: null,
        },
        disabled: false,
        onDirtyChange: noop,
        handleRef: { current: null },
      }),
    );
    expect(output).not.toContain('<button');
    expect(output).toContain(messages.vacancies.contentEdit.description);
  });
});
