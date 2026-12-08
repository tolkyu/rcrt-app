import { Check, Minus, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { StageChip } from '@/components/ui/stage-chip';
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
  'stage' | 'reachedStage' | 'probation'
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

function StepItem({
  step,
  probation,
}: {
  step: Step;
  probation: StepperApplication['probation'];
}) {
  const t = useTranslations('candidates');
  const focused = step.state === 'current' || step.state === 'closed';
  return (
    <li
      data-stage={step.stage}
      data-state={step.state}
      aria-current={focused ? 'step' : undefined}
      className="after:bg-border relative flex min-w-0 flex-1 flex-col items-center gap-1.5 text-center not-last:after:absolute not-last:after:top-3.5 not-last:after:left-1/2 not-last:after:h-px not-last:after:w-full"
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
          {t('card.probation', {
            day: probation.day,
            length: probation.length,
          })}
        </span>
      )}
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
          <StepItem key={step.stage} step={step} probation={probation} />
        ))}
      </ol>
      <div className="lg:hidden">
        <ol data-view="compact" aria-hidden="true" className="flex w-full">
          {compactWindow(steps).map((step) => (
            <StepItem key={step.stage} step={step} probation={probation} />
          ))}
        </ol>
        <ol data-view="complete" className="sr-only">
          {steps.map((step) => (
            <StepItem key={step.stage} step={step} probation={probation} />
          ))}
        </ol>
      </div>
    </div>
  );
}
