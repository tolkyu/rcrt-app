'use client';

import {
  Calendar,
  CalendarX,
  Clock,
  FileText,
  LoaderCircle,
} from 'lucide-react';
import Link from 'next/link';
import { useFormatter, useNow, useTranslations } from 'next-intl';
import {
  createContext,
  memo,
  useContext,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { useProbationLeftText } from '@/components/probation/probation-summary';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  cardDecisions,
  cardInterviewButtons,
  formatBoardVacancyNumber,
  isDecisionCard,
} from '@/lib/application-board';
import { ATTENDANCE_DUE_HOURS } from '@/lib/interview-options';
import type { BoardCard } from '@/lib/schemas/application-board';
import { cn } from '@/lib/utils';
import BoardCardMenu from './board-card-menu';
import type { BoardActionKind, OpenBoardAction } from './board-types';

const spinner = (
  <LoaderCircle
    aria-hidden="true"
    className="animate-spin motion-reduce:animate-none"
  />
);

const NAME_CLASS =
  'text-foreground line-clamp-2 min-w-0 text-sm leading-5 font-medium [overflow-wrap:anywhere]';

const subStateKey = (card: BoardCard) => {
  if (card.stage === 'NEW') return 'new';
  if (card.stage === 'IN_WORK') return 'inWork';
  if (card.stage !== 'SUBMITTED_TO_TL') return null;
  if (card.tlDecision === 'ACCEPTED') return 'accepted';
  return isDecisionCard(card) ? 'pendingOwn' : 'pending';
};

const INTERVIEW_TONE = {
  planned: 'text-foreground',
  overdue: 'text-error font-medium',
  waiting:
    'bg-warning-subtle text-warning-text rounded-full px-2 py-0.5 font-medium',
} as const;

const BoardClock = createContext<Date | null>(null);

export function BoardClockProvider({ children }: { children: ReactNode }) {
  const now = useNow({ updateInterval: 60_000 });
  return <BoardClock value={now}>{children}</BoardClock>;
}

function useStageSchedule(card: BoardCard) {
  const t = useTranslations('applications.pipeline');
  const tPolygraph = useTranslations('applications.polygraph');
  const tOffer = useTranslations('applications.offer.board');
  const format = useFormatter();
  const loadedAt = useNow();
  const now = useContext(BoardClock) ?? loadedAt;
  const shortTime = (value: string) =>
    format.dateTime(new Date(value), {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  if (card.stage === 'OFFER' && card.offerState)
    return {
      icon: FileText,
      text: tOffer(card.offerState.state),
      tone: INTERVIEW_TONE.planned,
    };
  const polygraph = card.stage === 'POLYGRAPH' ? card.polygraph : null;
  if (polygraph) {
    const { state, scheduledAt } = polygraph;
    if (state === 'DECIDED') return null;
    if (state === 'SCHEDULED' && scheduledAt)
      return {
        icon: Calendar,
        text: shortTime(scheduledAt),
        tone: INTERVIEW_TONE.planned,
      };
    return {
      icon: state === 'NEEDS_NEW_TIME' ? CalendarX : Clock,
      text:
        state === 'AWAITING_REVIEW'
          ? tPolygraph('boardAwaitingReview')
          : tPolygraph(`states.${state}`),
      tone:
        state === 'NEEDS_NEW_TIME' || state === 'RETURNED'
          ? INTERVIEW_TONE.waiting
          : INTERVIEW_TONE.planned,
    };
  }
  const interview = card.stage === 'TL_INTERVIEW' ? card.interview : null;
  if (!interview) return null;
  if (interview.status.startsWith('NO_SHOW'))
    return {
      icon: CalendarX,
      text: t('interview.needsNewTime'),
      tone: INTERVIEW_TONE.waiting,
    };
  if (interview.reschedule)
    return {
      icon: Clock,
      text: t('interview.pendingReschedule'),
      tone: INTERVIEW_TONE.waiting,
    };
  if (interview.status !== 'SCHEDULED') return null;
  const at = shortTime(interview.scheduledAt);
  const overdue =
    Date.parse(interview.scheduledAt) + ATTENDANCE_DUE_HOURS * 3_600_000 <=
    now.getTime();
  return overdue
    ? {
        icon: Clock,
        text: `${at} · ${t('status.overdue')}`,
        tone: INTERVIEW_TONE.overdue,
      }
    : { icon: Calendar, text: at, tone: INTERVIEW_TONE.planned };
}

function ScheduleLine({
  state,
}: {
  state: NonNullable<ReturnType<typeof useStageSchedule>>;
}) {
  const Icon = state.icon;
  return (
    <span
      data-board-interview
      className={cn(
        'inline-flex max-w-full items-center gap-1 self-start text-xs',
        state.tone,
      )}
    >
      <Icon aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="truncate">{state.text}</span>
    </span>
  );
}

function useProbationChip({ probation }: BoardCard) {
  const t = useTranslations('candidates.board.card');
  const leftText = useProbationLeftText();
  if (!probation) return null;
  const overdue = probation.phase === 'OVERDUE';
  return {
    overdue,
    text: overdue
      ? t('probationOverdue')
      : probation.phase === 'LAST_DAY'
        ? t('probationLastDay')
        : t('probation', { n: probation.daysLeft }),
    spoken: leftText(probation),
  };
}

function ProbationChip({
  chip,
}: {
  chip: NonNullable<ReturnType<typeof useProbationChip>>;
}) {
  return (
    <span
      data-board-probation
      className={cn(
        'max-w-full self-start rounded-sm px-2 py-0.5 text-xs font-medium tabular-nums',
        chip.overdue
          ? 'bg-destructive-subtle text-destructive-text'
          : 'bg-stage-probation-bg text-stage-probation-fg',
      )}
    >
      <span aria-hidden="true">{chip.text}</span>
      <span className="sr-only">{chip.spoken}</span>
    </span>
  );
}

function openMenu(root: HTMLElement) {
  const trigger = [
    ...root.querySelectorAll<HTMLElement>('[data-slot="row-actions-trigger"]'),
  ].find((item) => item.checkVisibility());
  if (!trigger) return;
  trigger.focus();
  if (trigger.getAttribute('aria-haspopup') === 'dialog') trigger.click();
  else
    trigger.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
}

export function BoardCardBody({
  card,
  days,
  title,
}: {
  card: BoardCard;
  days: number;
  title?: ReactNode;
}) {
  const t = useTranslations('candidates.board.card');
  const tState = useTranslations('applications.pipeline.status');
  const name = card.candidate.fullName ?? t('unnamed');
  const subState = subStateKey(card);
  const schedule = useStageSchedule(card);
  const probation = useProbationChip(card);
  const vacancy = t('vacancy', {
    number: formatBoardVacancyNumber(card.vacancy.number),
    title: card.vacancy.title,
  });
  const vacancyLine = card.teamLeadName
    ? t('teamLead', { vacancy, teamLead: card.teamLeadName })
    : vacancy;
  const stateLine =
    card.stage === 'IN_WORK' && card.screeningAt
      ? t('screening', { at: new Date(card.screeningAt) })
      : subState
        ? tState(subState)
        : null;
  return (
    <>
      <span className="flex items-start gap-2 pr-10">
        <Avatar name={name} className="size-8 text-xs" />
        {title ?? <span className={NAME_CLASS}>{name}</span>}
      </span>
      <span
        title={vacancyLine}
        className="text-muted-foreground line-clamp-2 text-xs [overflow-wrap:anywhere]"
      >
        {vacancyLine}
      </span>
      {stateLine && (
        <span className="text-foreground block truncate text-xs">
          {stateLine}
        </span>
      )}
      {schedule && <ScheduleLine state={schedule} />}
      {probation && <ProbationChip chip={probation} />}
      <span className="text-muted-foreground flex items-center gap-2 text-xs">
        <Avatar
          name={card.owner.fullName}
          title={t('owner', { name: card.owner.fullName })}
          className="size-5 text-[10px]"
        />
        <span>{days > 0 ? t('inStageDays', { days }) : t('justNow')}</span>
      </span>
    </>
  );
}

export const BoardCardView = memo(function BoardCardView({
  card,
  stageLabel,
  days,
  dragging,
  busy,
  onOpen,
}: {
  card: BoardCard;
  stageLabel: string;
  days: number;
  dragging: boolean;
  busy: BoardActionKind | null;
  onOpen: OpenBoardAction;
}) {
  const t = useTranslations('candidates.board.card');
  const tState = useTranslations('applications.pipeline.status');
  const tActions = useTranslations('applications.pipeline.actions');
  const tInterview = useTranslations('applications.pipeline.interview');
  const schedule = useStageSchedule(card);
  const probation = useProbationChip(card);
  const interviewButtons = cardInterviewButtons(card);
  const name = card.candidate.fullName ?? t('unnamed');
  const subState = subStateKey(card);
  const decisions = cardDecisions(card);
  const vacancy = t('vacancy', {
    number: formatBoardVacancyNumber(card.vacancy.number),
    title: card.vacancy.title,
  });
  const onKeyDown = (event: KeyboardEvent<HTMLAnchorElement>) => {
    const item = event.currentTarget.closest('li');
    if (
      item &&
      event.key.toLowerCase() === 'm' &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      event.preventDefault();
      openMenu(item);
    }
  };
  return (
    <li
      data-board-card={card.id}
      data-dragging={dragging || undefined}
      className={cn(
        'border-border bg-surface has-[[data-board-link]:hover]:bg-surface-muted relative z-0 flex min-h-24 flex-col rounded-xl border',
        dragging && 'opacity-50',
      )}
    >
      <span className="flex min-w-0 flex-1 flex-col gap-1.5 p-3">
        <BoardCardBody
          card={card}
          days={days}
          title={
            <Link
              prefetch={false}
              href={`/candidates/${card.candidate.id}?app=${card.id}`}
              data-board-link
              draggable={false}
              onKeyDown={onKeyDown}
              title={`${name}\n${vacancy}`}
              aria-label={t('link', {
                name,
                vacancy,
                stage: stageLabel,
                state:
                  probation?.spoken ??
                  schedule?.text ??
                  (subState ? tState(subState) : stageLabel),
              })}
              className={cn(
                NAME_CLASS,
                'focus-visible:after:ring-ring outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2',
              )}
            >
              {name}
            </Link>
          }
        />
      </span>
      <span className="absolute top-2 right-2 z-10">
        <BoardCardMenu card={card} name={name} onOpen={onOpen} />
      </span>
      {decisions.length > 0 && (
        <span className="relative z-10 flex gap-2 px-3 pb-3">
          {decisions.includes('decline') && (
            <Button
              type="button"
              variant="destructive-soft"
              size="sm"
              className="flex-1 pointer-coarse:h-11"
              aria-disabled={busy !== null}
              onClick={() => onOpen({ kind: 'decline', card, ghost: false })}
            >
              {busy === 'decline' && spinner}
              {tActions('decline')}
            </Button>
          )}
          {decisions.includes('accept') && (
            <Button
              type="button"
              size="sm"
              className="flex-1 pointer-coarse:h-11"
              aria-disabled={busy !== null}
              onClick={() => onOpen({ kind: 'accept', card, ghost: false })}
            >
              {busy === 'accept' && spinner}
              {tActions('accept')}
            </Button>
          )}
        </span>
      )}
      {interviewButtons.length > 0 && (
        <span className="relative z-10 flex flex-wrap gap-2 px-3 pb-3">
          {interviewButtons.map((kind) => (
            <Button
              key={kind}
              type="button"
              variant={kind === 'notPass' ? 'destructive-soft' : 'default'}
              size="sm"
              className="flex-1 pointer-coarse:h-11"
              aria-disabled={busy !== null}
              onClick={() => onOpen({ kind, card, ghost: false })}
            >
              {busy === kind && spinner}
              {tInterview(kind === 'acceptCounter' ? 'confirmTime' : kind)}
            </Button>
          ))}
        </span>
      )}
    </li>
  );
});
