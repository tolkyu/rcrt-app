import { NextIntlClientProvider } from 'next-intl';
import { createElement, type ReactNode } from 'react';
import { renderToString } from 'react-dom/server.browser';
import { describe, expect, it } from 'vitest';
import { CandidatesList } from '@/components/candidates/candidates-list';
import {
  CARD_PLACEHOLDER,
  CARDS_CLASS,
  PAGER_SLOT_CLASS,
  TABLE_CLASS,
  TABLE_ROW_PLACEHOLDER,
  TABLE_WRAPPER_CLASS,
  WIDE_CELL,
} from '@/components/candidates/candidates-list-geometry';
import { CandidatesListSkeleton } from '@/components/candidates/candidates-list-skeleton';
import { CandidatesPager } from '@/components/candidates/candidates-pager';
import { candidateListItemSchema } from '@/lib/schemas/candidate';
import messages from '../../../messages/uk.json' with { type: 'json' };

const tree = (children: ReactNode) =>
  createElement(NextIntlClientProvider, {
    locale: 'uk',
    timeZone: 'Europe/Kyiv',
    messages: { candidates: messages.candidates, states: messages.states },
    children,
  });
const html = (children: ReactNode) => {
  const host = document.createElement('div');
  host.innerHTML = renderToString(tree(children));
  return host;
};
const item = candidateListItemSchema.parse({
  id: '00000000-0000-4000-8000-000000000001',
  publicNo: '1',
  fullName: 'Тестовенко Тест',
  currentTitle: null,
  currentCompany: null,
  owner: {
    id: '00000000-0000-4000-8000-000000000002',
    fullName: 'Відповідальний',
    isActive: true,
  },
  sourceChannel: 'REFERRAL',
  tags: [],
  applications: [],
  lastActivityAt: '2026-12-06T09:00:00.000Z',
  status: 'POOL',
});
const skeleton = () => html(createElement(CandidatesListSkeleton));
const list = () => html(createElement(CandidatesList, { items: [item] }));
const cells = (row: Element) => [...row.children];

describe('candidates list skeleton [CAND-04, PERF-02/03/05]', () => {
  it('renders both CSS-gated presentations with the list wrapper classes', () => {
    const host = skeleton();
    const table = host.querySelector('table');
    expect(table?.parentElement?.className).toBe(TABLE_WRAPPER_CLASS);
    expect(host.querySelector('ul')?.className).toBe(CARDS_CLASS);
    expect(table?.parentElement?.className).toContain('hidden');
    expect(table?.parentElement?.className).toContain('md:block');
    expect(host.querySelector('ul')?.className).toContain('md:hidden');
  });

  it('shares the table width classes, header and column gating with the list', () => {
    const skeletonHost = skeleton();
    const listHost = list();
    const skeletonTable = skeletonHost.querySelector('table')!;
    const listTable = listHost.querySelector('table')!;
    expect(skeletonTable.className).toBe(TABLE_CLASS);
    expect(listTable.className).toBe(TABLE_CLASS);
    expect(skeletonTable.querySelector('thead')?.outerHTML).toBe(
      listTable.querySelector('thead')?.outerHTML,
    );
    const labels = Object.values(messages.candidates.list.columns);
    expect(
      [...skeletonTable.querySelectorAll('thead th')].map(
        (th) => th.textContent,
      ),
    ).toEqual(labels);
    const gated = (row: Element) =>
      cells(row).map((cell) => cell.className.includes(WIDE_CELL));
    const skeletonRow = skeletonTable.querySelector('tbody tr')!;
    const listRow = listTable.querySelector('tbody tr')!;
    expect(cells(skeletonRow)).toHaveLength(6);
    expect(gated(skeletonRow)).toEqual(gated(listRow));
    expect(gated(skeletonRow)).toEqual([
      false,
      false,
      false,
      true,
      true,
      false,
    ]);
  });

  it('uses the typical ordinary row and card heights from the shared constants', () => {
    const host = skeleton();
    for (const row of host.querySelectorAll('tbody tr'))
      expect(row.className).toContain(TABLE_ROW_PLACEHOLDER);
    for (const card of host.querySelectorAll('ul > li'))
      expect(card.className).toContain(CARD_PLACEHOLDER);
    expect(host.querySelectorAll('tbody tr')).toHaveLength(8);
    expect(host.querySelectorAll('ul > li')).toHaveLength(8);
  });

  it('marks the region busy with one polite status and hides the placeholders', () => {
    const host = skeleton();
    const region = host.querySelector('[data-slot="candidates-list-skeleton"]');
    expect(region?.getAttribute('aria-busy')).toBe('true');
    const statuses = host.querySelectorAll('[role="status"], [aria-live]');
    expect(statuses).toHaveLength(1);
    expect(statuses[0]?.textContent).toBe(messages.states.loading);
    expect(
      host.querySelector('table')?.parentElement?.getAttribute('aria-hidden'),
    ).toBe('true');
    expect(host.querySelector('ul')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('has no controls or tab stops', () => {
    const host = skeleton();
    expect(
      host.querySelectorAll(
        'a, button, input, select, textarea, [tabindex], [role="button"]',
      ),
    ).toHaveLength(0);
  });

  it('reserves a pager slot with the pager height and margin', () => {
    const slot = skeleton().querySelector('[data-slot="pager-slot"]');
    expect(slot?.className).toBe(PAGER_SLOT_CLASS);
    expect(slot?.getAttribute('aria-hidden')).toBe('true');
    const pager = html(
      createElement(CandidatesPager, {
        count: 50,
        refreshing: false,
        hasNext: true,
        loadingMore: false,
        onLoadMore: () => {},
      }),
    );
    for (const token of PAGER_SLOT_CLASS.split(' ')) {
      const holder =
        token === 'mt-4'
          ? pager.firstElementChild
          : pager.querySelector('button');
      expect(holder?.className).toContain(token);
    }
  });
  it('shows one «Резерв» on a card: the badge is left out when a visible tag says the same, and the tag stays', () => {
    const badges = (host: Element, selector: string) =>
      [...host.querySelectorAll(`${selector} [data-slot="badge"]`)].map(
        (badge) => badge.textContent,
      );
    const same = html(
      createElement(CandidatesList, {
        items: [{ ...item, tags: ['Facebook', ' резерв '] }],
      }),
    );
    expect(badges(same, 'ul[data-list-presentation="cards"]')).toEqual([
      'Facebook',
      ' резерв ',
    ]);
    const other = html(
      createElement(CandidatesList, {
        items: [{ ...item, tags: ['Facebook'] }],
      }),
    );
    expect(badges(other, 'ul[data-list-presentation="cards"]')).toEqual([
      messages.candidates.list.badge.pool,
      'Facebook',
    ]);
    expect(badges(same, 'table tbody')).toContain(
      messages.candidates.list.badge.pool,
    );
  });

  it('truncates the role line of a candidate on one line and keeps the full text in a title', () => {
    const host = html(
      createElement(CandidatesList, {
        items: [
          {
            ...item,
            currentTitle: 'Performance-/маркетологія',
            currentCompany: 'BetMedia',
          },
        ],
      }),
    );
    const role = host.querySelector('table tbody th p');
    expect(role?.classList.contains('truncate')).toBe(true);
    expect(role?.getAttribute('title')).toBe(role?.textContent);
    expect(role?.textContent).toContain('Performance-/маркетологія');
  });
});
