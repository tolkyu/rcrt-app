'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { HistoryRow } from '@/components/history/history-row';
import type { VacancyHistoryEvent } from '@/lib/schemas/vacancy-history-page';
import { describeVacancyHistoryEvent } from '@/lib/vacancy-history-text';
import { formatVacancyMoney } from './money';

export function VacancyHistoryRow({ event }: { event: VacancyHistoryEvent }) {
  const t = useTranslations('vacancies');
  const stages = useTranslations('candidates.stages');
  const candidates = useTranslations('candidates');
  const { sentence, details } = describeVacancyHistoryEvent(event, {
    t,
    stages,
    candidates,
    money: formatVacancyMoney,
  });
  const { actor } = event;
  const actorName = actor?.fullName ?? t('history.system');
  const actorText = !actor
    ? t('history.system')
    : actor.isActive
      ? t('history.actorName', { name: actor.fullName })
      : t('history.actorWithStatus', {
          name: actor.fullName,
          status: t('inactive'),
        });
  const candidate = 'candidate' in event ? event.candidate : null;
  return (
    <HistoryRow
      id={event.id}
      type={event.type}
      actorName={actorName}
      actorText={actorText}
      sentence={sentence}
      occurredAt={event.occurredAt}
      time={t('history.time', { at: new Date(event.occurredAt) })}
    >
      {details.map((detail) => (
        <p
          key={detail}
          className="text-foreground text-sm [overflow-wrap:anywhere] whitespace-pre-line"
        >
          {detail}
        </p>
      ))}
      {candidate && (
        <Link
          href={`/candidates/${encodeURIComponent(candidate.id.toLowerCase())}?app=${encodeURIComponent(candidate.applicationId.toLowerCase())}`}
          prefetch={false}
          aria-label={t('history.candidateLink', { name: candidate.fullName })}
          className="text-primary focus-visible:ring-ring inline-flex min-h-11 max-w-full items-center rounded-sm text-sm font-medium [overflow-wrap:anywhere] underline-offset-4 outline-none hover:underline focus-visible:ring-2"
        >
          {candidate.fullName}
        </Link>
      )}
    </HistoryRow>
  );
}
