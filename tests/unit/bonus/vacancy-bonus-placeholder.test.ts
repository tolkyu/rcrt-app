import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, use } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VacancyBonusSection } from '@/components/bonus/vacancy-bonus-section';
import { appClientMessages } from '@/lib/app-client-messages';
import type { BonusViewer } from '@/lib/bonus-access';
import { queryKeys } from '@/lib/query-keys';
import type { VacancyBonus } from '@/lib/schemas/bonus';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import messages from '@/messages/uk.json';

vi.mock('@/components/bonus/vacancy-bonus-block', () => {
  const never = new Promise<never>(() => {});
  return { VacancyBonusBlock: () => use(never) };
});

const VERTICAL = '11111111-1111-4111-8111-111111111111';
const ME = '22222222-2222-4222-8222-222222222222';
const vacancy = {
  id: '33333333-3333-4333-8333-333333333333',
  status: 'OPEN',
  vertical: { id: VERTICAL, name: 'Гемблінг' },
  position: { id: '44444444-4444-4444-8444-444444444444', name: 'Посада' },
  recruiters: [{ id: ME, fullName: 'Я', isActive: true }],
} as unknown as VacancyDetail;
const viewer: BonusViewer = {
  userId: ME,
  grants: [
    {
      permission: 'bonus.amount.read',
      scope: 'ASSIGNED',
      stage: null,
      verticalIds: [VERTICAL],
    },
  ],
};

async function show(seed?: VacancyBonus) {
  const client = new QueryClient();
  if (seed)
    client.setQueryData(
      queryKeys.vacancyBonus(vacancy.id, vacancy.position!.id),
      seed,
    );
  const section = createElement(VacancyBonusSection, { vacancy, viewer });
  const view = render(
    createElement(
      QueryClientProvider,
      { client },
      createElement(NextIntlClientProvider, {
        locale: 'uk',
        messages: appClientMessages(messages),
        timeZone: 'Europe/Kyiv',
        children: section,
      }),
    ),
  );
  await Promise.resolve();
  return view.container;
}

afterEach(cleanup);

describe('vacancy bonus placeholder [BONUS-16]', () => {
  it('shows nothing to a non-admin without terms', async () => {
    expect((await show()).innerHTML).toBe('');
  });

  it('reserves the rows when the terms are hydrated', async () => {
    const container = await show({
      terms: { amountMinor: '100000', scheme: 'SPLIT_30_70' },
      source: 'POSITION',
    });
    const placeholder = container.querySelector('[aria-hidden="true"]');
    expect(placeholder?.children).toHaveLength(2);
  });
});
