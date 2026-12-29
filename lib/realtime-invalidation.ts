import {
  matchQuery,
  type InvalidateQueryFilters,
  type Query,
  type QueryClient,
} from '@tanstack/react-query';
import { queryKeys, routingGroupQueries } from './query-keys';
import type { ChangeEvent, VacancyChangeKind } from './realtime-events';

const VACANCY_ONLY: readonly string[] = [
  'content_changed',
  'urgency_changed',
  'draft_changed',
] satisfies VacancyChangeKind[];
const NAMED_IN_VACANCY: readonly unknown[] = [
  'applications',
  'pool',
  'history',
  'clone-suggestions',
];

const vacancyCandidateLists: InvalidateQueryFilters = {
  queryKey: queryKeys.vacancyAll(),
  predicate: ({ queryKey }) => NAMED_IN_VACANCY.includes(queryKey[2]),
};

const candidateHistories: InvalidateQueryFilters = {
  queryKey: queryKeys.candidateAll(),
  predicate: ({ queryKey }) => queryKey[2] === 'history',
};

const filters = (
  ...keys: InvalidateQueryFilters['queryKey'][]
): InvalidateQueryFilters[] => keys.map((queryKey) => ({ queryKey }));

function candidateFilters({ entityId, kind }: ChangeEvent) {
  const card = filters(queryKeys.candidate(entityId));
  if (kind === 'files_changed') return card;
  return [
    ...card,
    ...filters(
      queryKeys.candidatesAll(),
      queryKeys.globalSearchAll(),
      queryKeys.applicationsAll(),
      queryKeys.tasksMe(),
      queryKeys.calendarAll(),
    ),
    vacancyCandidateLists,
  ];
}

function vacancyFilters({ entityId, kind }: ChangeEvent) {
  const own = [
    ...filters(
      queryKeys.vacancy(entityId),
      queryKeys.vacanciesAll(),
      queryKeys.vacancyBonusAll(entityId),
      queryKeys.bonusRequestsAll(),
      queryKeys.bonusPositions(),
    ),
    routingGroupQueries,
  ];
  if (VACANCY_ONLY.includes(kind)) return own;
  const counted = [
    ...own,
    ...filters(queryKeys.dashboardKpi(), queryKeys.globalSearchAll()),
  ];
  if (kind === 'team_changed')
    return [
      ...counted,
      ...filters(queryKeys.applicationBoards(), queryKeys.calendarAll()),
    ];
  const opened = [...counted, ...filters(queryKeys.positionsAll())];
  if (kind === 'created') return opened;
  return [
    ...opened,
    ...filters(
      queryKeys.candidatesAll(),
      queryKeys.candidateAll(),
      queryKeys.applicationsAll(),
      queryKeys.tasksMe(),
      queryKeys.calendarAll(),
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
        queryKeys.calendarAll(),
        queryKeys.cancellationText(event.entityId),
      );
    case 'comment':
      return [
        ...filters(queryKeys.comments(event.entityId), queryKeys.tasksMe()),
        candidateHistories,
      ];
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

const isLoadingMore = (query: Query) =>
  query.state.fetchStatus === 'fetching' &&
  Boolean(query.state.fetchMeta?.fetchMore);

async function invalidateOnce(
  client: QueryClient,
  matches: (query: Query) => boolean,
): Promise<void> {
  const paging = new Set(
    client
      .getQueryCache()
      .findAll({ predicate: matches })
      .filter(isLoadingMore),
  );
  const rest = client.invalidateQueries({
    predicate: (query) => matches(query) && !paging.has(query),
  });
  if (paging.size === 0) return rest;
  const paged = (query: Query) => paging.has(query);
  await Promise.all([
    rest,
    client
      .invalidateQueries({ predicate: paged }, { cancelRefetch: false })
      .then(() => invalidateOnce(client, paged)),
  ]);
}

export function applyChanges(
  client: QueryClient,
  events: readonly ChangeEvent[],
): Promise<void> {
  const wanted = invalidationFilters(events);
  if (wanted.length === 0) return Promise.resolve();
  return invalidateOnce(client, (query) =>
    wanted.some((filter) => matchQuery(filter, query)),
  );
}
