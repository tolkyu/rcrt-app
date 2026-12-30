import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api-client';
import { BonusPartsView } from '@/components/bonus/bonus-parts-view';
import { bonusPartsMessages } from '@/lib/i18n/bonus-parts-messages';
import { bonusPartFilters } from '@/lib/bonus-part-filters';
import {
  bonusPartsQuery,
  bonusPartOptionsQuery,
} from '@/lib/queries/bonus-parts';
import type { BonusPartList } from '@/lib/schemas/bonus-parts';
import messages from '@/messages/uk.json';
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('next/link', () => ({
  default: ({ href, ...props }: { href: string }) =>
    createElement('a', { href, ...props }),
}));
const id = '11111111-1111-4111-8111-111111111111';
const row: BonusPartList['items'][number] = {
  id,
  verticalId: id,
  kind: 'DAY_30',
  share: 30,
  state: 'EARNED',
  amountMinor: '30000',
  expectedOn: '2026-12-01',
  earnedOn: '2026-12-02',
  payoutMonth: null,
  recruiter: { id, fullName: 'Рекрутер', isActive: false },
  candidate: { number: '42', fullName: 'Кандидат Тестовий' },
  vacancyTitle: 'Вакансія',
  positionName: 'Посада',
};
const totals: BonusPartList['totals'] = {
  PLANNED: { count: 0, amountMinor: '0' },
  EARNED: { count: 1, amountMinor: '30000' },
  PAID: { count: 0, amountMinor: '0' },
  CANCELLED: { count: 0, amountMinor: '0' },
};
function render(
  ownOnly: boolean,
  items?: BonusPartList['items'],
  error?: Error,
  sumTotals = totals,
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  if (items)
    client.setQueryData(
      bonusPartsQuery(bonusPartFilters(new URLSearchParams(), ownOnly))
        .queryKey,
      {
        pages: [{ items, totals: sumTotals, nextCursor: null }],
        pageParams: [null],
      },
    );
  client.setQueryData(bonusPartOptionsQuery().queryKey, {
    positions: [],
    recruiters: [],
    verticals: [],
  });
  if (error)
    client
      .getQueryCache()
      .find({
        queryKey: bonusPartsQuery(
          bonusPartFilters(new URLSearchParams(), ownOnly),
        ).queryKey,
      })
      ?.setState({ status: 'error', error });
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages: bonusPartsMessages(messages),
        children: createElement(BonusPartsView, { ownOnly }),
        onError: (error) => {
          throw error;
        },
      }),
    ),
  );
}
describe('bonus list render and nested messages [BONUS-14, D21]', () => {
  it('renders loading and empty states', () => {
    expect(render(true)).toContain(messages.bonusParts.loading);
    expect(render(true, [])).toContain(messages.bonusParts.empty);
  });
  it('renders Finance rows as text, four totals and inactive recipient', () => {
    const html = render(false, [row]);
    expect(html).not.toContain('href=');
    expect(html).toContain(messages.bonusParts.inactive);
    expect(html).toContain('02.12.2026');
    expect(html).toContain('300');
    for (const label of Object.values(messages.bonusParts.states))
      expect(html).toContain(label);
    expect(html).toContain('<table');
    expect(html).toContain('<dl');
  });
  it('preserves cents in both list rows and filtered totals', () => {
    const html = render(false, [{ ...row, amountMinor: '30' }], undefined, {
      ...totals,
      PLANNED: { count: 1, amountMinor: '30' },
      EARNED: { count: 1, amountMinor: '70' },
    });
    expect(html.match(/0,30/g)).toHaveLength(3);
    expect(html).toContain('0,70');
  });
  it('renders permitted application link and hides recipient controls for own-only viewers', () => {
    const html = render(true, [
      { ...row, link: { candidateId: id, applicationId: id, vacancyId: null } },
    ]);
    expect(html).toContain(`/candidates/${id}?app=${id}`);
    expect(html).not.toContain('id="parts-recipientId"');
    expect(html).not.toContain('id="parts-verticalId"');
    expect(html).not.toContain('id="parts-sort"');
  });
  it('hides stale rows and totals when authorization is lost', () => {
    const html = render(false, [row], new ApiError(401, 'MFA_REQUIRED'));
    expect(html).not.toContain('Кандидат Тестовий');
    expect(html).not.toContain('<dl');
    expect(html).toContain(messages.bonusParts.error);
    expect(html).toContain(messages.common.retry);
  });
  it('keeps existing rows with a retry after a background network failure', () => {
    const html = render(false, [row], new Error('network'));
    expect(html).toContain('Кандидат Тестовий');
    expect(html).toContain(messages.bonusParts.error);
    expect(html).toContain(messages.common.retry);
  });
  it('retains candidate number after deletion without an application link', () => {
    const html = render(false, [
      { ...row, candidate: { number: '42', fullName: null } },
    ]);
    expect(html).toContain(messages.bonusParts.deleted);
    expect(html).toContain('42');
    expect(html).not.toContain('href=');
  });
});
