'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { lazy, useId, useRef, useState, type ComponentType } from 'react';
import { LazyPart } from '@/components/candidates/lazy-part';
import { Row, useOfferDate } from '@/components/offer/offer-terms';
import { Button } from '@/components/ui/button';
import { DisabledReason } from '@/components/ui/disabled-reason';
import { Skeleton } from '@/components/ui/skeleton';
import type { useCandidateCardAccess } from '@/components/candidates/use-candidate-card-access';
import { PROBATION_WARN_DAYS_LEFT } from '@/lib/probation-options';
import { candidateProbationQuery } from '@/lib/queries/candidate-probation';
import type { ProbationView } from '@/lib/schemas/probation';
import { cn } from '@/lib/utils';
import { passLabel } from './pass-label';
import { useProbationLeftText } from './probation-summary';
import type { ProbationDialogProps } from './use-probation-dialog';

type Probation = NonNullable<ProbationView['probation']>;

const ACTION_ORDER = [
  'confirmFirstDay',
  'noShow',
  'pass',
  'fail',
  'correct',
  'undo',
] as const satisfies readonly ProbationView['actions'][number]['action'][];
type Action = (typeof ACTION_ORDER)[number];
const SECONDARY: readonly Action[] = ['fail', 'correct', 'undo'];

function dialogChunk(
  load: () => Promise<{ default: ComponentType<ProbationDialogProps> }>,
) {
  const create = () => lazy(load);
  return { initial: create(), create };
}

const DIALOGS = {
  confirmFirstDay: dialogChunk(() => import('./first-day-dialog')),
  noShow: dialogChunk(() => import('./no-show-dialog')),
  pass: dialogChunk(() => import('./pass-dialog')),
  fail: dialogChunk(() => import('./fail-dialog')),
  correct: dialogChunk(() => import('./correct-dialog')),
  undo: dialogChunk(() => import('./undo-dialog')),
} satisfies Record<Action, unknown>;

function ActionDialog({
  action,
  ...props
}: ProbationDialogProps & { action: Action }) {
  return (
    <LazyPart key={action} {...DIALOGS[action]}>
      {(Part) => <Part {...props} />}
    </LazyPart>
  );
}

function Progress({
  progress,
  labelledBy,
}: {
  progress: NonNullable<Probation['progress']>;
  labelledBy: string;
}) {
  const t = useTranslations('applications.probation');
  const card = useTranslations('candidates.card');
  const leftText = useProbationLeftText();
  const { day, length, daysLeft, phase } = progress;
  const overdue = phase === 'OVERDUE';
  const done = Math.min(day, length);
  const text = overdue ? t('overdue') : card('probation', { day, length });
  return (
    <div className="flex flex-col gap-1">
      <div
        role="progressbar"
        aria-labelledby={labelledBy}
        aria-valuemin={0}
        aria-valuemax={length}
        aria-valuenow={done}
        aria-valuetext={text}
        className="bg-muted h-2 overflow-hidden rounded-full"
      >
        <div
          className={cn(
            'h-full',
            overdue
              ? 'bg-destructive'
              : daysLeft <= PROBATION_WARN_DAYS_LEFT
                ? 'bg-warning'
                : 'bg-primary',
          )}
          style={{ width: `${(done / length) * 100}%` }}
        />
      </div>
      {!overdue && <p>{leftText(progress)}</p>}
    </div>
  );
}

export default function CandidateProbation({
  candidateId,
  applicationId,
  vacancyId,
  candidateName,
  stage,
  access,
}: {
  candidateId: string;
  applicationId: string;
  vacancyId: string;
  candidateName: string;
  stage: string;
  access: Pick<
    ReturnType<typeof useCandidateCardAccess>,
    'state' | 'enabled' | 'capture'
  >;
}) {
  const t = useTranslations('applications.probation');
  const card = useTranslations('candidates.card');
  const stages = useTranslations('candidates.stages');
  const common = useTranslations('common');
  const comments = useTranslations('applications.offer.fields');
  const day = useOfferDate();
  const id = useId();
  const status = useRef<HTMLParagraphElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const saved = useRef(false);
  const [open, setOpen] = useState<{
    action: Action;
    view: ProbationView;
    isCurrent: () => boolean;
  } | null>(null);
  const closed = access.state.kind === 'unavailable';
  const query = useQuery({
    ...candidateProbationQuery(candidateId, applicationId),
    enabled: access.enabled,
    subscribed: !closed,
  });
  if (closed) return null;
  if (query.isError && !query.data)
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
        {t('loadError')}
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          onClick={() => void query.refetch()}
        >
          {common('retry')}
        </Button>
      </div>
    );
  const view = query.data;
  if (!view || access.state.kind !== 'readable')
    return <Skeleton className="block h-32 w-full rounded-xl" />;
  const { probation, reason, comment, plannedFirstDay } = view;
  const awaiting = !probation && !reason && stage === 'OFFER';
  if (!probation && !reason && !(awaiting && plannedFirstDay)) return null;
  const progress = probation?.progress;
  const headline = () => {
    if (!probation)
      return reason
        ? reason.label
        : t('plannedFirstDay', { date: day(plannedFirstDay!) });
    if (probation.status === 'FAILED') return t('states.failed');
    if (probation.status === 'PASSED')
      return probation.actualEndDate! < probation.plannedEndDate
        ? t('states.passedEarly')
        : t('states.passed');
    if (!progress) return null;
    return progress.phase === 'OVERDUE'
      ? t('overdue')
      : card('probation', { day: progress.day, length: progress.length });
  };
  const actions = ACTION_ORDER.flatMap((action) => {
    const item = view.actions.find((entry) => entry.action === action);
    return item ? [{ action, disabledFrom: item.disabledFrom }] : [];
  });
  return (
    <>
      <section
        aria-labelledby={id}
        data-probation-panel=""
        className="border-border bg-surface flex min-w-0 flex-col gap-3 rounded-xl border p-4 text-sm [overflow-wrap:anywhere]"
      >
        <h3 id={id} className="font-semibold">
          {stages('PROBATION')}
        </h3>
        <p
          ref={status}
          role="status"
          tabIndex={-1}
          className="focus-visible:ring-ring font-medium outline-none focus-visible:ring-2"
        >
          {headline()}
        </p>
        {progress && <Progress progress={progress} labelledBy={id} />}
        {view.placesTaken &&
          actions.some(({ action }) => action === 'confirmFirstDay') && (
            <p className="bg-warning-subtle text-warning-text rounded-lg p-3">
              {t('placesTaken')}
            </p>
          )}
        {(probation || comment) && (
          <dl className="grid gap-2 sm:grid-cols-2">
            {probation && (
              <>
                <Row label={t('fields.start')}>{day(probation.startDate)}</Row>
                <Row label={t('fields.end')}>
                  {day(probation.actualEndDate ?? probation.plannedEndDate)}
                </Row>
                {reason && (
                  <Row wide label={t('fields.reason')}>
                    {reason.label}
                  </Row>
                )}
              </>
            )}
            {comment && (
              <Row wide label={comments('comment')}>
                <span className="whitespace-pre-line">{comment}</span>
              </Row>
            )}
          </dl>
        )}
        {actions.length > 0 && (
          <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-start">
            {actions.map(({ action, disabledFrom }, index) => {
              const button = (
                <Button
                  type="button"
                  variant={
                    index === 0 && !SECONDARY.includes(action)
                      ? 'default'
                      : 'outline'
                  }
                  className="h-auto min-h-11 w-full whitespace-normal md:w-auto"
                  onClick={(event) => {
                    if (!access.enabled()) return;
                    opener.current = event.currentTarget;
                    saved.current = false;
                    setOpen({ action, view, ...access.capture() });
                  }}
                >
                  {t(`actions.${action === 'pass' ? passLabel(view) : action}`)}
                </Button>
              );
              return disabledFrom ? (
                <DisabledReason
                  key={action}
                  reason={t('availableFrom', { date: day(disabledFrom) })}
                  className="w-full md:w-auto"
                >
                  {button}
                </DisabledReason>
              ) : (
                <span key={action} className="flex md:inline-flex">
                  {button}
                </span>
              );
            })}
          </div>
        )}
      </section>
      {open?.isCurrent() && (
        <ActionDialog
          action={open.action}
          opened={open.view}
          live={view}
          candidateId={candidateId}
          applicationId={applicationId}
          vacancyId={vacancyId}
          candidateName={candidateName}
          access={access}
          refresh={async () => (await query.refetch()).data}
          onClose={() => setOpen(null)}
          onSaved={() => {
            saved.current = true;
            setOpen(null);
            status.current?.focus();
          }}
          onCloseAutoFocus={(event: Event) => {
            event.preventDefault();
            if (!saved.current && opener.current?.isConnected)
              opener.current.focus();
            else status.current?.focus();
          }}
        />
      )}
    </>
  );
}
