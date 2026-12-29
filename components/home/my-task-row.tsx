import {
  AlarmClock,
  ArrowRightLeft,
  AtSign,
  Banknote,
  CalendarCheck,
  CalendarClock,
  CalendarPlus,
  CalendarX,
  CircleAlert,
  CircleCheck,
  CircleX,
  ClipboardCheck,
  Clock,
  FilePlus,
  FileX,
  Hourglass,
  MailCheck,
  Phone,
  RotateCcw,
  Send,
  SendHorizontal,
  UserCheck,
  UserPlus,
  UserSearch,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { useId } from 'react';
import { Button } from '@/components/ui/button';
import { DATE_ONLY } from '@/lib/format';
import type { TaskItem } from '@/lib/schemas/tasks';
import { cn } from '@/lib/utils';
import type { DecisionKind, DecisionTask } from './task-decision';

const TINT = {
  new: 'bg-stage-new-bg text-stage-new-fg',
  inWork: 'bg-stage-in-work-bg text-stage-in-work-fg',
  submitted: 'bg-stage-submitted-bg text-stage-submitted-fg',
  rejected: 'bg-stage-rejected-bg text-stage-rejected-fg',
  interview: 'bg-stage-interview-bg text-stage-interview-fg',
  polygraph: 'bg-stage-polygraph-bg text-stage-polygraph-fg',
  offer: 'bg-stage-offer-bg text-stage-offer-fg',
  probation: 'bg-stage-probation-bg text-stage-probation-fg',
} as const;

const POLYGRAPH_ICON = {
  POLYGRAPH_ASSIGN: UserPlus,
  POLYGRAPH_SCHEDULE: CalendarPlus,
  POLYGRAPH_UPLOAD: ClipboardCheck,
  POLYGRAPH_RESCHEDULE: CalendarX,
  POLYGRAPH_REVIEW: UserCheck,
  POLYGRAPH_AFTER_FAIL: CircleX,
} as const;

const OFFER_ICON = {
  OFFER_CREATE: FilePlus,
  OFFER_SEND: SendHorizontal,
  OFFER_ANSWER: MailCheck,
  OFFER_RENEW: FileX,
} as const;

const INTERVIEW_ICON = {
  SCHEDULE_INTERVIEW: CalendarPlus,
  ANSWER_RESCHEDULE: CalendarClock,
  MARK_ATTENDANCE: UserCheck,
  REAPPOINT: CalendarX,
  ENTER_RESULT: ClipboardCheck,
  CONFIRM_TIME: CalendarClock,
  REVIEW_TIME: CalendarClock,
  REPEAT_RESCHEDULE: AlarmClock,
} as const;

const PROBATION_ICON = {
  PROBATION_FIRST_DAY: CalendarCheck,
  PROBATION_ENDING: Hourglass,
  PROBATION_OVERDUE: AlarmClock,
} as const;

const DECISIONS: Partial<Record<TaskItem['kind'], readonly DecisionKind[]>> = {
  TL_DECISION: ['decline', 'accept'],
  ENTER_RESULT: ['notPass', 'pass'],
  CONFIRM_TIME: ['acceptCounter'],
};
const isDecisionTask = (item: TaskItem): item is DecisionTask =>
  item.kind in DECISIONS;

const TIMED = {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
} as const;

const DATED_KINDS = [
  'TL_DECISION',
  'TL_RECORDED',
  'START_SCREENING',
  'HAND_OVER',
  'TL_SILENT',
  'PROBATION_ENDING',
  'VACANCY_REOPEN',
  'VACANCY_FILLED_CHECK',
  'BONUS_REQUEST',
] as const;
const isDated = (
  kind: TaskItem['kind'],
): kind is (typeof DATED_KINDS)[number] =>
  (DATED_KINDS as readonly string[]).includes(kind);

const hrefOf = (item: TaskItem) => {
  if (item.kind === 'BONUS_REQUEST') return '/settings/bonuses';
  if (item.kind === 'VACANCY_REOPEN') return `/vacancies/${item.vacancyId}`;
  const card = `/candidates/${item.candidateId}?app=${item.applicationId}`;
  if (item.kind === 'MENTION') return `${card}&tab=comments`;
  return Object.hasOwn(OFFER_ICON, item.kind) ? `${card}#offer` : card;
};

function look(item: TaskItem): { icon: LucideIcon; tint: string } {
  switch (item.kind) {
    case 'BONUS_REQUEST':
      return { icon: Banknote, tint: TINT.offer };
    case 'TL_DECISION':
      return { icon: UserCheck, tint: TINT.submitted };
    case 'TL_RECORDED':
      return {
        icon: item.outcome === 'ACCEPTED' ? CircleCheck : CircleX,
        tint: TINT.submitted,
      };
    case 'RESULT_RECORDED':
      return {
        icon: item.outcome === 'PASS' ? CircleCheck : CircleX,
        tint: TINT.interview,
      };
    case 'START_SCREENING':
      return { icon: Phone, tint: TINT.new };
    case 'HAND_OVER':
      return { icon: Send, tint: TINT.inWork };
    case 'CHOOSE_NEXT_TL':
      return { icon: ArrowRightLeft, tint: TINT.submitted };
    case 'TL_SILENT':
      return { icon: AlarmClock, tint: TINT.rejected };
    case 'MENTION':
      return { icon: AtSign, tint: TINT.submitted };
    case 'OFFER_ACCEPTED_ELSEWHERE':
      return { icon: CircleAlert, tint: TINT.offer };
    case 'OFFER_CREATE':
    case 'OFFER_SEND':
    case 'OFFER_ANSWER':
    case 'OFFER_RENEW':
      return { icon: OFFER_ICON[item.kind], tint: TINT.offer };
    case 'PROBATION_FIRST_DAY':
    case 'PROBATION_ENDING':
    case 'PROBATION_OVERDUE':
      return { icon: PROBATION_ICON[item.kind], tint: TINT.probation };
    case 'VACANCY_REOPEN':
      return { icon: RotateCcw, tint: TINT.probation };
    case 'VACANCY_FILLED_CHECK':
      return { icon: UserSearch, tint: TINT.offer };
    case 'POLYGRAPH_ASSIGN':
    case 'POLYGRAPH_SCHEDULE':
    case 'POLYGRAPH_UPLOAD':
    case 'POLYGRAPH_RESCHEDULE':
    case 'POLYGRAPH_REVIEW':
    case 'POLYGRAPH_AFTER_FAIL':
      return { icon: POLYGRAPH_ICON[item.kind], tint: TINT.polygraph };
    default:
      return { icon: INTERVIEW_ICON[item.kind], tint: TINT.interview };
  }
}

export function MyTaskRow({
  item,
  deciding,
  onDecide,
}: {
  item: TaskItem;
  deciding: boolean;
  onDecide: (
    item: DecisionTask,
    kind: DecisionKind,
    opener: HTMLElement,
  ) => void;
}) {
  const t = useTranslations('dashboard.tasks');
  const format = useFormatter();
  const tInterview = useTranslations('applications.pipeline.interview');
  const pairId = useId();
  const vacancyId = useId();
  const { icon: Icon, tint } = look(item);
  const candidate =
    item.kind === 'BONUS_REQUEST'
      ? item.targetName
      : (item.candidateName ?? t('noName'));
  const vacancyTitle =
    item.kind === 'BONUS_REQUEST' ? item.requestedByName : item.vacancyTitle;
  const pair = t('pair', { candidate, vacancy: vacancyTitle });
  const date =
    item.at === null || !isDated(item.kind)
      ? null
      : t(`date.${item.kind}`, {
          date: format.dateTime(new Date(item.at), DATE_ONLY),
        });
  const late = 'overdue' in item && item.overdue;
  const overdue = item.kind === 'TL_SILENT' || late;
  const title =
    item.kind === 'TL_SILENT' && item.teamLeadName
      ? t('silentNamed', { name: item.teamLeadName })
      : t(`kind.${item.kind}`);
  const detail = (() => {
    switch (item.kind) {
      case 'TL_RECORDED':
        return item.actorName
          ? t('recorded', { outcome: item.outcome, actor: item.actorName })
          : t('recordedAnonymous', { outcome: item.outcome });
      case 'RESULT_RECORDED':
        return item.actorName
          ? t('resultRecorded', {
              outcome: item.outcome,
              actor: item.actorName,
            })
          : t('resultRecordedAnonymous', { outcome: item.outcome });
      case 'TL_DECISION':
        return item.recruiterName
          ? t('recruiter', { name: item.recruiterName })
          : null;
      case 'HAND_OVER':
        return item.meetMissing ? t('noMeet') : null;
      case 'PROBATION_FIRST_DAY':
        return t('probationPlanned', {
          date: format.dateTime(new Date(item.at), DATE_ONLY),
        });
      case 'PROBATION_ENDING':
        return item.daysLeft === 0
          ? t('probationLastDay')
          : t('probationDaysLeft', { n: item.daysLeft });
      case 'PROBATION_OVERDUE':
        return t('date.PROBATION_ENDING', {
          date: format.dateTime(new Date(item.at), DATE_ONLY),
        });
      case 'ANSWER_RESCHEDULE':
      case 'MARK_ATTENDANCE':
      case 'ENTER_RESULT':
      case 'CONFIRM_TIME':
      case 'REVIEW_TIME':
      case 'REPEAT_RESCHEDULE':
      case 'POLYGRAPH_UPLOAD':
      case 'POLYGRAPH_RESCHEDULE':
      case 'POLYGRAPH_REVIEW':
      case 'POLYGRAPH_AFTER_FAIL':
        return format.dateTime(new Date(item.at), TIMED);
      case 'REAPPOINT':
        return tInterview(
          item.noShowBy === 'TL' ? 'noShowTl' : 'noShowCandidate',
        );
      default:
        return null;
    }
  })();
  return (
    <li>
      <Link
        href={hrefOf(item)}
        className="hover:bg-surface-muted focus-visible:outline-ring flex min-h-14 flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-3 transition-colors duration-120 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid"
      >
        <span
          className={cn(
            'flex size-9 shrink-0 items-center justify-center rounded-full',
            tint,
          )}
        >
          <Icon className="size-4" aria-hidden="true" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-foreground text-sm font-medium [overflow-wrap:anywhere]">
            {title}
          </span>
          <span
            id={pairId}
            className="text-muted-foreground truncate text-xs"
            title={pair}
          >
            {pair}
          </span>
          {item.kind === 'TL_DECISION' && item.recruiterSummary && (
            <span className="text-muted-foreground line-clamp-2 text-xs md:hidden">
              {item.recruiterSummary}
            </span>
          )}
          {detail && (
            <span
              className={cn(
                'truncate text-xs',
                item.kind === 'HAND_OVER' && item.meetMissing
                  ? 'text-warning-text'
                  : 'text-muted-foreground',
              )}
            >
              {detail}
            </span>
          )}
        </span>
        <span
          className={cn(
            'flex shrink-0 items-center gap-1 text-xs',
            overdue ? 'text-error font-medium' : 'text-muted-foreground',
            (late || date !== null) && 'max-md:basis-full max-md:pl-12',
          )}
        >
          {overdue && <Clock className="size-3.5" aria-hidden="true" />}
          {late ? t('overdue') : date}
        </span>
      </Link>
      {isDecisionTask(item) && (
        <div className="flex gap-2 px-4 pb-3 md:hidden">
          <span id={vacancyId} hidden>
            {vacancyTitle}
          </span>
          {DECISIONS[item.kind]!.map((kind) => (
            <Button
              key={kind}
              variant={
                kind === 'decline' || kind === 'notPass'
                  ? 'destructive-soft'
                  : 'default'
              }
              className="h-11 flex-1"
              aria-label={
                kind === 'accept' || kind === 'decline'
                  ? t(`decide.${kind}Label`, { name: candidate })
                  : undefined
              }
              aria-describedby={
                kind === 'accept' || kind === 'decline' ? vacancyId : pairId
              }
              aria-disabled={deciding || undefined}
              onClick={(event) => {
                if (!deciding) onDecide(item, kind, event.currentTarget);
              }}
            >
              {kind === 'accept' || kind === 'decline'
                ? t(`decide.${kind}`)
                : tInterview(kind === 'acceptCounter' ? 'confirmTime' : kind)}
            </Button>
          ))}
        </div>
      )}
    </li>
  );
}
