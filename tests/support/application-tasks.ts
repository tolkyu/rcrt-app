import type { TaskItem } from '../../lib/schemas/tasks';

export type ApplicationTaskItem = Exclude<TaskItem, { kind: 'BONUS_REQUEST' }>;

export const applicationTasks = (
  items: readonly TaskItem[],
): ApplicationTaskItem[] =>
  items.filter(
    (item): item is ApplicationTaskItem => item.kind !== 'BONUS_REQUEST',
  );
