import type { QueryKey } from '@tanstack/react-query';
import { queryKeys } from './query-keys';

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

function keysFor(event: ChangeEvent): readonly QueryKey[] {
  switch (event.entityType) {
    case 'application':
      return [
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
      ];
    case 'vacancy':
      return [
        queryKeys.vacancy(event.entityId),
        queryKeys.vacanciesAll(),
        queryKeys.dashboardKpi(),
        queryKeys.applicationBoards(),
        queryKeys.calendarAll(),
      ];
    case 'candidate':
      return [
        queryKeys.candidate(event.entityId),
        queryKeys.candidatesAll(),
        queryKeys.applicationBoards(),
        queryKeys.calendarAll(),
      ];
    default:
      return [];
  }
}

export function invalidationKeys(
  events: readonly ChangeEvent[],
): readonly QueryKey[] {
  const unique = new Map<string, QueryKey>();
  for (const event of events)
    for (const key of keysFor(event)) unique.set(JSON.stringify(key), key);
  return [...unique.values()];
}
