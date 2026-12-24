import {
  AlarmClock,
  CalendarClock,
  CalendarPlus,
  CalendarX,
  CircleCheck,
  CircleX,
  ClipboardCheck,
  Clock,
  Mail,
  Phone,
  Send,
  UserCheck,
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
} as const;

const INTERVIEW_ICON = {
  SCHEDULE_INTERVIEW: CalendarPlus,
  ANSWER_RESCHEDULE: CalendarClock,
  MARK_ATTENDANCE: UserCheck,
  REAPPOINT: CalendarX,
  SEND_INVITE: Mail,
  ENTER_RESULT: ClipboardCheck,
  CONFIRM_TIME: CalendarClock,
  REVIEW_TIME: CalendarClock,
  REPEAT_RESCHEDULE: AlarmClock,
} as const;

const DATED_KINDS = [
  'TL_DECISION',
  'TL_RECORDED',
  'START_SCREENING',
  'HAND_OVER',
  'TL_SILENT',
] as const;
const isDated = (
  kind: TaskItem['kind'],
): kind is (typeof DATED_KINDS)[number] =>
  (DATED_KINDS as readonly string[]).includes(kind);

function look(item: TaskItem): { icon: LucideIcon; tint: string } {
  switch (item.kind) {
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
    case 'TL_SILENT':
      return { icon: AlarmClock, tint: TINT.rejected };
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
  const vacancyId = useId();
  const { icon: Icon, tint } = look(item);
  const candidate = item.candidateName ?? t('noName');
  const pair = t('pair', { candidate, vacancy: item.vacancyTitle });
  const date =
    item.at === null || !isDated(item.kind)
      ? null
      : t(`date.${item.kind}`, {
          date: format.dateTime(new Date(item.at), DATE_ONLY),
        });
  const overdue =
    item.kind === 'TL_SILENT' || (item.kind === 'TL_DECISION' && item.overdue);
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
      default:
        return null;
    }
  })();
  return (
    <li>
      <Link
        href={`/candidates/${item.candidateId}?app=${item.applicationId}`}
        className="hover:bg-surface-muted focus-visible:outline-ring flex min-h-14 items-center gap-3 px-4 py-3 transition-colors duration-120 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid"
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
          <span className="text-muted-foreground truncate text-xs" title={pair}>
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
          )}
        >
          {overdue && <Clock className="size-3.5" aria-hidden="true" />}
          {item.kind === 'TL_DECISION' && item.overdue ? t('overdue') : date}
        </span>
      </Link>
      {item.kind === 'TL_DECISION' && (
        <div className="flex gap-2 px-4 pb-3 md:hidden">
          <span id={vacancyId} hidden>
            {item.vacancyTitle}
          </span>
          {(['decline', 'accept'] as const).map((kind) => (
            <Button
              key={kind}
              variant={kind === 'accept' ? 'default' : 'destructive-soft'}
              className="h-11 flex-1"
              aria-label={t(`decide.${kind}Label`, { name: candidate })}
              aria-describedby={vacancyId}
              aria-disabled={deciding || undefined}
              onClick={(event) => {
                if (!deciding) onDecide(item, kind, event.currentTarget);
              }}
            >
              {t(`decide.${kind}`)}
            </Button>
          ))}
        </div>
      )}
    </li>
  );
}
