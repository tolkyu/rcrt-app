import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { vi } from 'vitest';
import CandidateOffer from '@/components/offer/candidate-offer';
import { queryKeys } from '@/lib/query-keys';
import type { Me } from '@/lib/schemas/me';
import type { OfferView, OfferVersionView } from '@/lib/schemas/offer-read';
import messages from '@/messages/uk.json';

export const id = '11111111-1111-4111-8111-111111111111';
export const offerId = '33333333-3333-4333-8333-333333333333';
export const copy = messages.applications.offer;

export const terms = {
  amountMinor: '250000',
  currency: 'USD' as const,
  grossNet: 'NET' as const,
  period: 'MONTH' as const,
  startDate: '2099-03-01',
  probationDays: 60,
  additionalTerms: 'Віддалена робота',
};

export const version = (
  patch: Partial<OfferVersionView> = {},
): OfferVersionView => ({
  id: offerId,
  versionNo: 1,
  state: 'DRAFT',
  terms,
  ...patch,
});

export const view = (patch: Partial<OfferView> = {}): OfferView => ({
  applicationVersion: 4,
  state: 'DRAFT',
  versions: [version()],
  actions: [],
  warnings: [],
  ...patch,
});

export const application = {
  id,
  candidateId: id,
  vacancyId: id,
  verticalId: id,
  positionId: null,
  stage: 'OFFER',
  ownerId: id,
  sourcerId: id,
  sourceType: 'DIRECT',
  version: 5,
  stageEnteredAt: '2026-12-27T09:00:00.000Z',
  createdAt: '2026-12-27T09:00:00.000Z',
};

export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status });

export const problem = (
  status: number,
  code: string,
  errors: { path: string; code: string }[] = [],
) => json({ code, errors }, status);

export interface Sent {
  readonly method: string;
  readonly path: string;
  readonly body: Record<string, unknown>;
  readonly key: string | null;
}

export function mount({
  data = view(),
  canSetProbation = false,
  permissions = ['offer.send', 'offer.file.read'],
  global = false,
  signers = [],
  write,
  range,
}: {
  data?: OfferView | null;
  canSetProbation?: boolean;
  permissions?: Me['grants'][number]['permission'][];
  global?: boolean;
  signers?: { id: string; fullName: string }[];
  write?: (sent: Sent) => Response | Promise<Response>;
  range?: { min: string; max: string; currency: string };
} = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  let current = data;
  const sent: Sent[] = [];
  const reads: string[] = [];
  const request = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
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
      if (path.endsWith('/offer/signers')) return json({ items: signers });
      if (path.includes('/vacancies/'))
        return new Promise<Response>(() => undefined);
      return current ? json(current) : problem(500, 'INTERNAL');
    },
  );
  vi.stubGlobal('fetch', request);
  if (range)
    client.setQueryData(queryKeys.vacancy(id), {
      salaryMinMinor: range.min,
      salaryMaxMinor: range.max,
      salaryCurrency: range.currency,
    });
  const enabled = vi.fn(() => true);
  const access = {
    state: { kind: 'readable' as const },
    enabled,
    capture: () => ({ isCurrent: enabled }),
  };
  const tree = () =>
    createElement(QueryClientProvider, {
      client,
      children: createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages,
        children: createElement(CandidateOffer, {
          candidateId: id,
          applicationId: id,
          vacancyId: id,
          verticalId: id,
          candidateName: 'Кандидат',
          telegram: '@candidate',
          state: data?.state ?? 'NONE',
          grants: [
            ...permissions,
            ...(canSetProbation ? ['probation.length.set' as const] : []),
          ].map((permission) => ({
            permission,
            scope: global ? ('GLOBAL' as const) : ('VERTICAL' as const),
            stage: null,
            verticalIds: global ? null : [id],
          })),
          access,
        }),
      }),
    });
  render(tree());
  return {
    client,
    sent,
    reads,
    serve: (next: OfferView) => {
      current = next;
    },
  };
}
