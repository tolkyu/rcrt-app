import { ACTIVE_APPLICATION_STAGES } from '@/lib/candidate-options';

export const FUNNEL_GRID_CLASS =
  'grid grid-cols-[repeat(auto-fill,minmax(8.75rem,1fr))] gap-2 min-[1440px]:grid-cols-7 [&>*]:min-h-[4.25rem] max-sm:[&>*:last-child]:col-[1/-1]';

export const APPLICATION_ROW_CLASS =
  'relative flex min-h-[8.375rem] min-w-0 flex-col gap-2 px-4 py-3 md:min-h-[4.25rem] md:grid md:grid-cols-[minmax(0,1.6fr)_minmax(0,1.3fr)_minmax(0,1.2fr)_6.5rem] md:items-center md:gap-4';

export const APPLICATION_LIST_CLASS =
  'divide-border border-border divide-y rounded-lg border';

export const APPLICATION_SKELETON_ROWS = 4;
export const FUNNEL_STAGE_COUNT = ACTIVE_APPLICATION_STAGES.length;
