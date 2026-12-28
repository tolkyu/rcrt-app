import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ApplicationChips,
  CandidateIdentity,
  CandidateMeta,
  OwnerName,
  SourceName,
  TagList,
} from '@/components/candidates/candidate-cells';
import { CandidatesTableHead } from '@/components/candidates/candidates-table-head';
import { StageChip } from '@/components/ui/stage-chip';
import {
  APPLICATION_STAGES,
  CANDIDATE_SOURCE_CHANNELS,
} from '@/lib/candidate-options';
import {
  candidateListItemSchema,
  type CandidateListItem,
} from '@/lib/schemas/candidate';
import messages from '../../../messages/uk.json' with { type: 'json' };

const copy = messages.candidates;
const ID = '00000000-0000-4000-8000-000000000001';
const APPLICATION = '00000000-0000-4000-8000-000000000002';
const VACANCY = '00000000-0000-4000-8000-000000000003';
const item = candidateListItemSchema.parse({
  id: ID,
  publicNo: '1',
  fullName: 'Тестова Кандидатка',
  currentTitle: 'Тестова роль',
  currentCompany: 'Тестова компанія',
  owner: { id: ID, fullName: 'Тестовий відповідальний', isActive: true },
  sourceChannel: 'REFERRAL',
  tags: ['Перший', 'Другий', 'Третій', 'Четвертий', 'Пʼятий'],
  applications: [
    {
      id: APPLICATION,
      stage: 'PROBATION',
      vacancy: { id: VACANCY, number: 'V-0001', title: 'Тестова вакансія' },
    },
  ],
  lastActivityAt: '2026-12-06T09:00:00.000Z',
});

afterEach(cleanup);

function tree(children: ReactNode) {
  return createElement(NextIntlClientProvider, {
    locale: 'uk',
    timeZone: 'Europe/Kyiv',
    messages: {
      candidates: copy,
      applications: { probation: messages.applications.probation },
    },
    children,
  });
}

function mount(children: ReactNode) {
  return render(tree(children));
}

function cells(value: CandidateListItem) {
  return createElement(
    'div',
    null,
    createElement(CandidateIdentity, { item: value }),
    createElement(ApplicationChips, { item: value }),
    createElement(OwnerName, { owner: value.owner }),
    createElement(SourceName, { item: value }),
    createElement(TagList, { tags: value.tags, max: 3 }),
  );
}

describe('candidate display cells [CAND-04, VIS-01/02]', () => {
  it('renders supplied identity and initials without contact, photo, links or selection controls', () => {
    const { container } = mount(cells(item));
    expect(screen.getByText(item.fullName)).toBeTruthy();
    expect(screen.getByText('Тестова роль · Тестова компанія')).toBeTruthy();
    const avatar = container.querySelector('[data-slot="avatar"]');
    expect(avatar?.textContent).toBe('ТК');
    expect(avatar?.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelector('a, button, input, img')).toBeNull();
    expect(container.textContent).not.toContain(copy.list.badge.pool);
  });

  it('keeps the pool badge out of the identity so a long name never changes the row height', () => {
    const { container } = mount(
      createElement(CandidateIdentity, { item: { ...item, status: 'POOL' } }),
    );
    expect(container.textContent).not.toContain(copy.list.badge.pool);
  });

  it('shows the pool badge above the chips of a pooled candidate that still has an application', () => {
    mount(
      createElement(ApplicationChips, { item: { ...item, status: 'POOL' } }),
    );
    expect(screen.getByText(copy.list.badge.pool)).toBeTruthy();
    expect(
      screen.getByText(copy.stages[item.applications[0]!.stage]),
    ).toBeTruthy();
  });

  it('says in words that no candidature is available instead of a lone dash, unless the candidate is pooled', () => {
    const empty = { ...item, status: 'ACTIVE' as const, applications: [] };
    const { container } = mount(
      createElement(ApplicationChips, { item: empty, cards: true }),
    );
    expect(container.textContent).toBe(copy.list.noApplications);
    expect(container.textContent).not.toContain('—');
    cleanup();
    mount(
      createElement(ApplicationChips, {
        item: { ...empty, status: 'POOL' },
        cards: true,
      }),
    );
    expect(screen.getByText(copy.list.badge.pool)).toBeTruthy();
    expect(screen.queryByText(copy.list.noApplications)).toBeNull();
  });

  it.each([
    { status: 'POOL', expected: true },
    { status: 'ACTIVE', expected: false },
    { status: undefined, expected: false },
  ] satisfies { status: CandidateListItem['status']; expected: boolean }[])(
    'renders pool only for explicitly supplied status $status',
    ({ status, expected }) => {
      mount(
        createElement(ApplicationChips, {
          item: { ...item, status, applications: [] },
        }),
      );
      expect(Boolean(screen.queryByText(copy.list.badge.pool))).toBe(expected);
    },
  );

  it.each([
    { currentTitle: 'Лише роль', currentCompany: null, expected: 'Лише роль' },
    {
      currentTitle: null,
      currentCompany: 'Лише компанія',
      expected: 'Лише компанія',
    },
    { currentTitle: null, currentCompany: null, expected: null },
  ])(
    'handles missing current role/company ($expected)',
    ({ expected, ...fields }) => {
      const { container } = mount(
        createElement(CandidateIdentity, { item: { ...item, ...fields } }),
      );
      expect(container.querySelector('p')?.textContent ?? null).toBe(expected);
      expect(container.textContent).not.toContain('undefined');
      expect(container.textContent).not.toContain('null');
    },
  );

  it('renders only supplied applications and does not infer probation details from stage', () => {
    const { container } = mount(createElement(ApplicationChips, { item }));
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByText(copy.stages.PROBATION)).toBeTruthy();
    expect(screen.getByText('V-0001 · Тестова вакансія')).toBeTruthy();
    expect(container.querySelector('[data-probation-phase]')).toBeNull();
    expect(container.textContent).not.toContain('дн.');
    expect(container.querySelector('a, button')).toBeNull();
  });

  it.each([
    ['RUNNING', 30, 7, 'День 30 з 37 · Залишилось 7 дн.'],
    ['LAST_DAY', 37, 0, 'День 37 з 37 · Останній день'],
    ['OVERDUE', 40, 0, 'Термін минув, чекає підтвердження'],
  ] as const)(
    'renders the %s probation progress of the supplied row',
    (phase, day, daysLeft, text) => {
      const application = item.applications[0];
      if (!application) throw new Error('Missing synthetic application');
      const { container } = mount(
        createElement(ApplicationChips, {
          item: {
            ...item,
            applications: [
              {
                ...application,
                probation: { day, length: 37, daysLeft, phase },
              },
            ],
          },
        }),
      );
      expect(screen.getByText(text)).toBeTruthy();
      expect(
        container
          .querySelector(`[data-probation-phase="${phase}"] [aria-hidden]`)
          ?.getAttribute('aria-hidden'),
      ).toBe('true');
    },
  );

  it('does not infer pool membership, hidden applications, totals or contact values from extra fields', () => {
    const extra = {
      ...item,
      applications: [],
      email: 'hidden@example.test',
      phone: '+380000000001',
      photoUrl: '/private-photo',
      applicationCount: 98,
      hiddenApplications: [{ fullName: 'Прихована кандидатура' }],
    };
    const { container } = mount(cells(extra));
    expect(screen.getByText(copy.list.noApplications)).toBeTruthy();
    expect(screen.queryByRole('list', { name: /кандидатур/i })).toBeNull();
    for (const value of [
      'hidden@example.test',
      '+380000000001',
      '/private-photo',
      '98',
      'Прихована кандидатура',
      copy.list.badge.pool,
    ]) {
      expect(container.textContent).not.toContain(value);
    }
    expect(container.querySelector('[data-slot="stage-chip"], img')).toBeNull();
  });

  it('removes retained pool, application and probation markup when props lose those scoped fields', () => {
    const application = item.applications[0];
    if (!application) throw new Error('Missing synthetic application');
    const full: CandidateListItem = {
      ...item,
      status: 'POOL',
      applications: [
        {
          ...application,
          probation: { day: 30, length: 37, daysLeft: 7, phase: 'RUNNING' },
        },
      ],
    };
    const view = mount(cells(full));
    expect(screen.getByText(copy.list.badge.pool)).toBeTruthy();
    view.rerender(tree(cells({ ...item, applications: [] })));
    expect(screen.queryByText(copy.list.badge.pool)).toBeNull();
    expect(view.container.querySelector('[data-slot="stage-chip"]')).toBeNull();
    expect(view.container.querySelector('[data-probation-phase]')).toBeNull();
  });

  it.each([true, false])(
    'marks an owner inactive only when supplied isActive is %s',
    (isActive) => {
      mount(createElement(OwnerName, { owner: { ...item.owner, isActive } }));
      expect(Boolean(screen.queryByText(copy.list.inactive))).toBe(!isActive);
    },
  );

  it.each(CANDIDATE_SOURCE_CHANNELS)(
    'uses the Ukrainian source label for %s',
    (sourceChannel) => {
      mount(createElement(SourceName, { item: { ...item, sourceChannel } }));
      expect(screen.getByText(copy.sources[sourceChannel])).toBeTruthy();
    },
  );

  it('provides accessible empty states for source, tags and applications', () => {
    mount(cells({ ...item, sourceChannel: null, tags: [], applications: [] }));
    expect(screen.getByText(copy.list.noApplications)).toBeTruthy();
    for (const label of [copy.list.noSource, copy.list.noTags]) {
      const explanation = screen.getByText(label);
      expect(explanation.classList.contains('sr-only')).toBe(true);
      expect(
        explanation.previousElementSibling?.getAttribute('aria-hidden'),
      ).toBe('true');
    }
  });

  it('shows three supplied tags and an exact remainder with accessible full text', () => {
    const { container } = mount(createElement(TagList, { tags: item.tags }));
    expect(container.querySelectorAll('[data-slot="badge"]')).toHaveLength(3);
    expect(screen.getByText('+2').getAttribute('title')).toBe(
      'Четвертий, Пʼятий',
    );
    expect(
      screen.getByText('Четвертий, Пʼятий').classList.contains('sr-only'),
    ).toBe(true);
  });

  it('lets each tag shrink on one line inside a narrow column', () => {
    const { container } = mount(createElement(TagList, { tags: item.tags }));
    expect(
      container.querySelector('ul')?.classList.contains('flex-nowrap'),
    ).toBe(true);
    for (const tag of container.querySelectorAll(
      'li:has([data-slot="badge"])',
    )) {
      expect(tag.classList.contains('min-w-0')).toBe(true);
      expect(tag.classList.contains('shrink')).toBe(true);
      const badge = tag.querySelector('[data-slot="badge"]')!;
      expect(badge.classList.contains('max-w-full')).toBe(true);
    }
  });

  it('shows one tag and an exact remainder chip with the full list for the table column', () => {
    const { container } = mount(
      createElement(TagList, { tags: item.tags, max: 1 }),
    );
    expect(container.querySelectorAll('[data-slot="badge"]')).toHaveLength(1);
    expect(screen.getByText('Перший')).toBeTruthy();
    expect(screen.getByText('+4').getAttribute('title')).toBe(
      'Другий, Третій, Четвертий, Пʼятий',
    );
    expect(
      screen
        .getByText('Другий, Третій, Четвертий, Пʼятий')
        .classList.contains('sr-only'),
    ).toBe(true);
  });

  it('merges owner, source and activity into one line with screen-reader labels', () => {
    const { container } = mount(createElement(CandidateMeta, { item }));
    expect(container.querySelectorAll('p')).toHaveLength(1);
    expect(container.textContent).toContain(
      `${copy.list.ownerLine} ${item.owner.fullName}`,
    );
    expect(container.textContent).toContain(
      `${copy.list.sourceLine} ${copy.sources.REFERRAL}`,
    );
    expect(container.textContent).toContain(
      `${copy.list.lastActivityLabel} 06.12.2026`,
    );
    expect(
      [...container.querySelectorAll('.sr-only')].map((node) =>
        node.textContent?.trim(),
      ),
    ).toEqual([
      copy.list.ownerLine,
      copy.list.sourceLine,
      copy.list.lastActivityLabel,
    ]);
    expect(container.querySelectorAll('[aria-hidden="true"]')).toHaveLength(2);
  });

  it('leaves the source out of the meta line when there is none', () => {
    const { container } = mount(
      createElement(CandidateMeta, { item: { ...item, sourceChannel: null } }),
    );
    expect(container.textContent).not.toContain(copy.list.sourceLine);
    expect(container.textContent).not.toContain(copy.list.emptyValue);
    expect(container.querySelectorAll('[aria-hidden="true"]')).toHaveLength(1);
  });

  it('cuts the vacancy line to one row and keeps the full text in the title', () => {
    const { container } = mount(createElement(ApplicationChips, { item }));
    const line = container.querySelector('[title="V-0001 · Тестова вакансія"]');
    expect(line?.classList.contains('truncate')).toBe(true);
  });

  it('escapes hostile text in identity, vacancy, owner and visible/overflow tags', () => {
    const hostile = '<img src=x onerror=alert(1)>';
    const application = item.applications[0];
    if (!application) throw new Error('Missing synthetic application');
    const { container } = mount(
      cells({
        ...item,
        fullName: hostile,
        currentTitle: hostile,
        currentCompany: hostile,
        owner: { ...item.owner, fullName: hostile },
        tags: [hostile, 'Другий', 'Третій', hostile],
        applications: [
          {
            ...application,
            vacancy: { ...application.vacancy, title: hostile },
          },
        ],
      }),
    );
    expect(container.textContent).toContain(hostile);
    expect(container.innerHTML).toContain('&lt;img');
    expect(container.querySelector('img, script, [onerror]')).toBeNull();
    expect(screen.getByText('+1').getAttribute('title')).toBe(hostile);
  });
});

describe('candidate stage and table primitives', () => {
  const stageIcons = {
    NEW: 'circle-dashed',
    IN_WORK: 'phone',
    SUBMITTED_TO_TL: 'send',
    TL_INTERVIEW: 'video',
    POLYGRAPH: 'activity',
    OFFER: 'file-signature',
    PROBATION: 'hourglass',
    PROBATION_PASSED: 'badge-check',
    REJECTED: 'circle-x',
    WITHDRAWN: 'undo-2',
    PROBATION_FAILED: 'circle-slash',
  } satisfies Record<(typeof APPLICATION_STAGES)[number], string>;

  it.each(APPLICATION_STAGES)(
    'renders visible Ukrainian text, a decorative dot and the design icon for %s',
    (stage) => {
      const { container } = mount(
        createElement(StageChip, { stage, label: copy.stages[stage] }),
      );
      const chip = container.querySelector('[data-slot="stage-chip"]');
      expect(chip?.textContent).toBe(copy.stages[stage]);
      expect(chip?.getAttribute('data-stage')).toBe(stage);
      expect(chip?.querySelectorAll('svg')).toHaveLength(1);
      expect(
        chip
          ?.querySelector(`svg.lucide-${stageIcons[stage]}`)
          ?.getAttribute('aria-hidden'),
      ).toBe('true');
      expect(chip?.querySelector('span')?.getAttribute('aria-hidden')).toBe(
        'true',
      );
    },
  );

  it('keeps the full failed-probation title for abbreviated copy', () => {
    const application = item.applications[0];
    if (!application) throw new Error('Missing synthetic application');
    mount(
      createElement(ApplicationChips, {
        item: {
          ...item,
          applications: [{ ...application, stage: 'PROBATION_FAILED' }],
        },
      }),
    );
    expect(
      screen.getByText(copy.stages.PROBATION_FAILED).getAttribute('title'),
    ).toBe(copy.stageTitles.PROBATION_FAILED);
  });

  it('renders six Ukrainian column headers with column scope', () => {
    mount(createElement('table', null, createElement(CandidatesTableHead)));
    const headers = screen.getAllByRole('columnheader');
    expect(headers.map((header) => header.textContent)).toEqual(
      Object.values(copy.list.columns),
    );
    for (const header of headers)
      expect(header.getAttribute('scope')).toBe('col');
  });
});
