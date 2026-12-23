import type { InvalidateQueryFilters } from '@tanstack/react-query';
import { queryKeys } from './query-keys';

export type CandidateChangeKind =
  | 'created'
  | 'updated'
  | 'deleted'
  | 'transferred'
  | 'flag_changed'
  | 'files_changed';
export type VacancyChangeKind =
  | 'created'
  | 'updated'
  | 'team_changed'
  | 'content_changed'
  | 'urgency_changed'
  | 'draft_changed';

const CARD_ONLY: readonly string[] = [
  'flag_changed',
  'files_changed',
] satisfies CandidateChangeKind[];
const VACANCY_ONLY: readonly string[] = [
  'content_changed',
  'urgency_changed',
  'draft_changed',
] satisfies VacancyChangeKind[];

const vacancyCandidateLists: InvalidateQueryFilters = {
  queryKey: queryKeys.vacancyAll(),
  predicate: ({ queryKey }) =>
    queryKey[2] === 'applications' || queryKey[2] === 'pool',
};

export interface ChangeEvent {
  readonly entityType: string;
  readonly entityId: string;
  readonly verticalId: string | null;
  readonly kind: string;
  readonly mutationId: string | null;
  readonly at: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NAME = /^[a-z_]+$/;

const text = (value: unknown, pattern: RegExp): string | null =>
  typeof value === 'string' && pattern.test(value) ? value : null;

export function parseChangeEvent(payload: unknown): ChangeEvent | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const entityType = text(Reflect.get(payload, 'entityType'), NAME);
  const entityId = text(Reflect.get(payload, 'entityId'), UUID);
  const kind = text(Reflect.get(payload, 'kind'), NAME);
  const at = Reflect.get(payload, 'at');
  const verticalId = Reflect.get(payload, 'verticalId');
  const mutationId = Reflect.get(payload, 'mutationId');
  if (
    !entityType ||
    !entityId ||
    !kind ||
    typeof at !== 'string' ||
    (verticalId !== null && text(verticalId, UUID) === null) ||
    (mutationId !== null && text(mutationId, UUID) === null)
  )
    return null;
  return { entityType, entityId, verticalId, kind, mutationId, at };
}

const filters = (
  ...keys: InvalidateQueryFilters['queryKey'][]
): InvalidateQueryFilters[] => keys.map((queryKey) => ({ queryKey }));

function candidateFilters({ entityId, kind }: ChangeEvent) {
  const card = filters(queryKeys.candidate(entityId));
  if (CARD_ONLY.includes(kind)) return card;
  return [
    ...card,
    ...filters(
      queryKeys.candidatesAll(),
      queryKeys.globalSearchAll(),
      queryKeys.applicationsAll(),
      queryKeys.tasksMe(),
    ),
    vacancyCandidateLists,
  ];
}

function vacancyFilters({ entityId, kind }: ChangeEvent) {
  const own = filters(queryKeys.vacancy(entityId), queryKeys.vacanciesAll());
  if (VACANCY_ONLY.includes(kind)) return own;
  const counted = [
    ...own,
    ...filters(queryKeys.dashboardKpi(), queryKeys.globalSearchAll()),
  ];
  if (kind === 'created') return counted;
  if (kind === 'team_changed')
    return [...counted, ...filters(queryKeys.applicationBoards())];
  return [
    ...counted,
    ...filters(
      queryKeys.candidatesAll(),
      queryKeys.candidateAll(),
      queryKeys.applicationsAll(),
      queryKeys.tasksMe(),
    ),
  ];
}

function filtersFor(event: ChangeEvent): readonly InvalidateQueryFilters[] {
  switch (event.entityType) {
    case 'application':
      return filters(
        queryKeys.applicationsAll(),
        queryKeys.application(event.entityId),
        queryKeys.tasksMe(),
        queryKeys.timelineApplication(event.entityId),
        queryKeys.vacancyAll(),
        queryKeys.vacanciesAll(),
        queryKeys.candidateAll(),
        queryKeys.candidatesAll(),
        queryKeys.dashboardKpi(),
      );
    case 'vacancy':
      return vacancyFilters(event);
    case 'candidate':
      return candidateFilters(event);
    default:
      return [];
  }
}

export function invalidationFilters(
  events: readonly ChangeEvent[],
): readonly InvalidateQueryFilters[] {
  const unique = new Map<string, InvalidateQueryFilters>();
  for (const event of events)
    for (const filter of filtersFor(event))
      unique.set(
        `${JSON.stringify(filter.queryKey)}${filter.predicate ? '?' : ''}`,
        filter,
      );
  return [...unique.values()];
}
