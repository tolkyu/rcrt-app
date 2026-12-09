import { hasNoNul } from './no-nul';
import type { VacancyListQuery } from './schemas/vacancy';
import {
  ALL_VERTICALS,
  resolveVerticalFilter,
  type VerticalOption,
} from './vertical-filter';

export const VACANCY_STATUSES = [
  'DRAFT',
  'OPEN',
  'ON_HOLD',
  'FILLED',
  'CANCELLED',
] as const;
export const VACANCY_FILTER_ORDER = [
  'OPEN',
  'DRAFT',
  'ON_HOLD',
  'FILLED',
  'CANCELLED',
] as const satisfies readonly (typeof VACANCY_STATUSES)[number][];
export const VACANCY_PRIORITIES = ['NORMAL', 'URGENT'] as const;
type UrgencyParam = 'priority' | 'urgency';
export const VACANCY_PAGE_SIZES = [25, 50, 100] as const;
export const VACANCY_SEARCH_MAX = 120;
export const VACANCY_SEARCH_MIN = 3;
export { hasNoNul };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BIGINT = '9223372036854775807';

export function isVacancyCursor(value: string): boolean {
  return (
    /^[1-9]\d{0,18}$/.test(value) &&
    (value.length < MAX_BIGINT.length || value <= MAX_BIGINT)
  );
}

type SearchSource =
  Readonly<Record<string, string | string[] | undefined>> | URLSearchParams;

function one(source: SearchSource, key: string): string | undefined {
  if (source instanceof URLSearchParams) {
    const values = source.getAll(key);
    return values.length === 1 ? values[0] : undefined;
  }
  const value = source[key];
  return typeof value === 'string' ? value : undefined;
}

export function parseVacancyPageFilters(
  source: SearchSource,
  urgencyParam: UrgencyParam = 'priority',
): VacancyListQuery {
  const q = one(source, 'q')?.trim();
  const vertical = one(source, 'vertical');
  const status = VACANCY_STATUSES.find(
    (value) => value === one(source, 'status'),
  );
  const priority = VACANCY_PRIORITIES.find(
    (value) => value === one(source, urgencyParam),
  );
  const rawCursor = one(source, 'cursor');
  const cursor =
    rawCursor && isVacancyCursor(rawCursor) ? rawCursor : undefined;
  const limit =
    VACANCY_PAGE_SIZES.find(
      (value) => String(value) === one(source, 'limit'),
    ) ?? 25;
  return {
    ...(q &&
    q.length >= VACANCY_SEARCH_MIN &&
    q.length <= VACANCY_SEARCH_MAX &&
    hasNoNul(q)
      ? { q }
      : {}),
    ...(vertical && UUID.test(vertical)
      ? { vertical: vertical.toLowerCase() }
      : {}),
    ...(status ? { status } : {}),
    ...(priority ? { priority } : {}),
    ...(cursor ? { cursor } : {}),
    ...(cursor && one(source, 'direction') === 'newer'
      ? { direction: 'newer' as const }
      : {}),
    limit,
  };
}

export function vacancyPageSearch(
  filters: VacancyListQuery,
  urgencyParam: UrgencyParam = 'priority',
): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined || (key === 'direction' && !filters.cursor))
      continue;
    if (key === 'limit' && value === 25) continue;
    params.set(key === 'priority' ? urgencyParam : key, String(value));
  }
  return params;
}

export const vacancyApiFilters = (
  filters: VacancyListQuery,
): VacancyListQuery => parseVacancyPageFilters(vacancyPageSearch(filters));

export interface VacancyPageState {
  readonly filters: VacancyListQuery;
  readonly selected?: string;
  readonly allVerticals?: true;
}

export const VACANCY_SELECTED_PARAM = 'vacancy';

const hasParam = (source: SearchSource, key: string): boolean =>
  source instanceof URLSearchParams
    ? source.has(key)
    : source[key] !== undefined;

export function parseVacancyPageState(source: SearchSource): VacancyPageState {
  const filters = parseVacancyPageFilters(source, 'urgency');
  const selected = one(source, VACANCY_SELECTED_PARAM);
  return {
    filters,
    ...(selected && UUID.test(selected)
      ? { selected: selected.toLowerCase() }
      : {}),
    ...(hasParam(source, 'vertical') && !filters.vertical
      ? { allVerticals: true as const }
      : {}),
  };
}

export const isHiddenDraftFilter = (
  { filters }: VacancyPageState,
  canAuthorDrafts: boolean,
): boolean => filters.status === 'DRAFT' && !canAuthorDrafts;

export function vacancyPageUrlSearch(state: VacancyPageState): string {
  const params = vacancyPageSearch(state.filters, 'urgency');
  if (state.allVerticals && !state.filters.vertical)
    params.set('vertical', ALL_VERTICALS);
  if (state.selected) params.set(VACANCY_SELECTED_PARAM, state.selected);
  return params.toString();
}

export type VacancyFilterPatch = Partial<
  Pick<VacancyListQuery, 'q' | 'status' | 'priority'>
> & {
  vertical?: string | undefined;
};

export function withVacancyFilters(
  state: VacancyPageState,
  patch: VacancyFilterPatch,
): VacancyPageState {
  const { q, status, priority } = { ...state.filters, ...patch };
  const vertical =
    'vertical' in patch
      ? patch.vertical
      : (state.filters.vertical ??
        (state.allVerticals ? ALL_VERTICALS : undefined));
  return {
    filters: {
      ...(q ? { q } : {}),
      ...(vertical && vertical !== ALL_VERTICALS ? { vertical } : {}),
      ...(status ? { status } : {}),
      ...(priority ? { priority } : {}),
      ...(state.filters.limit ? { limit: state.filters.limit } : {}),
    },
    ...(vertical === ALL_VERTICALS ? { allVerticals: true as const } : {}),
  };
}

export const withoutHiddenDraftFilter = (
  state: VacancyPageState,
  canAuthorDrafts: boolean,
): VacancyPageState =>
  isHiddenDraftFilter(state, canAuthorDrafts)
    ? withVacancyFilters(state, { status: undefined })
    : state;

const mayPresetVacancyVertical = (
  source: SearchSource,
  stored: string | null | undefined,
): boolean => {
  const selected = one(source, VACANCY_SELECTED_PARAM);
  return (
    Boolean(stored) &&
    stored !== ALL_VERTICALS &&
    !hasParam(source, 'vertical') &&
    !(selected && UUID.test(selected))
  );
};

export function vacancyVerticalPreset(
  source: SearchSource,
  stored: string | null | undefined,
  verticals: readonly VerticalOption[],
): string | undefined {
  if (!mayPresetVacancyVertical(source, stored) || verticals.length < 2)
    return undefined;
  const id = resolveVerticalFilter(stored, verticals);
  return id === ALL_VERTICALS ? undefined : id;
}

export function vacancyPresetSearch(
  source: SearchSource,
  preset: string,
): string {
  return vacancyPageUrlSearch(
    withVacancyFilters(parseVacancyPageState(source), {
      vertical: UUID.test(preset) ? preset.toLowerCase() : undefined,
    }),
  );
}

export function withVacancyPage(
  state: VacancyPageState,
  cursor: string,
  direction: 'older' | 'newer',
): VacancyPageState {
  return {
    filters: { ...state.filters, cursor, direction },
    ...(state.allVerticals ? { allVerticals: true as const } : {}),
  };
}

export const withVacancySelection = (
  state: VacancyPageState,
  selected: string | undefined,
): VacancyPageState => ({
  filters: state.filters,
  ...(selected ? { selected } : {}),
  ...(state.allVerticals ? { allVerticals: true as const } : {}),
});

export const hasVacancyFilters = ({ filters }: VacancyPageState): boolean =>
  Boolean(filters.q || filters.vertical || filters.status || filters.priority);
