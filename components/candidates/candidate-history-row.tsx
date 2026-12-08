import { useTranslations } from 'next-intl';
import { Avatar } from '@/components/ui/avatar';
import {
  describeHistoryEvent,
  historyActorText,
} from '@/lib/candidate-history-text';
import type { CandidateHistoryEvent } from '@/lib/schemas/candidate-card';

export function CandidateHistoryRow({
  event,
}: {
  event: CandidateHistoryEvent;
}) {
  const t = useTranslations('candidates');
  const actorName = event.actor ? event.actor.fullName : t('history.system');
  return (
    <li
      data-event-id={event.id}
      data-event-type={event.type}
      tabIndex={-1}
      className="focus-visible:ring-ring flex min-w-0 items-start gap-3 py-3 outline-none focus-visible:ring-2"
    >
      <Avatar name={actorName} className="size-8 text-xs" />
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="text-foreground text-sm [overflow-wrap:anywhere]">
          {describeHistoryEvent(event, t)}
        </p>
        <p className="text-muted-foreground text-xs [overflow-wrap:anywhere]">
          {historyActorText(event.actor, t)}
        </p>
      </div>
      <time
        dateTime={event.occurredAt}
        className="text-muted-foreground shrink-0 text-xs tabular-nums"
      >
        {t('history.time', { at: new Date(event.occurredAt) })}
      </time>
    </li>
  );
}
