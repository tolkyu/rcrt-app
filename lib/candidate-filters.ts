import {
  APPLICATION_STAGES,
  CANDIDATE_SOURCE_CHANNELS,
} from './candidate-options';
import type { CandidateFilters } from './schemas/candidate';

type ApplicationStage = (typeof APPLICATION_STAGES)[number];
type SourceChannel = (typeof CANDIDATE_SOURCE_CHANNELS)[number];

/** The page offers one value per select; the API accepts lists, so `candidateApiFilters` widens them. */
export interface CandidatePageFilters {
  readonly stage?: ApplicationStage;
  readonly vacancyId?: string;
  readonly verticalId?: string;
  readonly ownerId?: string;
  readonly source?: SourceChannel;
  readonly poolOnly?: true;
}

export type CandidateFilterPatch = {
  [Key in keyof CandidatePageFilters]?: CandidatePageFilters[Key] | undefined;
};

type SearchSource =
  Readonly<Record<string, string | string[] | undefined>> | URLSearchParams;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function one(source: SearchSource, key: string): string | undefined {
  if (source instanceof URLSearchParams) {
    const values = source.getAll(key);
    return values.length === 1 ? values[0] : undefined;
  }
  const value = source[key];
  return typeof value === 'string' ? value : undefined;
}

const id = (source: SearchSource, key: string): string | undefined => {
  const value = one(source, key);
  return value && UUID.test(value) ? value.toLowerCase() : undefined;
};

/** Page URLs drop malformed values; the public API independently rejects them. */
export function parseCandidatePageFilters(
  source: SearchSource,
): CandidatePageFilters {
  const stage = APPLICATION_STAGES.find(
    (value) => value === one(source, 'stage'),
  );
  const channel = CANDIDATE_SOURCE_CHANNELS.find(
    (value) => value === one(source, 'source'),
  );
  const vacancyId = id(source, 'vacancy');
  const verticalId = id(source, 'vertical');
  const ownerId = id(source, 'owner');
  return {
    ...(stage ? { stage } : {}),
    ...(vacancyId ? { vacancyId } : {}),
    ...(verticalId ? { verticalId } : {}),
    ...(ownerId ? { ownerId } : {}),
    ...(channel ? { source: channel } : {}),
    ...(one(source, 'pool') === '1' ? { poolOnly: true as const } : {}),
  };
}

export function candidatePageUrlSearch(filters: CandidatePageFilters): string {
  const params = new URLSearchParams();
  if (filters.stage) params.set('stage', filters.stage);
  if (filters.vacancyId) params.set('vacancy', filters.vacancyId);
  if (filters.verticalId) params.set('vertical', filters.verticalId);
  if (filters.ownerId) params.set('owner', filters.ownerId);
  if (filters.source) params.set('source', filters.source);
  if (filters.poolOnly) params.set('pool', '1');
  return params.toString();
}

export function withCandidateFilters(
  filters: CandidatePageFilters,
  patch: CandidateFilterPatch,
): CandidatePageFilters {
  const { stage, vacancyId, verticalId, ownerId, source, poolOnly } = {
    ...filters,
    ...patch,
  };
  return {
    ...(stage ? { stage } : {}),
    ...(vacancyId ? { vacancyId } : {}),
    ...(verticalId ? { verticalId } : {}),
    ...(ownerId ? { ownerId } : {}),
    ...(source ? { source } : {}),
    ...(poolOnly ? { poolOnly: true as const } : {}),
  };
}

export const hasCandidateFilters = (filters: CandidatePageFilters): boolean =>
  Object.keys(filters).length > 0;

/** Only callers who see the pool status have «Лише резерв»; for anyone else a shared `pool=1` is dropped before it reaches a query (the API answers 400 `not_available`). */
export const withoutHiddenPoolFilter = (
  filters: CandidatePageFilters,
  canFilterPool: boolean,
): CandidatePageFilters =>
  filters.poolOnly && !canFilterPool
    ? withCandidateFilters(filters, { poolOnly: undefined })
    : filters;

/** The one shape that keys the list and search caches and goes to the API. */
export function candidateApiFilters(
  filters: CandidatePageFilters,
): CandidateFilters {
  return {
    ...(filters.stage ? { stage: [filters.stage] } : {}),
    ...(filters.vacancyId ? { vacancyId: filters.vacancyId } : {}),
    ...(filters.verticalId ? { verticalId: filters.verticalId } : {}),
    ...(filters.ownerId ? { ownerId: filters.ownerId } : {}),
    ...(filters.source ? { source: [filters.source] } : {}),
    ...(filters.poolOnly ? { poolOnly: true as const } : {}),
  };
}

/** Query string of `GET /candidates`; the search text never reaches it. */
export function candidateListQuery(
  filters: CandidateFilters,
  cursor: string | null,
): string {
  const params = new URLSearchParams();
  for (const stage of filters.stage ?? []) params.append('stage', stage);
  if (filters.vacancyId) params.set('vacancyId', filters.vacancyId);
  if (filters.verticalId) params.set('verticalId', filters.verticalId);
  if (filters.ownerId) params.set('ownerId', filters.ownerId);
  for (const source of filters.source ?? []) params.append('source', source);
  if (filters.poolOnly) params.set('poolOnly', 'true');
  if (cursor) params.set('cursor', cursor);
  return params.toString();
}
