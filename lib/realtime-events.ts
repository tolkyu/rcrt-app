export interface ChangeEvent {
  readonly entityType: string;
  readonly entityId: string;
  readonly verticalId: string | null;
  readonly kind: string;
  readonly mutationId: string | null;
  readonly at: string;
}

export type CandidateChangeKind = 'created' | 'updated' | 'files_changed';
export type VacancyChangeKind =
  | 'created'
  | 'updated'
  | 'team_changed'
  | 'content_changed'
  | 'urgency_changed'
  | 'draft_changed';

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
