'use client';

import { Link2Off } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { lazy, Suspense, useId, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { LoadBoundary } from '@/components/ui/load-boundary';
import { StickyActionBar } from '@/components/ui/sticky-action-bar';
import type { CloseKind } from '@/lib/candidate-close';
import type { PipelineKind } from '@/lib/application-pipeline';
import {
  kyivDayAfter,
  onBehalfNoticeActive,
  UNDO_DAYS,
} from '@/lib/pipeline-dates';
import { DATE_ONLY, DAY_MONTH_TIME } from '@/lib/format';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
import type { Me } from '@/lib/schemas/me';
import { cn } from '@/lib/utils';
import { CandidateCloseActions } from './candidate-close-actions';
import {
  hasInterviewButtons,
  InterviewButtons,
  InterviewChip,
  interviewMenuItems,
  useInterviewStatusLine,
} from './candidate-pipeline-interview';
import type { PipelineMenuItem } from './candidate-pipeline-menu';

const createMenu = () => lazy(() => import('./candidate-pipeline-menu'));
const createUndo = () => lazy(() => import('./candidate-pipeline-undo'));
const createBlocked = () => lazy(() => import('./candidate-pipeline-blocked'));
const createLate = () => lazy(() => import('./candidate-pipeline-late'));
const createNotice = () =>
  lazy(() => import('./candidate-cancellation-notice'));
const createScreening = () =>
  lazy(() => import('./candidate-pipeline-screening'));
const Menu = createMenu();
const QuickUndo = createUndo();
const Blocked = createBlocked();
const Screening = createScreening();
const createInterview = () =>
  lazy(() => import('./candidate-pipeline-interview-block'));
const Interview = createInterview();
const Late = createLate();
const Notice = createNotice();

function LazyPart<T>({
  initial,
  create,
  fallback,
  children,
}: {
  initial: T;
  create: () => T;
  fallback?: ReactNode;
  children: (part: T) => ReactNode;
}) {
  const t = useTranslations();
  const [{ part, attempt }, setPart] = useState(() => ({
    part: initial,
    attempt: 0,
  }));
  const failed = (
    <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
      {t('applications.pipeline.error.loadFailed')}
      <Button
        type="button"
        variant="outline"
        className="h-11"
        onClick={() => setPart({ part: create(), attempt: attempt + 1 })}
      >
        {t('common.retry')}
      </Button>
    </div>
  );
  return (
    <LoadBoundary key={attempt} fallback={failed}>
      <Suspense fallback={fallback}>{children(part)}</Suspense>
    </LoadBoundary>
  );
}

type Application = CandidateCard['applications'][number];

export interface PipelineOpen {
  kind: PipelineKind;
  onBehalf: boolean;
}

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
    ? format.dateTime(new Date(application.screeningAt), DAY_MONTH_TIME)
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
  const missedLine = useInterviewStatusLine(application);
  const interviewLine = application.interviewAt
    ? t('interviewAt', {
        at: format.dateTime(new Date(application.interviewAt), DAY_MONTH_TIME),
      })
    : (missedLine ?? t('interviewNoTime'));
  const line =
    application.stage === 'TL_INTERVIEW'
      ? interviewLine
      : application.stage === 'NEW'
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
      {application.stage === 'TL_INTERVIEW' && (
        <InterviewChip application={application} />
      )}
      {application.stage === 'IN_WORK' && !application.meetLinkStored && (
        <span className="bg-warning-subtle text-warning-text inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium">
          <Link2Off aria-hidden="true" className="size-3.5" />
          {t('noMeet')}
        </span>
      )}
      {viewerIsTeamLead && application.overdue && (
        <span className="bg-destructive-subtle text-error-text inline-flex rounded-full px-2 py-0.5 text-xs font-medium">
          {t('overdue')}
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
  'TL_INTERVIEW',
];

const UNRESPONSIVE = 'CANDIDATE_UNRESPONSIVE';

const PANEL =
  'border-border bg-surface flex flex-col gap-3 rounded-xl border p-4';

function PipelineActions({
  candidateId,
  application,
  grants,
  onPipeline,
  onClose,
}: {
  candidateId: string;
  application: Application;
  grants: Me['grants'];
  onPipeline: (open: PipelineOpen) => void;
  onClose: (kind: CloseKind, reasonCode?: string) => void;
}) {
  const t = useTranslations('applications.pipeline');
  const tStages = useTranslations('candidates.stages');
  const statusId = useId();
  const granted = (permission: string, scope?: string) =>
    grants.some(
      (grant) =>
        grant.permission === permission &&
        (!scope || grant.scope === scope) &&
        (grant.verticalIds === null ||
          grant.verticalIds.includes(application.verticalId ?? '')),
    );
  const viewerIsTeamLead = granted(
    'application.tl_decision',
    'SUBMITTED_TO_ME',
  );
  const undoAction = hasAction(application, 'UNDO_REJECT');
  const start = hasAction(application, 'START_SCREENING');
  const submit = hasAction(application, 'SUBMIT_TO_TL');
  const accept = hasAction(application, 'TL_ACCEPT');
  const decline = hasAction(application, 'TL_DECLINE');
  const schedule = hasAction(application, 'SCHEDULE_TL_INTERVIEW');
  const moveBack = hasAction(application, 'MOVE_BACK');
  const moveBackLabel =
    moveBack && t('menu.moveBackTo', { stage: tStages(moveBack.to) });
  const canReject = application.canReject;
  const canWithdraw = application.canWithdraw;
  const ownAccept = accept?.onBehalf === false;
  const ownDecline = decline?.onBehalf === false;
  const primary =
    hasInterviewButtons(application) ||
    Boolean(start ?? submit ?? schedule) ||
    ownAccept ||
    ownDecline;
  const desktop: PipelineMenuItem[] = [
    ...interviewMenuItems(application),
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
    if (
      item === 'changeScreening' ||
      item === 'changeTime' ||
      item === 'noShowCandidate' ||
      item === 'noShowTl'
    )
      return onPipeline({ kind: item, onBehalf: false });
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
      {schedule && (
        <Button
          data-card-action="schedule"
          type="button"
          className={cn('h-11', className)}
          onClick={open('schedule')}
        >
          {t('actions.schedule')}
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
      <InterviewButtons
        application={application}
        className={className}
        onOpen={(kind) => onPipeline({ kind, onBehalf: false })}
      />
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
  const actionRow =
    primary ||
    Boolean(undoAction) ||
    Boolean(application.blocked?.length) ||
    canReject ||
    canWithdraw ||
    phone.length > 0;
  const screening = (application.screening?.summary ||
    application.screening?.notes) && (
    <LazyPart
      initial={Screening}
      create={createScreening}
      fallback={<span aria-hidden="true" className="block h-15" />}
    >
      {(Part) => <Part screening={application.screening} />}
    </LazyPart>
  );
  const interview = application.interview && (
    <LazyPart
      initial={Interview}
      create={createInterview}
      fallback={<span aria-hidden="true" className="block h-11" />}
    >
      {(Part) => (
        <Part
          application={application}
          onReject={() => onClose('reject', UNRESPONSIVE)}
        />
      )}
    </LazyPart>
  );
  const undoPanel = application.stage === 'REJECTED' && undoAction;
  const blocked = application.blocked && application.blocked.length > 0 && (
    <LazyPart
      initial={Blocked}
      create={createBlocked}
      fallback={<span aria-hidden="true" className="inline-block h-11 w-40" />}
    >
      {(Part) => (
        <Part
          application={application}
          canSetTeamLead={granted('vacancy.team_lead.set')}
        />
      )}
    </LazyPart>
  );
  const panelProps = {
    role: 'group',
    'data-pipeline-status': '',
    tabIndex: -1,
    className: cn(
      PANEL,
      'focus-visible:ring-ring outline-none focus-visible:ring-2',
    ),
  } as const;
  if (application.stage === 'POLYGRAPH')
    return (
      <div {...panelProps} aria-labelledby={statusId}>
        <LazyPart
          initial={Late}
          create={createLate}
          fallback={<span aria-hidden="true" className="block h-24" />}
        >
          {(Part) => (
            <Part
              application={application}
              statusId={statusId}
              screening={screening}
              interview={interview}
              blocked={blocked}
              menu={
                moveBackLabel && (
                  <LazyPart initial={Menu} create={createMenu}>
                    {(MenuPart) => (
                      <MenuPart
                        desktop={['moveBack']}
                        phone={['moveBack']}
                        label={t('actions.more')}
                        title={t('actions.moreTitle')}
                        moveBackLabel={moveBackLabel}
                        onSelect={select}
                      />
                    )}
                  </LazyPart>
                )
              }
              onClose={onClose}
            />
          )}
        </LazyPart>
      </div>
    );
  if (!PIPELINE_STAGES.includes(application.stage) && !undoPanel)
    return (
      <>
        {(screening || blocked || interview) && (
          <div data-card-panel="" className={PANEL}>
            {interview}
            {screening}
            {blocked && <div className="flex">{blocked}</div>}
          </div>
        )}
        <CandidateCloseActions
          canReject={canReject}
          canWithdraw={canWithdraw}
          onSelect={onClose}
        />
      </>
    );
  return (
    <div {...panelProps} aria-labelledby={statusId}>
      <Status
        id={statusId}
        application={application}
        viewerIsTeamLead={viewerIsTeamLead}
      />
      {interview}
      {screening}
      {actionRow && (
        <div className="flex flex-wrap items-center gap-2">
          <div className={cn('contents', primary && 'max-md:hidden')}>
            {primaryButtons()}
          </div>
          {blocked}
          <div className={cn('contents', primary && 'max-md:hidden')}>
            <CandidateCloseActions
              canReject={canReject}
              canWithdraw={canWithdraw}
              onSelect={onClose}
            />
          </div>
          {undoAction?.undoWindow === '5S' && (
            <LazyPart initial={QuickUndo} create={createUndo}>
              {(Part) => (
                <Part candidateId={candidateId} application={application} />
              )}
            </LazyPart>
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
            <LazyPart
              initial={Menu}
              create={createMenu}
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
              {(Part) => (
                <Part
                  desktop={desktop}
                  phone={phone}
                  label={t('actions.more')}
                  title={t('actions.moreTitle')}
                  moveBackLabel={moveBackLabel || undefined}
                  onSelect={select}
                />
              )}
            </LazyPart>
          )}
        </div>
      )}
      {primary && (
        <StickyActionBar label={t('actions.moreTitle')}>
          {primaryButtons()}
        </StickyActionBar>
      )}
    </div>
  );
}

const CANCELLABLE: readonly Application['stage'][] = [
  'NEW',
  'IN_WORK',
  'SUBMITTED_TO_TL',
  'REJECTED',
  'WITHDRAWN',
];

export function CandidatePipelinePanel({
  telegram,
  ...props
}: Parameters<typeof PipelineActions>[0] & {
  telegram?: string | null | undefined;
}) {
  const { application } = props;
  return (
    <>
      <PipelineActions {...props} />
      {application.canManageInterview &&
        CANCELLABLE.includes(application.stage) && (
          <LazyPart initial={Notice} create={createNotice}>
            {(Part) => (
              <Part applicationId={application.id} telegram={telegram} />
            )}
          </LazyPart>
        )}
    </>
  );
}
