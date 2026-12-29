import { positionNameKey } from './position-name';
import type { Position } from './schemas/position';
import { ALL_VERTICALS } from './vertical-filter';

export interface PositionVertical {
  readonly id: string;
  readonly name: string;
}

type ListedPosition = Pick<Position, 'verticalId' | 'name' | 'isActive'>;

export interface PositionGroup<Row extends ListedPosition = Position> {
  readonly vertical: PositionVertical;
  readonly items: readonly Row[];
  readonly total: number;
  readonly activeCount: number;
  readonly inactiveCount: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const byName = (left: ListedPosition, right: ListedPosition) =>
  left.name.localeCompare(right.name, 'uk');

export function parsePositionsSearch(params: URLSearchParams): {
  readonly vertical: string | undefined;
  readonly inactive: boolean;
} {
  const vertical = params.get('vertical');
  return {
    vertical:
      vertical === ALL_VERTICALS || (vertical && UUID.test(vertical))
        ? vertical.toLowerCase()
        : undefined,
    inactive: params.get('inactive') === '1',
  };
}

export function positionsSearch(state: {
  readonly vertical: string | undefined;
  readonly inactive: boolean;
}): string {
  const params = new URLSearchParams();
  if (state.vertical) params.set('vertical', state.vertical);
  if (state.inactive) params.set('inactive', '1');
  return params.toString();
}

export function resolvePositionsVertical(
  requested: string | undefined,
  fallback: string,
  managed: readonly PositionVertical[],
): string {
  if (managed.length === 1) return managed[0]!.id;
  const managedIds = new Set(managed.map((vertical) => vertical.id));
  if (requested === ALL_VERTICALS) return ALL_VERTICALS;
  if (requested && managedIds.has(requested)) return requested;
  if (!requested && managedIds.has(fallback)) return fallback;
  return ALL_VERTICALS;
}

export function mergePosition(
  items: readonly Position[],
  next: Position,
): Position[] {
  const current = items.find((item) => item.id === next.id);
  const merged: Position = {
    ...next,
    openVacanciesCount:
      next.openVacanciesCount ?? current?.openVacanciesCount ?? 0,
  };
  return [...items.filter((item) => item.id !== next.id), merged].sort(byName);
}

export function findNameConflict(
  items: readonly Position[],
  verticalId: string,
  name: string,
  ignoreId?: string,
): Position | undefined {
  const key = positionNameKey(name);
  return items.find(
    (item) =>
      item.verticalId === verticalId &&
      item.id !== ignoreId &&
      positionNameKey(item.name) === key,
  );
}

export function groupPositions<Row extends ListedPosition>(
  items: readonly Row[],
  managed: readonly PositionVertical[],
  vertical: string,
  showInactive: boolean,
): readonly PositionGroup<Row>[] {
  return managed
    .filter((entry) => vertical === ALL_VERTICALS || entry.id === vertical)
    .map((entry) => {
      const own = items.filter((item) => item.verticalId === entry.id);
      const activeCount = own.filter((item) => item.isActive).length;
      return {
        vertical: entry,
        total: own.length,
        activeCount,
        inactiveCount: own.length - activeCount,
        items: own.filter((item) => showInactive || item.isActive).sort(byName),
      };
    });
}
