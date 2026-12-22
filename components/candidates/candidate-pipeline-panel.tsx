'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Link2Off } from 'lucide-react';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { lazy, Suspense, useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { DisabledReason } from '@/components/ui/disabled-reason';
import { LoadBoundary } from '@/components/ui/load-boundary';
import { StickyActionBar } from '@/components/ui/sticky-action-bar';
import type { CloseKind } from '@/lib/candidate-close';
import {
  kyivDayAfter,
  onBehalfNoticeActive,
  UNDO_DAYS,
  type PipelineKind,
} from '@/lib/application-pipeline';
import {
  UNDO_VISIBLE_MS,
  useUndoBusy,
  useUndoReject,
} from '@/components/applications/use-undo-reject';
import { refreshApplicationCaches } from '@/lib/application-refresh';
import { DATE_ONLY } from '@/lib/format';
import type { BlockReasonCode } from '@/lib/application-actions';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
import { cn } from '@/lib/utils';
import { CandidateCloseActions } from './candidate-close-actions';
import type { PipelineMenuItem } from './candidate-pipeline-menu';

const CandidatePipelineMenu = lazy(() => import('./candidate-pipeline-menu'));

type Application = CandidateCard['applications'][number];

export interface PipelineOpen {
  kind: PipelineKind;
  onBehalf: boolean;
}

const SCREENING_AT = {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
} as const;

const BLOCK_TEXT = {
  VACANCY_ON_HOLD: 'error.onHold',
  VACANCY_CLOSED: 'error.notOpen',
  NO_TEAM_LEAD: 'error.noTeamLead',
} as const satisfies Partial<Record<BlockReasonCode, string>>;

const hasAction = (application: Application, code: string) =>
  application.actions.find((item) => item.action === code);

function Status({
  application,
  viewerIsTeamLead,
  id,
}: {
  application: Application;
  viewerIsTeamLead: boolean;
  id: string;
}) {
  const t = useTranslations('applications.pipeline.status');
  const format = useFormatter();
  const screeningAt = application.screeningAt
    ? format.dateTime(new Date(application.screeningAt), SCREENING_AT)
    : null;
  const at = application.decidedAt
    ? format.dateTime(new Date(application.decidedAt), DATE_ONLY)
    : null;
  const undoUntil = application.closedAt
    ? format.dateTime(
        new Date(`${kyivDayAfter(application.closedAt, UNDO_DAYS)}T12:00:00Z`),
        DATE_ONLY,
      )
    : '';
  const recordedForYou =
    viewerIsTeamLead &&
    application.subState === 'TL_ACCEPTED' &&
    application.onBehalf &&
    application.decidedAt != null &&
    onBehalfNoticeActive(application.decidedAt, new Date());
  const line =
    application.stage === 'NEW'
      ? t('new')
      : application.stage === 'IN_WORK'
        ? screeningAt
          ? t('inWorkAt', { at: screeningAt })
          : t('inWork')
        : application.stage === 'REJECTED'
          ? application.actions.find((item) => item.action === 'UNDO_REJECT')
              ?.undoWindow === '5S'
            ? t('rejectedWindow')
            : t('rejectedUntil', { date: undoUntil })
          : application.subState === 'TL_PENDING'
            ? viewerIsTeamLead
              ? t('pendingOwn')
              : application.teamLeadName
                ? t('pendingNamed', { name: application.teamLeadName })
                : t('pending')
            : [t(application.onBehalf ? 'acceptedOnBehalf' : 'accepted'), at]
                .filter(Boolean)
                .join(' · ');
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <p id={id} role="status" className="text-sm font-medium">
        {line}
      </p>
      {application.stage === 'IN_WORK' && !application.meetLinkStored && (
        <span className="bg-warning-subtle text-warning-text inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium">
          <Link2Off aria-hidden="true" className="size-3.5" />
          {t('noMeet')}
        </span>
      )}
      {recordedForYou && (
        <span className="bg-info-subtle text-info-text inline-flex rounded-full px-2 py-0.5 text-xs font-medium">
          {t('recordedForYou')}
        </span>
      )}
    </div>
  );
}

const PIPELINE_STAGES: readonly Application['stage'][] = [
  'NEW',
  'IN_WORK',
  'SUBMITTED_TO_TL',
];

const windowLeft = (closedAt: string | null) =>
  Date.parse(closedAt ?? '') + UNDO_VISIBLE_MS - Date.now();

function useWindowOpen(
  closedAt: string | null,
  enabled: boolean,
  refresh: () => void,
) {
  const [endedFor, setEndedFor] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled || !closedAt) return;
    const timer = setTimeout(
      () => {
        setEndedFor(closedAt);
        refresh();
      },
      Math.max(windowLeft(closedAt), 0),
    );
    return () => clearTimeout(timer);
  }, [closedAt, enabled, refresh]);
  return enabled && endedFor !== closedAt && windowLeft(closedAt) > 0;
}

export function CandidatePipelinePanel({
  candidateId,
  application,
  viewerIsTeamLead,
  canSetTeamLead = false,
  onPipeline,
  onClose,
}: {
  candidateId: string;
  application: Application;
  viewerIsTeamLead: boolean;
  canSetTeamLead?: boolean;
  onPipeline: (open: PipelineOpen) => void;
  onClose: (kind: CloseKind) => void;
}) {
  const t = useTranslations('applications.pipeline');
  const statusId = useId();
  const undoReject = useUndoReject();
  const undoBusy = useUndoBusy(application.id);
  const queryClient = useQueryClient();
  const vacancyId = application.vacancy.id;
  const undoAction = hasAction(application, 'UNDO_REJECT');
  const quickUndo = useWindowOpen(
    application.closedAt,
    undoAction?.undoWindow === '5S',
    () => refreshApplicationCaches(queryClient, candidateId, vacancyId),
  );
  const start = hasAction(application, 'START_SCREENING');
  const submit = hasAction(application, 'SUBMIT_TO_TL');
  const accept = hasAction(application, 'TL_ACCEPT');
  const decline = hasAction(application, 'TL_DECLINE');
  const moveBack = hasAction(application, 'MOVE_BACK');
  const canReject = application.canReject;
  const canWithdraw = application.canWithdraw;
  const ownAccept = accept?.onBehalf === false;
  const ownDecline = decline?.onBehalf === false;
  const primary = Boolean(start ?? submit) || ownAccept || ownDecline;
  const desktop: PipelineMenuItem[] = [
    ...(accept?.onBehalf ? (['onBehalfAccept'] as const) : []),
    ...(decline?.onBehalf ? (['onBehalfDecline'] as const) : []),
    ...(moveBack ? (['moveBack'] as const) : []),
  ];
  const phone: PipelineMenuItem[] = [
    ...desktop,
    ...(primary && canReject ? (['reject'] as const) : []),
    ...(primary && canWithdraw ? (['withdraw'] as const) : []),
  ];
  const select = (item: PipelineMenuItem) => {
    if (item === 'reject' || item === 'withdraw') return onClose(item);
    if (item === 'onBehalfAccept')
      return onPipeline({ kind: 'accept', onBehalf: true });
    if (item === 'onBehalfDecline')
      return onPipeline({ kind: 'decline', onBehalf: true });
    onPipeline({ kind: 'moveBack', onBehalf: false });
  };
  const open = (kind: PipelineKind) => () =>
    onPipeline({ kind, onBehalf: false });
  const primaryButtons = (className?: string) => (
    <>
      {start && (
        <Button
          data-card-action="start"
          type="button"
          className={cn('h-11', className)}
          onClick={open('start')}
        >
          {t('actions.start')}
        </Button>
      )}
      {submit && (
        <Button
          data-card-action="submit"
          type="button"
          className={cn('h-11', className)}
          onClick={open('submit')}
        >
          {t('actions.submit')}
        </Button>
      )}
      {ownDecline && (
        <Button
          data-card-action="decline"
          type="button"
          variant="destructive-soft"
          className={cn('h-11', className)}
          onClick={open('decline')}
        >
          {t('actions.decline')}
        </Button>
      )}
      {ownAccept && (
        <Button
          data-card-action="accept"
          type="button"
          className={cn('h-11', className)}
          onClick={open('accept')}
        >
          {t('actions.accept')}
        </Button>
      )}
    </>
  );
  const blockedButtons = (application.blocked ?? []).map(
    ({ action, reason }) => {
      const reasonText =
        reason === 'OTHER_OWNER'
          ? t('blocked.otherOwner', { owner: application.owner.fullName })
          : t(BLOCK_TEXT[reason]);
      const label =
        action === 'START_SCREENING'
          ? t('actions.start')
          : action === 'SUBMIT_TO_TL'
            ? t('actions.submit')
            : t('actions.accept');
      return (
        <div key={action} className="flex flex-col gap-1.5">
          <DisabledReason reason={reasonText}>
            <Button
              data-card-action={
                action === 'START_SCREENING'
                  ? 'start'
                  : action === 'SUBMIT_TO_TL'
                    ? 'submit'
                    : 'accept'
              }
              type="button"
              className="h-11"
            >
              {label}
            </Button>
          </DisabledReason>
          {reason === 'NO_TEAM_LEAD' && canSetTeamLead && (
            <Link
              href={`/vacancies/${application.vacancy.id}`}
              className="text-primary text-sm underline-offset-4 hover:underline"
            >
              {t('blocked.toVacancy')}
            </Link>
          )}
        </div>
      );
    },
  );
  const undoPanel = application.stage === 'REJECTED' && undoAction;
  if (!PIPELINE_STAGES.includes(application.stage) && !undoPanel)
    return (
      <CandidateCloseActions
        canReject={canReject}
        canWithdraw={canWithdraw}
        onSelect={onClose}
      />
    );
  return (
    <div
      role="group"
      data-pipeline-status=""
      tabIndex={-1}
      aria-labelledby={statusId}
      className="border-border bg-surface flex flex-col gap-3 rounded-xl border p-4 outline-none"
    >
      <Status
        id={statusId}
        application={application}
        viewerIsTeamLead={viewerIsTeamLead}
      />
      <div className="flex flex-wrap items-center gap-2">
        <div className={cn('contents', primary && 'max-md:hidden')}>
          {primaryButtons()}
        </div>
        {blockedButtons}
        <div className={cn('contents', primary && 'max-md:hidden')}>
          <CandidateCloseActions
            canReject={canReject}
            canWithdraw={canWithdraw}
            onSelect={onClose}
          />
        </div>
        {undoAction?.undoWindow === '5S' && quickUndo && (
          <Button
            data-card-action="undo"
            type="button"
            variant="outline"
            className="h-11"
            disabled={undoBusy}
            aria-busy={undoBusy || undefined}
            onClick={() =>
              undoReject.undo({
                candidateId,
                applicationId: application.id,
                vacancyId: application.vacancy.id,
                version: application.version,
              })
            }
          >
            {t('actions.undoNow')}
          </Button>
        )}
        {undoAction?.undoWindow === '7D' && (
          <Button
            data-card-action="undo"
            type="button"
            className="h-11"
            onClick={open('undo')}
          >
            {t('undo.action')}
          </Button>
        )}
        {phone.length > 0 && (
          <LoadBoundary fallback={null}>
            <Suspense
              fallback={
                <span
                  aria-hidden="true"
                  className={cn(
                    'inline-block h-11 w-24',
                    desktop.length === 0 && 'md:hidden',
                  )}
                />
              }
            >
              <CandidatePipelineMenu
                desktop={desktop}
                phone={phone}
                label={t('actions.more')}
                title={t('actions.moreTitle')}
                onSelect={select}
              />
            </Suspense>
          </LoadBoundary>
        )}
      </div>
      {primary && <StickyActionBar>{primaryButtons()}</StickyActionBar>}
    </div>
  );
}
