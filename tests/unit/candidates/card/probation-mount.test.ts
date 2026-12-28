import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CandidatePipelinePanel } from '@/components/candidates/candidate-pipeline-panel';
import { candidateCardApplicationSchema } from '@/lib/schemas/candidate-card';
import messages from '@/messages/uk.json';
import { id } from './offer-harness';

vi.mock('@/components/probation/candidate-probation', () => ({
  default: () => createElement('div', { 'data-testid': 'probation-block' }),
}));
vi.mock('@/components/offer/candidate-offer', () => ({
  default: () => createElement('div', { 'data-testid': 'offer-block' }),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/candidates/1',
  useSearchParams: () => new URLSearchParams(),
}));

afterEach(cleanup);

function mount(stage: string, offerState?: string) {
  const application = candidateCardApplicationSchema.parse({
    id,
    version: 3,
    canReject: false,
    canWithdraw: false,
    canReactivate: false,
    canManageInterview: false,
    subState: null,
    meetLinkStored: true,
    onBehalf: false,
    actions: [],
    stage,
    reachedStage: 'OFFER',
    stageEnteredAt: '2026-11-01T09:00:00.000Z',
    closedAt: null,
    vacancy: { id, number: 'V-0001', title: 'Вакансія' },
    owner: { id, fullName: 'Відповідальний', isActive: true },
    ...(offerState ? { offerState: { state: offerState } } : {}),
  });
  render(
    createElement(QueryClientProvider, {
      client: new QueryClient(),
      children: createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages,
        children: createElement(CandidatePipelinePanel, {
          candidateId: id,
          application,
          grants: [],
          access: {
            state: { kind: 'readable' },
            enabled: () => true,
            capture: () => ({ isCurrent: () => true }),
          } as never,
          messageOpen: false,
          onMessageToggle: () => undefined,
          onReactivate: () => undefined,
          routing: {
            capture: () => ({ isCurrent: () => true }),
            onPick: () => undefined,
            onRouted: () => undefined,
          },
          onPipeline: () => undefined,
          onClose: () => undefined,
        }),
      }),
    }),
  );
}

describe('probation block mount [PROB-07]', () => {
  it.each([
    ['OFFER', 'ACCEPTED'],
    ['REJECTED', 'ACCEPTED'],
    ['PROBATION', 'ACCEPTED'],
    ['PROBATION_PASSED', undefined],
    ['PROBATION_FAILED', undefined],
  ])('mounts at %s with offer %s', async (stage, offerState) => {
    mount(stage, offerState);
    expect(await screen.findByTestId('probation-block')).toBeTruthy();
  });

  it.each([
    ['OFFER', 'SENT'],
    ['OFFER', 'NONE'],
    ['REJECTED', 'DECLINED'],
    ['IN_WORK', undefined],
  ])('is absent at %s with offer %s', async (stage, offerState) => {
    mount(stage, offerState);
    if (offerState) await screen.findByTestId('offer-block');
    expect(screen.queryByTestId('probation-block')).toBeNull();
  });
});
