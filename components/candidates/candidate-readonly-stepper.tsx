import { Check, Minus, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { StageChip } from '@/components/ui/stage-chip';
import { useProbationLeftText } from '@/components/probation/probation-summary';
import { StageDate } from './stage-date';
import {
  focusedStep,
  probationProgress,
  STEPPER_STAGES,
  stepperSteps,
  type Step,
} from '@/lib/candidate-card-view';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
import { cn } from '@/lib/utils';

type StepperApplication = Pick<
  CandidateCard['applications'][number],
  'stage' | 'reachedStage' | 'probation' | 'stageEntries'
>;

const COMPACT_SIZE = 3;

const MARKER = {
  done: 'border-primary bg-primary text-primary-foreground',
  current: 'border-primary bg-surface text-primary ring-primary-subtle ring-4',
  upcoming: 'border-border bg-surface text-muted-foreground',
  closed: 'border-destructive bg-destructive text-destructive-foreground',
  skipped: 'border-border bg-surface-muted text-muted-foreground',
} satisfies Record<Step['state'], string>;

function compactWindow(steps: readonly Step[]) {
  const focus = focusedStep(steps) ?? 0;
  const start = Math.min(
    Math.max(focus - 1, 0),
    Math.max(steps.length - COMPACT_SIZE, 0),
  );
  return steps.slice(start, start + COMPACT_SIZE);
}

function StepMarker({ state }: { state: Step['state'] }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'relative z-10 flex size-7 items-center justify-center rounded-full border-2',
        MARKER[state],
      )}
    >
      {state === 'done' && <Check className="size-4" />}
      {state === 'closed' && <X className="size-4" />}
      {state === 'skipped' && <Minus className="size-4" />}
      {state === 'current' && (
        <span className="size-2.5 rounded-full bg-current" />
      )}
    </span>
  );
}

function shownEntry(step: Step, application: StepperApplication) {
  if (step.state === 'upcoming' || step.state === 'skipped') return undefined;
  const stage = step.state === 'closed' ? application.stage : step.stage;
  return application.stageEntries?.find((entry) => entry.stage === stage);
}

function StepItem({
  step,
  application,
  probation,
  offscreen = false,
  connected,
}: {
  step: Step;
  application: StepperApplication;
  probation: StepperApplication['probation'];
  offscreen?: boolean;
  connected: boolean;
}) {
  const t = useTranslations('candidates');
  const leftText = useProbationLeftText();
  const focused = step.state === 'current' || step.state === 'closed';
  const entry = shownEntry(step, application);
  return (
    <li
      data-stage={step.stage}
      data-state={step.state}
      data-offscreen={offscreen ? '' : undefined}
      aria-current={focused ? 'step' : undefined}
      className={
        offscreen
          ? 'sr-only'
          : cn(
              'relative flex min-w-0 flex-1 flex-col items-center gap-1.5 text-center',
              connected &&
                'after:bg-border after:absolute after:top-3.5 after:left-1/2 after:h-px after:w-full',
            )
      }
    >
      <StepMarker state={step.state} />
      <span
        className={cn(
          'text-xs [overflow-wrap:anywhere]',
          focused ? 'text-foreground font-semibold' : 'text-muted-foreground',
        )}
      >
        {t(`stages.${step.stage}`)}
      </span>
      {step.state !== 'current' && (
        <span className="sr-only">{t(`card.step.${step.state}`)}</span>
      )}
      {probation && step.stage === 'PROBATION' && (
        <span className="text-muted-foreground text-xs">
          {probation.phase === 'OVERDUE'
            ? leftText(probation)
            : t('card.probation', {
                day: probation.day,
                length: probation.length,
              })}
        </span>
      )}
      {entry && <StageDate entry={entry} interactive={!offscreen} />}
    </li>
  );
}

export function CandidateReadonlyStepper({
  application,
}: {
  application: StepperApplication;
}) {
  const t = useTranslations('candidates');
  const steps = stepperSteps(application);
  const probation = probationProgress(application);
  const terminal = !STEPPER_STAGES.some((stage) => stage === application.stage);
  const near = compactWindow(steps);
  return (
    <div
      role="group"
      aria-label={t('card.stepper')}
      className="flex w-full min-w-0 flex-col gap-3"
    >
      {terminal && (
        <div>
          <StageChip
            stage={application.stage}
            label={t(`stages.${application.stage}`)}
            title={
              application.stage === 'PROBATION_FAILED'
                ? t('stageTitles.PROBATION_FAILED')
                : undefined
            }
          />
        </div>
      )}
      <ol data-view="full" className="hidden w-full lg:flex">
        {steps.map((step) => (
          <StepItem
            key={step.stage}
            step={step}
            application={application}
            probation={probation}
            connected={step !== steps.at(-1)}
          />
        ))}
      </ol>
      <ol data-view="compact" className="flex w-full lg:hidden">
        {steps.map((step) => (
          <StepItem
            key={step.stage}
            step={step}
            application={application}
            probation={probation}
            offscreen={!near.includes(step)}
            connected={step !== near.at(-1)}
          />
        ))}
      </ol>
    </div>
  );
}
