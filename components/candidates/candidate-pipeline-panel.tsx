'use client';

import { ApplicationBonusSection } from '@/components/bonus/application-bonus-section';
import { useQuery } from '@tanstack/react-query';
import { candidatePolygraphPlanningQuery } from '@/lib/queries/candidate-polygraph';
import { Link2Off, TriangleAlert } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { lazy, useId, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { StickyActionBar } from '@/components/ui/sticky-action-bar';
import type { CloseKind } from '@/lib/candidate-close';
import type { PipelineKind } from '@/lib/application-pipeline';
import {
  kyivDayAfter,
  onBehalfNoticeActive,
  UNDO_DAYS,
} from '@/lib/pipeline-dates';
import { DATE_ONLY, DAY_MONTH_TIME } from '@/lib/format';
import type { CandidateMessageChange } from '@/lib/candidate-message';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
import type { Me } from '@/lib/schemas/me';
import { cn } from '@/lib/utils';
import { offerPlaceholderClass } from '@/components/offer/offer-placeholder';
import { CandidateCloseActions } from './candidate-close-actions';
import { LazyPart } from './lazy-part';
import type { RoutingActions } from './candidate-pipeline-routing';
import {
  awaitsResult,
  hasInterviewBlock,
  hasInterviewButtons,
  repeatedNoShow,
  InterviewButtons,
  InterviewChip,
  interviewMenuItems,
  useInterviewStatusLine,
} from './candidate-pipeline-interview';
import type { PipelineMenuItem } from './candidate-pipeline-menu';
import type { PolygraphAccess } from './polygraph/candidate-polygraph';

const createMenu = () => lazy(() => import('./candidate-pipeline-menu'));
const createUndo = () => lazy(() => import('./candidate-pipeline-undo'));
const createBlocked = () => lazy(() => import('./candidate-pipeline-blocked'));
const createLate = () => lazy(() => import('./candidate-pipeline-late'));
const createNotice = () =>
  lazy(() => import('./candidate-cancellation-notice'));
const createScreening = () =>
  lazy(() => import('./candidate-pipeline-screening'));
const createMessage = () => lazy(() => import('./candidate-screening-message'));
const Menu = createMenu();
const QuickUndo = createUndo();
const Blocked = createBlocked();
const Screening = createScreening();
const createInterview = () =>
  lazy(() => import('./candidate-pipeline-interview-block'));
const Interview = createInterview();
const Late = createLate();
const Notice = createNotice();
const Message = createMessage();
const createRouting = () => lazy(() => import('./candidate-pipeline-routing'));
const Routing = createRouting();
const createPolygraph = () =>
  lazy(() => import('./polygraph/candidate-polygraph'));
const Polygraph = createPolygraph();
const createAssignPolygraph = () =>
  lazy(() => import('./polygraph/assign-hr-dialog'));
const AssignPolygraph = createAssignPolygraph();
const createSchedulePolygraph = () =>
  lazy(() => import('./polygraph/schedule-polygraph-dialog'));
const SchedulePolygraph = createSchedulePolygraph();
const createNoShowPolygraph = () =>
  lazy(() => import('./polygraph/no-show-polygraph-dialog'));
const NoShowPolygraph = createNoShowPolygraph();
const createPolygraphMessage = () =>
  lazy(() => import('./polygraph/candidate-polygraph-message'));
const PolygraphCancellationMessage = createPolygraphMessage();

const createOfferCancellationMessage = () =>
  lazy(() => import('@/components/offer/offer-cancellation-message'));
const OfferCancellationMessage = createOfferCancellationMessage();

const createOfferBlock = () =>
  lazy(() => import('@/components/offer/candidate-offer'));
const OfferBlock = createOfferBlock();

const createProbationBlock = () =>
  lazy(() => import('@/components/probation/candidate-probation'));
const ProbationBlock = createProbationBlock();

type Application = CandidateCard['applications'][number];

const hasProbationBlock = ({ stage, offerState }: Application) =>
  stage === 'PROBATION' ||
  stage === 'PROBATION_PASSED' ||
  stage === 'PROBATION_FAILED' ||
  ((stage === 'OFFER' || stage === 'REJECTED') &&
    offerState?.state === 'ACCEPTED');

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
  children,
}: {
  application: Application;
  viewerIsTeamLead: boolean;
  id: string;
  children?: ReactNode;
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
      {children}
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
  telegram,
  messageOpen,
  messageChange = 'invite',
  onMessageToggle,
  onPipeline,
  onClose,
  onReactivate,
  routing,
  onAssignPolygraph,
  onSchedulePolygraph,
  reschedulePolygraph,
  onPolygraphNoShow,
}: {
  onPolygraphNoShow?: (() => void) | undefined;
  onAssignPolygraph?: (() => void) | undefined;
  onSchedulePolygraph?: (() => void) | undefined;
  reschedulePolygraph?: boolean;
  routing: RoutingActions;
  onReactivate: () => void;
  candidateId: string;
  application: Application;
  grants: Me['grants'];
  telegram?: string | null;
  messageOpen: boolean;
  messageChange?: CandidateMessageChange | undefined;
  onMessageToggle: () => void;
  onPipeline: (open: PipelineOpen) => void;
  onClose: (kind: CloseKind, reasonCode?: string) => void;
}) {
  const t = useTranslations('applications.pipeline');
  const tStages = useTranslations('candidates.stages');
  const tReactivate = useTranslations('applications.reactivate');
  const tError = useTranslations('applications.pipeline.error');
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
  const canReject = application.canReject && !repeatedNoShow(application);
  const folded = awaitsResult(application);
  const canWithdraw = application.canWithdraw;
  const ownAccept = accept?.onBehalf === false;
  const ownDecline = decline?.onBehalf === false;
  const primary =
    hasInterviewButtons(application) ||
    Boolean(start ?? submit ?? schedule) ||
    ownAccept ||
    ownDecline;
  const forced: PipelineMenuItem[] = application.forceTargets?.length
    ? ['forceMove']
    : [];
  const ordinary: PipelineMenuItem[] = [
    ...interviewMenuItems(application),
    ...(accept?.onBehalf ? (['onBehalfAccept'] as const) : []),
    ...(decline?.onBehalf ? (['onBehalfDecline'] as const) : []),
    ...(moveBack ? (['moveBack'] as const) : []),
    ...(folded && canReject ? (['reject'] as const) : []),
    ...(folded && canWithdraw ? (['withdraw'] as const) : []),
  ];
  const desktop: PipelineMenuItem[] = [...ordinary, ...forced];
  const phone: PipelineMenuItem[] = [
    ...ordinary,
    ...(!folded && primary && canReject ? (['reject'] as const) : []),
    ...(!folded && primary && canWithdraw ? (['withdraw'] as const) : []),
    ...forced,
  ];
  const select = (item: PipelineMenuItem) => {
    if (item === 'schedulePolygraph' || item === 'reschedulePolygraph')
      return onSchedulePolygraph?.();
    if (item === 'assignPolygraph') return onAssignPolygraph?.();
    if (item === 'noShowPolygraph') return onPolygraphNoShow?.();
    if (item === 'reject' || item === 'withdraw') return onClose(item);
    if (item === 'forceMove')
      return onPipeline({ kind: item, onBehalf: false });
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
  const reactivate = application.canReactivate && (
    <Button
      data-card-action="reactivate"
      type="button"
      variant="outline"
      className="h-11 max-md:w-full"
      onClick={onReactivate}
    >
      {tReactivate('title')}
    </Button>
  );
  const actionRow =
    primary ||
    Boolean(undoAction) ||
    application.canReactivate ||
    Boolean(application.blocked?.length) ||
    (!folded && (canReject || canWithdraw)) ||
    phone.length > 0;
  const emptyOnPhone =
    primary &&
    !application.blocked?.length &&
    !undoAction &&
    phone.length === 0;
  const screening = (application.screening?.summary ||
    application.screening?.notes) && (
    <LazyPart
      initial={Screening}
      create={createScreening}
      fallback={<span aria-hidden="true" className="block h-11 md:h-15" />}
    >
      {(Part) => <Part screening={application.screening} />}
    </LazyPart>
  );
  const { chain: names, passedOn } = application;
  const chain = names && (
    <LazyPart
      initial={Routing}
      create={createRouting}
      fallback={<span aria-hidden="true" className="block h-10 md:h-5" />}
    >
      {(Part) => <Part chain={names} />}
    </LazyPart>
  );
  const offer = application.offer && (
    <LazyPart
      initial={Routing}
      create={createRouting}
      fallback={<span aria-hidden="true" className="block h-24" />}
    >
      {(Part) => (
        <Part
          candidateId={candidateId}
          application={application}
          actions={routing}
        />
      )}
    </LazyPart>
  );
  const scheduled = application.interview;
  const interview = hasInterviewBlock(application) && (
    <LazyPart
      initial={Interview}
      create={createInterview}
      fallback={<span aria-hidden="true" className="block h-11" />}
    >
      {(Part) => (
        <Part
          application={application}
          onReject={() => onClose('reject', UNRESPONSIVE)}
        >
          {scheduled?.meetUrl && (
            <LazyPart initial={Message} create={createMessage}>
              {(MessagePart) => (
                <MessagePart
                  kind="TL_INTERVIEW"
                  change={messageChange}
                  startsAt={scheduled.scheduledAt}
                  durationMinutes={scheduled.durationMinutes}
                  meetUrl={scheduled.meetUrl}
                  canManageInterview={application.canManageInterview}
                  vacancyWarning={application.vacancyWarning}
                  telegram={telegram}
                  open={messageOpen}
                  onToggle={onMessageToggle}
                />
              )}
            </LazyPart>
          )}
        </Part>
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
  const lateMenu: PipelineMenuItem[] = [
    ...(onAssignPolygraph ? (['assignPolygraph'] as const) : []),
    ...(onSchedulePolygraph
      ? ([
          reschedulePolygraph ? 'reschedulePolygraph' : 'schedulePolygraph',
        ] as const)
      : []),
    ...(onPolygraphNoShow ? (['noShowPolygraph'] as const) : []),
    ...(moveBackLabel ? (['moveBack'] as const) : []),
    ...forced,
  ];
  const moveBackMenu = lateMenu.length > 0 && (
    <LazyPart initial={Menu} create={createMenu}>
      {(Part) => (
        <Part
          desktop={lateMenu}
          phone={lateMenu}
          label={t('actions.more')}
          title={t('actions.moreTitle')}
          moveBackLabel={moveBackLabel || undefined}
          onSelect={select}
        />
      )}
    </LazyPart>
  );
  if (application.stage === 'POLYGRAPH')
    return (
      <div {...panelProps} aria-labelledby={statusId}>
        {chain}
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
              menu={moveBackMenu}
              onClose={onClose}
            />
          )}
        </LazyPart>
      </div>
    );
  const closeActions = (
    <CandidateCloseActions
      canReject={canReject}
      canWithdraw={canWithdraw}
      onSelect={onClose}
    />
  );
  if (!PIPELINE_STAGES.includes(application.stage) && !undoPanel)
    return (
      <>
        {(chain ||
          passedOn ||
          offer ||
          screening ||
          blocked ||
          interview ||
          reactivate) && (
          <div data-card-panel="" className={PANEL}>
            {chain}
            {passedOn && (
              <p role="status" className="text-sm font-medium">
                {t('status.passedOn')}
              </p>
            )}
            {offer}
            {interview}
            {screening}
            {blocked && <div className="flex">{blocked}</div>}
            {reactivate && <div className="flex">{reactivate}</div>}
          </div>
        )}
        {moveBackMenu ? (
          <div
            data-pipeline-status=""
            tabIndex={-1}
            className="focus-visible:ring-ring flex flex-wrap items-center gap-2 rounded-lg outline-none focus-visible:ring-2"
          >
            {closeActions}
            {moveBackMenu}
          </div>
        ) : (
          closeActions
        )}
      </>
    );
  return (
    <div {...panelProps} aria-labelledby={statusId}>
      {application.stage === 'TL_INTERVIEW' && application.vacancyWarning && (
        <p
          role="note"
          className="bg-warning-subtle text-warning-text flex items-start gap-2 rounded-lg p-3 text-sm"
        >
          <TriangleAlert
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0"
          />
          {tError(
            application.vacancyWarning === 'ON_HOLD' ? 'onHold' : 'notOpen',
          )}
        </p>
      )}
      {chain}
      <Status
        id={statusId}
        application={application}
        viewerIsTeamLead={viewerIsTeamLead}
      >
        {application.screeningAt && application.screeningMeetUrl && (
          <LazyPart initial={Message} create={createMessage}>
            {(Part) => (
              <Part
                kind="SCREENING"
                change={messageChange}
                startsAt={application.screeningAt!}
                meetUrl={application.screeningMeetUrl!}
                canManageInterview={application.canManageInterview}
                vacancyWarning={application.vacancyWarning}
                telegram={telegram}
                open={messageOpen}
                onToggle={onMessageToggle}
              />
            )}
          </LazyPart>
        )}
      </Status>
      {offer}
      {interview}
      {screening}
      {actionRow && (
        <div
          className={cn(
            'flex flex-wrap items-center gap-2',
            emptyOnPhone && 'max-md:hidden',
          )}
        >
          <div className={cn('contents', primary && 'max-md:hidden')}>
            {primaryButtons()}
          </div>
          {blocked}
          <div className={cn('contents', primary && 'max-md:hidden')}>
            <CandidateCloseActions
              canReject={canReject && !folded}
              canWithdraw={canWithdraw && !folded}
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
          {reactivate}
          {phone.length > 0 && (
            <LazyPart
              initial={Menu}
              create={createMenu}
              fallback={
                <span
                  aria-hidden="true"
                  className={cn(
                    'inline-block h-11 w-11 md:w-52',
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
  'OFFER',
  'REJECTED',
  'WITHDRAWN',
];

export function CandidatePipelinePanel({
  telegram,
  access,
  candidateName,
  polygraphCancellation,
  offerCancellation,
  ...props
}: Parameters<typeof PipelineActions>[0] & {
  polygraphCancellation?: { scheduledAt: string } | undefined;
  offerCancellation?: { letterDate: string } | undefined;
  telegram?: string | null | undefined;
  access?: PolygraphAccess;
  candidateName?: string;
}) {
  const { application } = props;
  const t = useTranslations('applications.polygraph');
  const [assignOpen, setAssignOpen] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const statusAfterClose = useRef(false);
  const [scheduleOpen, setScheduleOpen] = useState<{
    applicationId: string;
    isCurrent: () => boolean;
  } | null>(null);
  const [assignStale, setAssignStale] = useState(false);
  const [noShowOpen, setNoShowOpen] = useState<{
    applicationId: string;
    opener: HTMLElement | null;
    isCurrent: () => boolean;
  } | null>(null);
  const polygraph = useQuery({
    ...candidatePolygraphPlanningQuery(props.candidateId, application.id),
    enabled: () => Boolean(application.polygraph && access?.enabled()),
    subscribed: access?.state.kind !== 'unavailable',
  });
  const canAssign = Boolean(
    application.polygraph &&
    !polygraph.isError &&
    access?.state.kind === 'readable' &&
    polygraph.data?.actions.includes('ASSIGN'),
  );
  const canSchedule = Boolean(
    application.polygraph &&
    !polygraph.isError &&
    access?.state.kind === 'readable' &&
    polygraph.data?.actions.includes('SCHEDULE') &&
    polygraph.data.schedule,
  );
  const openSchedule = () => {
    statusAfterClose.current = false;
    setAssignStale(false);
    if (access?.enabled())
      setScheduleOpen({ applicationId: application.id, ...access.capture() });
  };
  const canNoShow = Boolean(
    application.polygraph &&
    !polygraph.isError &&
    access?.state.kind === 'readable' &&
    polygraph.data?.actions.includes('NO_SHOW'),
  );
  const openNoShow = (opener: HTMLElement | null) => {
    statusAfterClose.current = false;
    setAssignStale(false);
    if (access?.enabled())
      setNoShowOpen({
        applicationId: application.id,
        opener,
        ...access.capture(),
      });
  };
  const focusStatus = () =>
    panel.current
      ?.querySelector<HTMLElement>('[data-polygraph-panel] [role=status]')
      ?.focus();
  const restoreFocus = (event: Event) => {
    event.preventDefault();
    if (statusAfterClose.current) {
      statusAfterClose.current = false;
      focusStatus();
      return;
    }
    const buttons =
      panel.current?.querySelectorAll<HTMLButtonElement>('button');
    const trigger = Array.from(buttons ?? []).find(
      (button) =>
        button.getAttribute('aria-haspopup') &&
        button.getClientRects().length > 0,
    );
    if (trigger) trigger.focus();
    else focusStatus();
  };
  return (
    <div ref={panel} className="contents">
      {props.grants.some((grant) => grant.permission === 'bonus.read') &&
        access && (
          <ApplicationBonusSection
            key={application.id}
            candidateId={props.candidateId}
            application={application}
            access={access}
          />
        )}
      <PipelineActions
        {...props}
        telegram={telegram}
        onSchedulePolygraph={canSchedule ? openSchedule : undefined}
        reschedulePolygraph={polygraph.data?.latest?.state === 'SCHEDULED'}
        onPolygraphNoShow={canNoShow ? () => openNoShow(null) : undefined}
        onAssignPolygraph={
          canAssign
            ? () => {
                statusAfterClose.current = false;
                setAssignStale(false);
                setAssignOpen(application.id);
              }
            : undefined
        }
      />
      {scheduleOpen?.applicationId === application.id &&
        scheduleOpen.isCurrent() &&
        canSchedule &&
        access &&
        polygraph.data?.schedule && (
          <LazyPart
            initial={SchedulePolygraph}
            create={createSchedulePolygraph}
          >
            {(Part) => (
              <Part
                key={application.id}
                candidateId={props.candidateId}
                applicationId={application.id}
                vacancyId={application.vacancy.id}
                candidateName={candidateName ?? t('title')}
                version={application.version}
                schedule={polygraph.data.schedule!}
                change={polygraph.data.latest?.state === 'SCHEDULED'}
                access={access}
                refreshing={polygraph.isFetching}
                onCloseAutoFocus={restoreFocus}
                onClose={() => setScheduleOpen(null)}
                onDone={() => {
                  statusAfterClose.current = true;
                  setScheduleOpen(null);
                  focusStatus();
                }}
                onStale={() => {
                  statusAfterClose.current = true;
                  setScheduleOpen(null);
                  setAssignStale(true);
                  focusStatus();
                }}
              />
            )}
          </LazyPart>
        )}
      {noShowOpen?.applicationId === application.id &&
        noShowOpen.isCurrent() &&
        access && (
          <LazyPart initial={NoShowPolygraph} create={createNoShowPolygraph}>
            {(Part) => (
              <Part
                key={application.id}
                candidateId={props.candidateId}
                applicationId={application.id}
                vacancyId={application.vacancy.id}
                candidateName={candidateName ?? t('title')}
                version={application.version}
                access={access}
                refreshing={polygraph.isFetching}
                onCloseAutoFocus={(event) => {
                  const { opener } = noShowOpen;
                  if (!statusAfterClose.current && opener?.isConnected) {
                    event.preventDefault();
                    opener.focus();
                  } else restoreFocus(event);
                }}
                onClose={() => setNoShowOpen(null)}
                onDone={() => {
                  statusAfterClose.current = true;
                  setNoShowOpen(null);
                  focusStatus();
                }}
                onStale={() => {
                  statusAfterClose.current = true;
                  setNoShowOpen(null);
                  setAssignStale(true);
                  focusStatus();
                }}
              />
            )}
          </LazyPart>
        )}
      {assignStale && (
        <p role="alert" className="text-error-text text-sm">
          {t('stale')}
        </p>
      )}
      {assignOpen === application.id && canAssign && access && (
        <LazyPart initial={AssignPolygraph} create={createAssignPolygraph}>
          {(Part) => (
            <Part
              key={application.id}
              candidateId={props.candidateId}
              applicationId={application.id}
              vacancyId={application.vacancy.id}
              candidateName={candidateName ?? t('title')}
              version={application.version}
              hrUserId={polygraph.data?.latest?.hrUserId ?? null}
              access={access}
              refreshing={polygraph.isFetching}
              onCloseAutoFocus={restoreFocus}
              onClose={() => setAssignOpen(null)}
              onDone={() => {
                statusAfterClose.current = true;
                setAssignOpen(null);
                focusStatus();
              }}
              onStale={() => {
                statusAfterClose.current = true;
                setAssignOpen(null);
                setAssignStale(true);
                focusStatus();
              }}
            />
          )}
        </LazyPart>
      )}
      {access && hasProbationBlock(application) && (
        <LazyPart
          key={`probation-${application.id}`}
          initial={ProbationBlock}
          create={createProbationBlock}
          fallback={<span aria-hidden="true" className="block h-32" />}
        >
          {(Part) => (
            <Part
              candidateId={props.candidateId}
              applicationId={application.id}
              vacancyId={application.vacancy.id}
              candidateName={candidateName ?? t('title')}
              stage={application.stage}
              access={access}
            />
          )}
        </LazyPart>
      )}
      {application.offerState && access && (
        <LazyPart
          key={`offer-${application.id}`}
          initial={OfferBlock}
          create={createOfferBlock}
          fallback={
            <span
              aria-hidden="true"
              className={offerPlaceholderClass(application.offerState.state)}
            />
          }
        >
          {(Part) => (
            <Part
              candidateId={props.candidateId}
              applicationId={application.id}
              vacancyId={application.vacancy.id}
              verticalId={application.verticalId ?? ''}
              candidateName={candidateName ?? t('title')}
              telegram={telegram}
              state={application.offerState!.state}
              grants={props.grants}
              access={access}
            />
          )}
        </LazyPart>
      )}
      {application.polygraph && access && (
        <LazyPart
          key={application.id}
          initial={Polygraph}
          create={createPolygraph}
          fallback={<span aria-hidden="true" className="block h-32" />}
        >
          {(Part) => (
            <Part
              candidateId={props.candidateId}
              applicationId={application.id}
              vacancyId={application.vacancy.id}
              candidateName={candidateName ?? t('title')}
              version={application.version}
              telegram={telegram}
              access={access}
              onSchedule={canSchedule ? openSchedule : undefined}
              onNoShow={canNoShow ? openNoShow : undefined}
              onClose={props.onClose}
            />
          )}
        </LazyPart>
      )}
      {polygraphCancellation && (
        <LazyPart
          initial={PolygraphCancellationMessage}
          create={createPolygraphMessage}
        >
          {(Part) => (
            <Part
              message={{
                kind: 'CANCELLED',
                scheduledAt: polygraphCancellation.scheduledAt,
              }}
              telegram={telegram}
            />
          )}
        </LazyPart>
      )}
      {offerCancellation && (
        <LazyPart
          initial={OfferCancellationMessage}
          create={createOfferCancellationMessage}
        >
          {(Part) => (
            <Part
              letterDate={offerCancellation.letterDate}
              telegram={telegram ?? null}
            />
          )}
        </LazyPart>
      )}
      {application.canManageInterview &&
        CANCELLABLE.includes(application.stage) && (
          <LazyPart initial={Notice} create={createNotice}>
            {(Part) => (
              <Part applicationId={application.id} telegram={telegram} />
            )}
          </LazyPart>
        )}
    </div>
  );
}
