import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, type ComponentProps } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { candidateFilterLayout } from '@/components/candidates/candidate-filter-fields';
import { CandidatesFilters } from '@/components/candidates/candidates-filters';
import {
  APPLICATION_STAGES,
  CANDIDATE_SOURCE_CHANNELS,
} from '@/lib/candidate-options';
import { CANDIDATE_SEARCH_MAX } from '@/lib/candidate-search';
import type { CandidateFilterOptions } from '@/lib/schemas/candidate';
import messages from '../../../messages/uk.json' with { type: 'json' };

type Props = ComponentProps<typeof CandidatesFilters>;
const copy = messages.candidates.list;
const VACANCY = '00000000-0000-4000-8000-000000000001';
const OWNER = '00000000-0000-4000-8000-000000000002';
const VERTICAL = '00000000-0000-4000-8000-000000000003';
const MISSING = '00000000-0000-4000-8000-000000000004';
const options: CandidateFilterOptions = {
  vacancies: [{ id: VACANCY, number: 'V-0001', title: 'Тестова вакансія' }],
  owners: [
    { id: OWNER, fullName: 'Тестовий відповідальний', isActive: true },
    { id: MISSING, fullName: 'Неактивний відповідальний', isActive: false },
  ],
  verticals: [
    { id: VERTICAL, name: 'Тестова вертикаль' },
    { id: MISSING, name: 'Інша вертикаль' },
  ],
};

beforeAll(async () => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  await import('@/components/ui/select-content');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function tree(patch: Partial<Props> = {}) {
  const supplied = 'options' in patch ? patch.options : options;
  return createElement(NextIntlClientProvider, {
    locale: 'uk',
    timeZone: 'Europe/Kyiv',
    messages: { common: messages.common, candidates: messages.candidates },
    children: createElement(CandidatesFilters, {
      filters: {},
      options,
      layout: supplied
        ? candidateFilterLayout(supplied)
        : { owner: false, vertical: false },
      canFilterPool: true,
      canSearchContacts: true,
      searchText: '',
      searchKind: 'NONE',
      onSearchText: vi.fn(),
      onChange: vi.fn(),
      onApply: vi.fn(),
      reset: createElement('button', { type: 'button' }, 'Скинути'),
      ...patch,
    }),
  });
}

async function open(label: string) {
  await userEvent.click(screen.getByRole('combobox', { name: label }));
  await screen.findByRole('listbox');
}

async function choose(label: string, option: string) {
  await open(label);
  await userEvent.click(screen.getByRole('option', { name: option }));
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
}

describe('CandidatesFilters scoped rendering [CAND-04, VIS-01/02, D143]', () => {
  it('renders named Ukrainian controls and the supplied reset slot', () => {
    render(tree());
    expect(
      screen.getByRole('region', { name: copy.filtersLabel }),
    ).toBeTruthy();
    expect(
      screen.getByRole('searchbox', { name: copy.searchLabel }),
    ).toBeTruthy();
    expect(screen.getAllByRole('combobox')).toHaveLength(5);
    expect(
      screen.getByRole('checkbox', { name: copy.filterPool }),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Скинути' })).toBeTruthy();
    const input = screen.getByRole('searchbox');
    expect(input.getAttribute('autocomplete')).toBe('off');
    expect(input.getAttribute('maxlength')).toBe(String(CANDIDATE_SEARCH_MAX));
    expect(input.getAttribute('list')).toBeNull();
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('offers only supplied vacancy, owner and vertical options', async () => {
    render(tree());
    for (const [label, expected] of [
      [copy.filterVacancy, [copy.all, 'V-0001 · Тестова вакансія']],
      [
        copy.filterOwner,
        [
          copy.all,
          'Тестовий відповідальний',
          `Неактивний відповідальний ${copy.inactive}`,
        ],
      ],
      [copy.filterVertical, [copy.all, 'Тестова вертикаль', 'Інша вертикаль']],
    ] satisfies [string, string[]][]) {
      await open(label);
      expect(
        screen.getAllByRole('option').map((item) => item.textContent),
      ).toEqual(expected);
      await userEvent.keyboard('{Escape}');
    }
  });

  it.each([false, true])(
    'hides pool for a partial reader, contact access %s',
    (canSearchContacts) => {
      render(
        tree({
          canFilterPool: false,
          canSearchContacts,
          filters: { poolOnly: true },
        }),
      );
      expect(screen.queryByRole('checkbox')).toBeNull();
      expect(screen.queryByText(copy.filterPool)).toBeNull();
    },
  );

  it('has no denied options and hides unnecessary owner and vertical controls', async () => {
    render(
      tree({
        options: { vacancies: [], owners: [], verticals: [] },
        canFilterPool: false,
      }),
    );
    expect(
      screen.queryByRole('combobox', { name: copy.filterOwner }),
    ).toBeNull();
    expect(
      screen.queryByRole('combobox', { name: copy.filterVertical }),
    ).toBeNull();
    await open(copy.filterVacancy);
    expect(
      screen.getAllByRole('option').map((item) => item.textContent),
    ).toEqual([copy.all]);
  });

  it('hides single scoped owner and vertical choices when no filter is active', () => {
    render(
      tree({
        options: {
          ...options,
          owners: options.owners.slice(0, 1),
          verticals: options.verticals.slice(0, 1),
        },
      }),
    );
    expect(
      screen.queryByRole('combobox', { name: copy.filterOwner }),
    ).toBeNull();
    expect(
      screen.queryByRole('combobox', { name: copy.filterVertical }),
    ).toBeNull();
  });

  it.each([undefined, { vacancies: [], owners: [], verticals: [] }])(
    'labels missing active IDs without revealing raw values or changing filters (%s)',
    (currentOptions) => {
      const onChange = vi.fn();
      render(
        tree({
          options: currentOptions,
          filters: {
            vacancyId: MISSING,
            ownerId: MISSING,
            verticalId: MISSING,
          },
          onChange,
        }),
      );
      for (const name of [
        copy.filterVacancy,
        copy.filterOwner,
        copy.filterVertical,
      ]) {
        expect(screen.getByRole('combobox', { name }).textContent).toBe(
          copy.unknownOption,
        );
      }
      expect(document.body.textContent).not.toContain(MISSING);
      expect(onChange).not.toHaveBeenCalled();
    },
  );

  it('drops old labels immediately when its scoped options are withdrawn', () => {
    const filters = {
      vacancyId: VACANCY,
      ownerId: OWNER,
      verticalId: VERTICAL,
    };
    const view = render(tree({ filters }));
    expect(
      screen.getByRole('combobox', { name: copy.filterOwner }).textContent,
    ).toBe('Тестовий відповідальний');
    view.rerender(tree({ filters, options: undefined, canFilterPool: false }));
    expect(document.body.textContent).not.toContain('Тестовий відповідальний');
    expect(document.body.textContent).not.toContain('Тестова вакансія');
    expect(document.body.textContent).not.toContain('Тестова вертикаль');
    expect(
      screen.getByRole('combobox', { name: copy.filterOwner }).textContent,
    ).toBe(copy.unknownOption);
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('uses shared stage and source choices with Ukrainian labels', async () => {
    render(tree());
    await open(copy.filterStage);
    expect(
      screen.getAllByRole('option').map((item) => item.textContent),
    ).toEqual([
      copy.all,
      ...APPLICATION_STAGES.map((stage) => messages.candidates.stages[stage]),
    ]);
    await userEvent.keyboard('{Escape}');
    await open(copy.filterSource);
    expect(
      screen.getAllByRole('option').map((item) => item.textContent),
    ).toEqual([
      copy.all,
      ...CANDIDATE_SOURCE_CHANNELS.map(
        (source) => messages.candidates.sources[source],
      ),
    ]);
  });

  it('adapts the placeholder and hint to contact access, then shows short-input feedback', () => {
    const view = render(tree({ canSearchContacts: false }));
    const input = screen.getByRole('searchbox');
    expect(input.getAttribute('placeholder')).toBe(copy.searchPlaceholderName);
    expect(
      document.getElementById(input.getAttribute('aria-describedby') ?? '')
        ?.textContent,
    ).toBe('Щонайменше 3 символи');
    view.rerender(tree({ searchKind: 'TOO_SHORT', searchText: 'Те' }));
    const hint = document.getElementById(
      input.getAttribute('aria-describedby') ?? '',
    );
    expect(hint?.textContent).toBe(
      'Введіть щонайменше 3 символи, для телефону — 5 цифр.',
    );
    expect(hint?.querySelector('.sr-only')).toBeNull();
    expect(hint?.classList.contains('min-h-5')).toBe(true);
  });

  it('only calls parent callbacks on text, choices, clearing and pool changes', async () => {
    const push = vi.spyOn(window.history, 'pushState');
    const replace = vi.spyOn(window.history, 'replaceState');
    const storageGet = vi.spyOn(Storage.prototype, 'getItem');
    const storageSet = vi.spyOn(Storage.prototype, 'setItem');
    const storageRemove = vi.spyOn(Storage.prototype, 'removeItem');
    const onSearchText = vi.fn();
    const onChange = vi.fn();
    const href = window.location.href;
    const view = render(tree({ onSearchText, onChange }));
    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'synthetic@example.test' },
    });
    expect(onSearchText).toHaveBeenLastCalledWith('synthetic@example.test');
    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'Тест' },
    });
    expect(onSearchText).toHaveBeenLastCalledWith('Тест');
    await choose(copy.filterStage, messages.candidates.stages.OFFER);
    expect(onChange).toHaveBeenLastCalledWith({ stage: 'OFFER' });
    await choose(copy.filterSource, messages.candidates.sources.LINKEDIN);
    expect(onChange).toHaveBeenLastCalledWith({ source: 'LINKEDIN' });
    await choose(copy.filterVacancy, 'V-0001 · Тестова вакансія');
    expect(onChange).toHaveBeenLastCalledWith({ vacancyId: VACANCY });
    await choose(copy.filterOwner, 'Тестовий відповідальний');
    expect(onChange).toHaveBeenLastCalledWith({ ownerId: OWNER });
    await choose(copy.filterVertical, 'Тестова вертикаль');
    expect(onChange).toHaveBeenLastCalledWith({ verticalId: VERTICAL });
    await userEvent.click(screen.getByRole('checkbox'));
    expect(onChange).toHaveBeenLastCalledWith({ poolOnly: true });
    const filters = {
      stage: 'OFFER',
      source: 'LINKEDIN',
      vacancyId: VACANCY,
      ownerId: OWNER,
      verticalId: VERTICAL,
      poolOnly: true,
    } satisfies Props['filters'];
    view.rerender(
      tree({ filters, searchText: 'Тест', onSearchText, onChange }),
    );
    for (const [label, key] of [
      [copy.filterStage, 'stage'],
      [copy.filterSource, 'source'],
      [copy.filterVacancy, 'vacancyId'],
      [copy.filterOwner, 'ownerId'],
      [copy.filterVertical, 'verticalId'],
    ] satisfies [string, keyof Props['filters']][]) {
      await choose(label, copy.all);
      expect(onChange).toHaveBeenLastCalledWith({ [key]: undefined });
    }
    await userEvent.click(screen.getByRole('checkbox'));
    expect(onChange).toHaveBeenLastCalledWith({ poolOnly: undefined });
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } });
    expect(onSearchText).toHaveBeenLastCalledWith('');
    expect(onChange).toHaveBeenCalledTimes(12);
    expect(window.location.href).toBe(href);
    for (const spy of [push, replace, storageGet, storageSet, storageRemove])
      expect(spy).not.toHaveBeenCalled();
  });
});

describe('CandidatesFilters toolbar and phone sheet [C1-R2-F]', () => {
  it('lays the search, the filters and the reset out as one wrapping toolbar row with a reserved reset slot', () => {
    render(tree());
    const bar = screen.getByRole('region', { name: copy.filtersLabel });
    const row = bar.firstElementChild;
    expect(row?.classList.contains('flex')).toBe(true);
    expect(row?.classList.contains('flex-wrap')).toBe(true);
    const reset = screen.getByRole('button', { name: 'Скинути' });
    expect(row?.contains(reset)).toBe(true);
    expect(reset.parentElement?.classList.contains('md:w-34')).toBe(true);
    expect(reset.parentElement?.classList.contains('md:shrink-0')).toBe(true);
    expect(
      bar.lastElementChild?.contains(
        document.getElementById('candidates-search-hint'),
      ),
    ).toBe(true);
    expect(bar.lastElementChild?.contains(reset)).toBe(false);
    expect(
      row?.contains(screen.getByRole('checkbox', { name: copy.filterPool })),
    ).toBe(true);
    const wrapper = screen
      .getByRole('combobox', { name: copy.filterStage })
      .closest('div.hidden');
    expect(wrapper?.classList.contains('md:contents')).toBe(true);
  });

  it.each([
    [{}, copy.filtersButton],
    [{ stage: 'OFFER' as const }, 'Фільтри (1)'],
    [
      {
        stage: 'OFFER' as const,
        source: 'LINKEDIN' as const,
        poolOnly: true as const,
      },
      'Фільтри (3)',
    ],
  ])(
    'names the phone filter button with the applied count for %j',
    (filters, name) => {
      render(tree({ filters }));
      const button = screen.getByRole('button', { name });
      expect(button.classList.contains('md:hidden')).toBe(true);
      expect(button.getAttribute('aria-haspopup')).toBe('dialog');
    },
  );

  it('opens a sheet with the same controls and applies the whole draft', async () => {
    const onApply = vi.fn();
    const onChange = vi.fn();
    render(tree({ onApply, onChange, filters: { stage: 'OFFER' } }));
    await userEvent.click(screen.getByRole('button', { name: 'Фільтри (1)' }));
    const dialog = await screen.findByRole('dialog', {
      name: copy.filtersSheet.title,
    });
    expect(
      within(dialog)
        .getAllByRole('combobox')
        .map((box) => box.id),
    ).toEqual([
      'candidates-sheet-stage',
      'candidates-sheet-vacancy',
      'candidates-sheet-owner',
      'candidates-sheet-vertical',
      'candidates-sheet-source',
    ]);
    expect(
      within(dialog).getByRole('combobox', { name: copy.filterStage })
        .textContent,
    ).toContain(messages.candidates.stages.OFFER);
    await userEvent.click(
      within(dialog).getByRole('checkbox', { name: copy.filterPool }),
    );
    await userEvent.click(
      within(dialog).getByRole('combobox', { name: copy.filterSource }),
    );
    await userEvent.click(
      await screen.findByRole('option', {
        name: messages.candidates.sources.LINKEDIN,
      }),
    );
    expect(onApply).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.click(
      within(dialog).getByRole('button', { name: copy.filtersSheet.apply }),
    );
    expect(onApply).toHaveBeenCalledWith({
      stage: 'OFFER',
      source: 'LINKEDIN',
      poolOnly: true,
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('clears the draft with reset and closes without applying on dismiss', async () => {
    const onApply = vi.fn();
    render(tree({ onApply, filters: { stage: 'OFFER' } }));
    await userEvent.click(screen.getByRole('button', { name: 'Фільтри (1)' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(
      within(dialog).getByRole('button', { name: copy.filtersSheet.reset }),
    );
    await userEvent.click(
      within(dialog).getByRole('button', { name: copy.filtersSheet.apply }),
    );
    expect(onApply).toHaveBeenLastCalledWith({});
    await userEvent.click(screen.getByRole('button', { name: 'Фільтри (1)' }));
    await screen.findByRole('dialog');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(
      document.activeElement ===
        screen.getByRole('button', { name: 'Фільтри (1)' }),
    ).toBe(true);
  });

  it('shows the too-long and ready hints in the reserved line', () => {
    const view = render(tree({ searchKind: 'TOO_LONG' }));
    const hint = document.getElementById('candidates-search-hint');
    expect(hint?.textContent).toContain('не більше 100 символів');
    view.rerender(tree({ searchKind: 'READY' }));
    expect(
      document
        .getElementById('candidates-search-hint')
        ?.querySelector('.sr-only'),
    ).not.toBeNull();
  });
});
