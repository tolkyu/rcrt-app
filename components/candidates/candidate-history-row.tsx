import { useTranslations } from 'next-intl';
import { HistoryRow } from '@/components/history/history-row';
import {
  describeHistoryEvent,
  historyEventDetails,
} from '@/lib/candidate-history-text';
import { historyActorText } from '@/lib/history-actor';
import type { CandidateHistoryEvent } from '@/lib/schemas/candidate-card';

export function CandidateHistoryRow({
  event,
}: {
  event: CandidateHistoryEvent;
}) {
  const t = useTranslations('candidates');
  return (
    <HistoryRow
      id={event.id}
      type={event.type}
      actorName={event.actor ? event.actor.fullName : t('history.system')}
      actorText={historyActorText(event.actor, t)}
      sentence={describeHistoryEvent(event, t)}
      occurredAt={event.occurredAt}
      time={t('history.time', { at: new Date(event.occurredAt) })}
    >
      {historyEventDetails(event, t).map((detail) => (
        <p
          key={detail}
          className="text-foreground text-sm [overflow-wrap:anywhere] whitespace-pre-line"
        >
          {detail}
        </p>
      ))}
    </HistoryRow>
  );
}
