import { cleanup, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { CandidateCardHeader } from '@/components/candidates/candidate-card-header';
import { CandidateCardInfo } from '@/components/candidates/candidate-card-info';
import { CandidateCardProfile } from '@/components/candidates/candidate-card-profile';
import {
  candidateCardSchema,
  type CandidateCard,
} from '@/lib/schemas/candidate-card';
import messages from '../../../../messages/uk.json' with { type: 'json' };

const copy = messages.candidates;
const ID = '00000000-0000-4000-8000-000000000001';
const APPLICATION = '00000000-0000-4000-8000-000000000002';
const VACANCY = '00000000-0000-4000-8000-000000000003';
const MAX_MINOR = '9999999999999999999';

function build(overrides: Record<string, unknown> = {}): CandidateCard {
  return candidateCardSchema.parse({
    id: ID,
    publicNo: '7',
    version: 1,
    photoFileId: null,
    canEdit: false,
    fullName: 'Ігор Бондаренко',
    currentTitle: 'Медіабаєр',
    currentCompany: 'Тестова компанія',
    location: 'Київ',
    linkedinUrl: 'https://www.linkedin.com/in/ihor-bondarenko',
    portfolioUrls: ['https://example.com/portfolio'],
    tags: ['Перший', 'Другий', 'Третій', 'Четвертий', 'Пʼятий'],
    sourceChannel: 'REFERRAL',
    expectedSalary: { amountMinor: '250000', currency: 'UAH' },
    owner: { id: ID, fullName: 'Тестовий відповідальний', isActive: true },
    lastActivityAt: '2026-12-06T09:00:00.000Z',
    contacts: {
      email: 'ihor@example.com',
      phone: '+380 50 123 45 67',
      telegram: '@ihor_demo',
    },
    status: 'ACTIVE',
    formerEmployee: true,
    canDelete: false,
    canTransfer: false,
    canSetFormerEmployee: false,
    canClearFormerEmployee: false,
    canMerge: false,
    verticalId: '00000000-0000-4000-8000-000000000002',
    canAddToVacancy: false,
    canSubmitToPosition: false,
    applications: [
      {
        id: APPLICATION,
        stage: 'PROBATION',
        reachedStage: 'PROBATION',
        version: 1,
        canReject: false,
        canWithdraw: false,
        canReactivate: false,
        canManageInterview: false,
        subState: null,
        meetLinkStored: false,
        onBehalf: false,
        actions: [],
        stageEnteredAt: '2026-11-01T09:00:00.000Z',
        closedAt: null,
        vacancy: { id: VACANCY, number: 'V-0001', title: 'Тестова вакансія' },
        owner: { id: ID, fullName: 'Тестовий відповідальний', isActive: true },
        probation: { day: 35, length: 90, daysLeft: 55, phase: 'RUNNING' },
      },
    ],
    ...overrides,
  });
}

function omit(card: CandidateCard, ...keys: (keyof CandidateCard)[]) {
  const copyOfCard: Partial<CandidateCard> = { ...card };
  for (const key of keys) delete copyOfCard[key];
  return candidateCardSchema.parse(copyOfCard);
}

function tree(children: ReactNode) {
  return createElement(NextIntlClientProvider, {
    locale: 'uk',
    timeZone: 'Europe/Kyiv',
    messages: { candidates: copy },
    children,
  });
}

function all(card: CandidateCard) {
  return createElement(
    'div',
    null,
    createElement(CandidateCardHeader, { card }),
    createElement(CandidateCardInfo, { card }),
    createElement(CandidateCardProfile, { card }),
  );
}

function mount(card: CandidateCard) {
  return render(tree(all(card)));
}

afterEach(cleanup);

describe('candidate card header [CAND-04-2]', () => {
  it('renders initials, wrapping name, role, supplied marks and a named LinkedIn action', () => {
    const { container } = render(
      tree(createElement(CandidateCardHeader, { card: build() })),
    );
    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading.textContent).toBe('Ігор Бондаренко');
    expect(heading.className).toContain('[overflow-wrap:anywhere]');
    expect(screen.getByText('Медіабаєр · Тестова компанія')).toBeTruthy();
    const avatar = container.querySelector('[data-slot="avatar"]');
    expect(avatar?.textContent).toBe('ІБ');
    expect(avatar?.getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByText(copy.card.status.active)).toBeTruthy();
    expect(screen.getByText(copy.card.formerEmployee)).toBeTruthy();
    const link = screen.getByRole('link', { name: copy.card.linkedin });
    expect(link.getAttribute('href')).toBe(
      'https://www.linkedin.com/in/ihor-bondarenko',
    );
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(container.querySelectorAll('a')).toHaveLength(1);
    expect(container.querySelector('img')).toBeNull();
  });

  it('renders the pool mark only for an explicit POOL status', () => {
    const { rerender, container } = render(
      tree(
        createElement(CandidateCardHeader, {
          card: build({ status: 'POOL', formerEmployee: undefined }),
        }),
      ),
    );
    expect(screen.getByText(copy.card.status.pool)).toBeTruthy();
    expect(container.textContent).not.toContain(copy.card.formerEmployee);
    rerender(
      tree(
        createElement(CandidateCardHeader, {
          card: omit(build(), 'status', 'formerEmployee'),
        }),
      ),
    );
    expect(container.textContent).not.toContain(copy.card.status.pool);
    expect(container.textContent).not.toContain(copy.card.status.active);
    expect(container.textContent).not.toContain(copy.card.formerEmployee);
  });

  it('does not render a former-employee mark for an explicit false', () => {
    const { container } = render(
      tree(
        createElement(CandidateCardHeader, {
          card: build({ formerEmployee: false }),
        }),
      ),
    );
    expect(container.textContent).not.toContain(copy.card.formerEmployee);
  });

  it.each([
    'javascript:alert(1)',
    'data:text/html,x',
    'https://user:pass@example.com/in/x',
    'https://example.com/in/\u0007x',
    'https://example.com/%0d%0a',
    'not a url',
    '',
  ])('renders no LinkedIn link for %j', (linkedinUrl) => {
    const { container } = render(
      tree(
        createElement(CandidateCardHeader, {
          card: build({ linkedinUrl }),
        }),
      ),
    );
    expect(container.querySelector('a')).toBeNull();
  });

  it('keeps role text for a single-sided title or company and none when both are missing', () => {
    const { rerender, container } = render(
      tree(
        createElement(CandidateCardHeader, {
          card: build({ currentCompany: null }),
        }),
      ),
    );
    expect(screen.getByText('Медіабаєр')).toBeTruthy();
    rerender(
      tree(
        createElement(CandidateCardHeader, {
          card: build({ currentTitle: null, currentCompany: null }),
        }),
      ),
    );
    expect(container.querySelector('p')).toBeNull();
  });
});

describe('candidate card info strip [CAND-04-2, D139]', () => {
  it('renders the selected vacancy, source, owner, salary and compact tags', () => {
    const { container } = render(
      tree(createElement(CandidateCardInfo, { card: build() })),
    );
    const terms = [...container.querySelectorAll('dt')].map(
      (node) => node.textContent,
    );
    expect(terms).toEqual([
      copy.card.vacancy,
      copy.card.source,
      copy.card.owner,
      copy.card.salary,
      copy.card.tags,
    ]);
    expect(screen.getByText('V-0001 · Тестова вакансія')).toBeTruthy();
    expect(screen.getByText(copy.sources.REFERRAL)).toBeTruthy();
    expect(screen.getByText('Тестовий відповідальний')).toBeTruthy();
    expect(screen.getByText('+2')).toBeTruthy();
    expect(container.querySelectorAll('li')).toHaveLength(4);
  });

  it('keeps a 19-digit salary exact', () => {
    const { container } = render(
      tree(
        createElement(CandidateCardInfo, {
          card: build({
            expectedSalary: { amountMinor: MAX_MINOR, currency: 'UAH' },
          }),
        }),
      ),
    );
    const digits = container.textContent?.replace(/\s/g, '') ?? '';
    expect(digits).toContain('99999999999999999,99');
  });

  it('shows the inactive owner marker only for an inactive owner', () => {
    const inactive = build({
      owner: { id: ID, fullName: 'Колишній власник', isActive: false },
    });
    const { container, rerender } = render(
      tree(createElement(CandidateCardInfo, { card: inactive })),
    );
    expect(container.textContent).toContain(
      `Колишній власник ${copy.list.inactive}`,
    );
    rerender(tree(createElement(CandidateCardInfo, { card: build() })));
    expect(container.textContent).not.toContain(copy.list.inactive);
  });

  it('labels missing salary, source and tags without inventing values', () => {
    const { container } = render(
      tree(
        createElement(CandidateCardInfo, {
          card: build({ expectedSalary: null, sourceChannel: null, tags: [] }),
        }),
      ),
    );
    expect(screen.getByText(copy.card.emptyValue)).toBeTruthy();
    expect(screen.getByText(copy.list.noSource)).toBeTruthy();
    expect(screen.getByText(copy.list.noTags)).toBeTruthy();
    expect(container.querySelector('ul')).toBeNull();
  });

  it('shows the pool state only for an explicit POOL and the neutral text otherwise', () => {
    const { rerender } = render(
      tree(
        createElement(CandidateCardInfo, {
          card: build({ applications: [], status: 'POOL' }),
        }),
      ),
    );
    expect(screen.getByText(copy.card.pool.empty)).toBeTruthy();
    rerender(
      tree(
        createElement(CandidateCardInfo, {
          card: omit(build({ applications: [] }), 'status'),
        }),
      ),
    );
    expect(screen.queryByText(copy.card.pool.empty)).toBeNull();
    expect(screen.getByText(copy.card.noApplications)).toBeTruthy();
  });

  it('falls back to the first visible application when the selection is unknown', () => {
    const second = {
      id: '00000000-0000-4000-8000-000000000009',
      stage: 'TL_INTERVIEW',
      reachedStage: 'TL_INTERVIEW',
      version: 1,
      canReject: false,
      canWithdraw: false,
      canReactivate: false,
      canManageInterview: false,
      subState: null,
      meetLinkStored: false,
      onBehalf: false,
      actions: [],
      stageEnteredAt: '2026-11-02T09:00:00.000Z',
      closedAt: null,
      vacancy: { id: VACANCY, number: 'V-0002', title: 'Друга вакансія' },
      owner: { id: ID, fullName: 'Тестовий відповідальний', isActive: true },
    };
    const card = build({
      applications: [...build().applications, second],
    });
    const { rerender } = render(
      tree(
        createElement(CandidateCardInfo, {
          card,
          selectedApplicationId: second.id,
        }),
      ),
    );
    expect(screen.getByText('V-0002 · Друга вакансія')).toBeTruthy();
    rerender(
      tree(
        createElement(CandidateCardInfo, {
          card,
          selectedApplicationId: '00000000-0000-4000-8000-0000000000ff',
        }),
      ),
    );
    expect(screen.getByText('V-0001 · Тестова вакансія')).toBeTruthy();
    expect(screen.queryByText('V-0002 · Друга вакансія')).toBeNull();
  });
});

describe('candidate card profile [CAND-04-2, D139]', () => {
  it('renders every allowed tag, supplied fields, contacts and portfolio', () => {
    const { container } = render(
      tree(createElement(CandidateCardProfile, { card: build() })),
    );
    const section = screen
      .getByRole('heading', { name: copy.card.tags })
      .closest('section');
    if (!section) throw new Error('tags section missing');
    const tagSection = within(section);
    expect(tagSection.getAllByRole('listitem')).toHaveLength(5);
    expect(screen.getByText('Київ')).toBeTruthy();
    expect(screen.getByText('Медіабаєр')).toBeTruthy();
    const hrefs = [...container.querySelectorAll('a')].map((node) =>
      node.getAttribute('href'),
    );
    expect(hrefs).toEqual([
      'mailto:ihor%40example.com',
      'tel:+380501234567',
      'https://t.me/ihor_demo',
      'https://example.com/portfolio',
    ]);
  });

  it('omits the whole contacts section when contacts are not supplied', () => {
    const { container } = render(
      tree(
        createElement(CandidateCardProfile, {
          card: omit(build(), 'contacts'),
        }),
      ),
    );
    expect(screen.queryByText(copy.card.contacts)).toBeNull();
    expect(screen.queryByText(copy.history.fields.email)).toBeNull();
    expect(screen.queryByText(copy.history.fields.phone)).toBeNull();
    expect(screen.queryByText(copy.history.fields.telegram)).toBeNull();
    expect(container.innerHTML).not.toContain('ihor@example.com');
    expect(container.innerHTML).not.toContain('mailto:');
    expect(container.innerHTML).not.toContain('tel:');
  });

  it('labels supplied-but-null contacts and omits the portfolio section when empty', () => {
    render(
      tree(
        createElement(CandidateCardProfile, {
          card: build({
            contacts: { email: null, phone: null, telegram: null },
            portfolioUrls: [],
            location: null,
          }),
        }),
      ),
    );
    expect(screen.getAllByText(copy.card.emptyValue)).toHaveLength(4);
    expect(screen.queryByText(copy.card.portfolio)).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('shows the no-tags label when the candidate has no tags', () => {
    render(
      tree(createElement(CandidateCardProfile, { card: build({ tags: [] }) })),
    );
    expect(screen.getByText(copy.list.noTags)).toBeTruthy();
  });

  it('renders unsafe contact and portfolio values as plain text, never as links', () => {
    const { container } = render(
      tree(
        createElement(CandidateCardProfile, {
          card: build({
            contacts: {
              email: 'a@b.c?cc=evil@example.com',
              phone: 'tel:+1;ext=1',
              telegram: 'https://evil.example/x',
            },
            portfolioUrls: [
              'javascript:alert(1)',
              'https://user:pass@example.com/',
              'https://example.com/\u0000x',
            ],
          }),
        }),
      ),
    );
    expect(container.querySelector('a')).toBeNull();
    expect(screen.getByText('javascript:alert(1)')).toBeTruthy();
    expect(screen.getByText('https://evil.example/x')).toBeTruthy();
  });

  it('keeps long unbroken values wrappable', () => {
    const long = `https://example.com/${'a'.repeat(300)}`;
    const { container } = render(
      tree(
        createElement(CandidateCardProfile, {
          card: build({ portfolioUrls: [long] }),
        }),
      ),
    );
    const link = screen.getByRole('link', { name: long });
    expect(link.className).toContain('[overflow-wrap:anywhere]');
    expect(link.className).toContain('max-w-full');
    expect(container.querySelector('li')?.className).toContain('min-w-0');
  });
});

describe('candidate card field withdrawal and read-only surface [CAND-04-2]', () => {
  it('drops every field and mark that a later DTO no longer carries', () => {
    const { container, rerender } = mount(build());
    expect(container.textContent).toContain('ihor@example.com');
    expect(container.textContent).toContain(copy.card.status.active);
    expect(container.textContent).toContain(copy.card.formerEmployee);
    expect(screen.getByRole('link', { name: copy.card.linkedin })).toBeTruthy();

    rerender(
      tree(
        all(
          build({
            contacts: undefined,
            status: undefined,
            formerEmployee: undefined,
            linkedinUrl: null,
            portfolioUrls: [],
            expectedSalary: null,
            location: null,
            tags: [],
          }),
        ),
      ),
    );
    expect(container.textContent).not.toContain('ihor@example.com');
    expect(container.textContent).not.toContain('+380');
    expect(container.textContent).not.toContain('@ihor_demo');
    expect(container.textContent).not.toContain(copy.card.status.active);
    expect(container.textContent).not.toContain(copy.card.formerEmployee);
    expect(container.textContent).not.toContain(copy.card.contacts);
    expect(container.textContent).not.toContain(copy.card.portfolio);
    expect(container.textContent).not.toContain('Київ');
    expect(container.textContent).not.toContain('250');
    expect(container.querySelector('a')).toBeNull();
  });

  it('renders no action, tab, form or presence controls', () => {
    const { container } = mount(build());
    expect(
      container.querySelector(
        'button, input, select, textarea, [role="button"], [role="tab"], [role="tablist"], [contenteditable], form',
      ),
    ).toBeNull();
    expect(container.querySelector('[data-slot="presence"], img')).toBeNull();
    for (const anchor of container.querySelectorAll('a')) {
      expect(anchor.getAttribute('href')).toMatch(/^(https:\/\/|mailto:|tel:)/);
    }
  });
});
