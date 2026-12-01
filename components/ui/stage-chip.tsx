import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** Application stage → palette key of the stage tokens (errata §4.5); the class strings stay literal so Tailwind can see them. */
const STAGE_CLASSES = {
  NEW: 'bg-stage-new-bg text-stage-new-fg [--chip-dot:var(--color-stage-new)]',
  IN_WORK:
    'bg-stage-in-work-bg text-stage-in-work-fg [--chip-dot:var(--color-stage-in-work)]',
  SUBMITTED_TO_TL:
    'bg-stage-submitted-bg text-stage-submitted-fg [--chip-dot:var(--color-stage-submitted)]',
  TL_INTERVIEW:
    'bg-stage-interview-bg text-stage-interview-fg [--chip-dot:var(--color-stage-interview)]',
  POLYGRAPH:
    'bg-stage-polygraph-bg text-stage-polygraph-fg [--chip-dot:var(--color-stage-polygraph)]',
  OFFER:
    'bg-stage-offer-bg text-stage-offer-fg [--chip-dot:var(--color-stage-offer)]',
  PROBATION:
    'bg-stage-probation-bg text-stage-probation-fg [--chip-dot:var(--color-stage-probation)]',
  PROBATION_PASSED:
    'bg-stage-passed-bg text-stage-passed-fg [--chip-dot:var(--color-stage-passed)]',
  REJECTED:
    'bg-stage-rejected-bg text-stage-rejected-fg [--chip-dot:var(--color-stage-rejected)]',
  WITHDRAWN:
    'bg-stage-withdrawn-bg text-stage-withdrawn-fg [--chip-dot:var(--color-stage-withdrawn)]',
  PROBATION_FAILED:
    'bg-stage-failed-bg text-stage-failed-fg [--chip-dot:var(--color-stage-failed)]',
} as const;

export type StageChipStage = keyof typeof STAGE_CLASSES;

/** Text is mandatory and always rendered: the dot colour is a secondary signal, never the only one. */
export function StageChip({
  stage,
  label,
  className,
  ...props
}: Omit<ComponentProps<'span'>, 'children'> & {
  stage: StageChipStage;
  label: string;
}) {
  return (
    <span
      data-slot="stage-chip"
      data-stage={stage}
      className={cn(
        'inline-flex h-5.5 shrink-0 items-center gap-1.5 rounded-sm px-2 text-xs font-medium whitespace-nowrap',
        STAGE_CLASSES[stage],
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className="size-1.5 shrink-0 rounded-full bg-(--chip-dot)"
      />
      {label}
    </span>
  );
}
