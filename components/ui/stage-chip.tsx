import type { ComponentProps } from 'react';
import {
  Activity,
  BadgeCheck,
  CircleDashed,
  CircleSlash,
  CircleX,
  FileSignature,
  Hourglass,
  Phone,
  Send,
  Undo2,
  Video,
  type LucideIcon,
} from 'lucide-react';
import type { APPLICATION_STAGES } from '@/lib/candidate-options';
import { cn } from '@/lib/utils';

export type StageChipStage = (typeof APPLICATION_STAGES)[number];

export const STAGE_ICONS = {
  NEW: CircleDashed,
  IN_WORK: Phone,
  SUBMITTED_TO_TL: Send,
  TL_INTERVIEW: Video,
  POLYGRAPH: Activity,
  OFFER: FileSignature,
  PROBATION: Hourglass,
  PROBATION_PASSED: BadgeCheck,
  REJECTED: CircleX,
  WITHDRAWN: Undo2,
  PROBATION_FAILED: CircleSlash,
} satisfies Record<StageChipStage, LucideIcon>;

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
} satisfies Record<StageChipStage, string>;

export function StageChip({
  stage,
  label,
  className,
  ...props
}: Omit<ComponentProps<'span'>, 'children'> & {
  stage: StageChipStage;
  label: string;
}) {
  const Icon = STAGE_ICONS[stage];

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
      <Icon aria-hidden="true" className="size-3 shrink-0" />
      {label}
    </span>
  );
}
