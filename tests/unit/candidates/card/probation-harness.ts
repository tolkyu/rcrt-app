import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { vi } from 'vitest';
import CandidateProbation from '@/components/probation/candidate-probation';
import type { ProbationView } from '@/lib/schemas/probation';
import messages from '@/messages/uk.json';
import { application, id, json, problem, type Sent } from './offer-harness';

export const copy = messages.applications.probation;

export const action = (
  name: ProbationView['actions'][number]['action'],
): ProbationView['actions'][number] => ({
  action: name,
  disabledFrom: null,
  commentRequired: false,
});

export const running = (
  patch: Partial<NonNullable<ProbationView['probation']>> = {},
): NonNullable<ProbationView['probation']> => ({
  status: 'ACTIVE',
  startDate: '2026-11-01',
  days: 90,
  plannedEndDate: '2027-01-29',
  actualEndDate: null,
  progress: { day: 35, length: 90, daysLeft: 55, phase: 'RUNNING' },
  ...patch,
});

export const view = (patch: Partial<ProbationView> = {}): ProbationView => ({
  applicationVersion: 4,
  plannedFirstDay: '2026-11-20',
  acceptedOn: '2026-10-20',
  createdOn: '2026-10-01',
  plannedDays: 60,
  probation: null,
  reason: null,
  comment: null,
  actions: [],
  placesTaken: false,
  ...patch,
});

export const REASONS = [
  {
    code: 'PROBATION_REQUIREMENTS_NOT_MET',
    label: 'Не відповідає вимогам',
    requiresComment: false,
  },
  { code: 'OTHER', label: 'Інше', requiresComment: true },
];

export function mount({
  data = view(),
  stage = 'OFFER',
  write,
  reasons,
}: {
  data?: ProbationView | (() => Response);
  stage?: string;
  write?: (sent: Sent) => Response | Promise<Response>;
  reasons?: () => Response | Promise<Response>;
} = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  let current = data;
  const sent: Sent[] = [];
  const reads: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      const method = init?.method ?? 'GET';
      if (method !== 'GET') {
        const call = {
          method,
          path,
          body: JSON.parse(String(init?.body)) as Record<string, unknown>,
          key: new Headers(init?.headers).get('Idempotency-Key'),
        };
        sent.push(call);
        return write ? write(call) : json(application);
      }
      reads.push(path);
      if (path.includes('/rejection-reasons'))
        return reasons ? reasons() : json({ items: REASONS });
      if (typeof current === 'function') return current();
      return current ? json(current) : problem(500, 'INTERNAL');
    }),
  );
  const enabled = vi.fn(() => true);
  render(
    createElement(QueryClientProvider, {
      client,
      children: createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages,
        children: createElement(CandidateProbation, {
          candidateId: id,
          applicationId: id,
          vacancyId: id,
          candidateName: 'Кандидат',
          stage,
          access: {
            state: { kind: 'readable' },
            enabled,
            capture: () => ({ isCurrent: enabled }),
          },
        }),
      }),
    }),
  );
  return {
    client,
    sent,
    reads,
    serve: (next: ProbationView | (() => Response)) => {
      current = next;
    },
  };
}
