import { cleanup, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { CandidateCardFrame } from '@/components/candidates/candidate-card-frame';
import { CandidateIdentity } from '@/components/candidates/candidate-cells';
import { CandidatesList } from '@/components/candidates/candidates-list';
import {
  candidateCardHref,
  candidateListHref,
} from '@/lib/candidate-card-link';
import {
  candidateListItemSchema,
  type CandidateListItem,
} from '@/lib/schemas/candidate';
import messages from '../../../messages/uk.json' with { type: 'json' };

const ID = 'ABCDEFAB-ABCD-4ABC-8ABC-ABCDEFABCDEF';
const OWNER = '00000000-0000-4000-8000-000000000002';
const VERTICAL = '00000000-0000-4000-8000-000000000003';
const item: CandidateListItem = candidateListItemSchema.parse({
  id: ID.toLowerCase(),
  publicNo: '1',
  fullName: 'Тестова Кандидатка',
  currentTitle: 'Тестова роль',
  currentCompany: 'Тестова компанія',
  owner: { id: OWNER, fullName: 'Тестовий відповідальний', isActive: true },
  sourceChannel: 'REFERRAL',
  tags: [],
  canDelete: false,
  canTransfer: false,
  canSetFormerEmployee: false,
  canClearFormerEmployee: false,
  canMerge: false,
  applications: [],
  lastActivityAt: '2026-12-06T09:00:00.000Z',
});

afterEach(cleanup);

function mount(children: ReactNode) {
  return render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages: { candidates: messages.candidates },
      children,
    }),
  );
}

describe('card entry hrefs [CAND-04-2]', () => {
  it('opens the lower-case card path and carries only the page filters', () => {
    expect(candidateCardHref(ID, {})).toBe(`/candidates/${ID.toLowerCase()}`);
    expect(
      candidateCardHref(ID, {
        stage: 'OFFER',
        verticalId: VERTICAL,
        ownerId: OWNER,
        poolOnly: true,
      }),
    ).toBe(
      `/candidates/${ID.toLowerCase()}?stage=OFFER&vertical=${VERTICAL}&owner=${OWNER}&pool=1`,
    );
  });

  it('returns to the canonical list path with the filters and without the search text, cursor or the selected application', () => {
    const params = new URLSearchParams(
      `app=${OWNER}&q=Іван&cursor=abc&source=LINKEDIN&stage=NOPE&stage=OFFER&vertical=${VERTICAL}`,
    );
    expect(candidateListHref(params)).toBe(
      `/candidates?vertical=${VERTICAL}&source=LINKEDIN`,
    );
    expect(
      candidateListHref(
        new URLSearchParams(`q=Іван&cursor=abc&app=${OWNER}&source=LINKEDIN`),
      ),
    ).toBe('/candidates?source=LINKEDIN');
    expect(candidateListHref(new URLSearchParams(`q=Іван&cursor=abc`))).toBe(
      '/candidates',
    );
  });

  it('round-trips the filters: list → card → list', () => {
    const filters = { stage: 'OFFER' as const, source: 'LINKEDIN' as const };
    const card = candidateCardHref(ID, filters);
    const search = new URL(card, 'https://example.org').searchParams;
    expect(candidateListHref(search)).toBe(
      '/candidates?stage=OFFER&source=LINKEDIN',
    );
  });
});

describe('card entry in the list [CAND-04-1, CAND-04-2, D141]', () => {
  it('makes the name the only link of the identity, with initials and no photo', () => {
    const { container } = mount(
      createElement(CandidateIdentity, {
        item,
        href: candidateCardHref(item.id, { stage: 'OFFER' }),
        chevron: true,
      }),
    );
    const link = screen.getByRole('link', { name: item.fullName });
    expect(link.getAttribute('href')).toBe(
      `/candidates/${item.id}?stage=OFFER`,
    );
    expect(container.querySelectorAll('a, button, input, img')).toHaveLength(1);
    expect(container.querySelector('[data-slot="avatar"]')?.textContent).toBe(
      'ТК',
    );
    const chevron = container.querySelector('svg.lucide-chevron-right');
    expect(chevron?.getAttribute('aria-hidden')).toBe('true');
  });

  it('keeps the identity a plain name without an href or chevron', () => {
    const { container } = mount(createElement(CandidateIdentity, { item }));
    expect(container.querySelector('a')).toBeNull();
    expect(container.querySelector('svg.lucide-chevron-right')).toBeNull();
  });

  it('renders one real link per row and per card with the list filters and no nested interactive element', () => {
    const second = { ...item, id: OWNER, fullName: 'Інша Кандидатка' };
    const { container } = mount(
      createElement(CandidatesList, {
        items: [item, second],
        filters: { stage: 'OFFER' },
      }),
    );
    const rows = within(screen.getByRole('table')).getAllByRole('row');
    expect(rows).toHaveLength(3);
    for (const [index, candidate] of [item, second].entries()) {
      const row = rows[index + 1]!;
      const link = within(row).getByRole('link', {
        name: candidate.fullName,
      });
      expect(link.getAttribute('href')).toBe(
        `/candidates/${candidate.id}?stage=OFFER`,
      );
      expect(row.querySelectorAll('a, button, input')).toHaveLength(1);
      expect(row.classList.contains('relative')).toBe(true);
    }
    const cards = container.querySelectorAll('ul[data-list-presentation] > li');
    for (const card of cards)
      expect(card.querySelectorAll('a, button, input')).toHaveLength(1);
  });
});

describe('card back link [CAND-04-2]', () => {
  it('names the way back to the list and points at the supplied canonical path', () => {
    mount(
      createElement(CandidateCardFrame, {
        href: '/candidates?stage=OFFER',
        children: createElement('p', null, 'тіло'),
      }),
    );
    const link = screen.getByRole('link', {
      name: messages.candidates.card.back,
    });
    expect(messages.candidates.card.back).toBe('Назад до кандидатів');
    expect(link.getAttribute('href')).toBe('/candidates?stage=OFFER');
    expect(screen.getByText('тіло')).toBeTruthy();
  });
});
