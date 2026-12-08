import { useTranslations } from 'next-intl';
import { formatVacancyMoney } from '@/components/vacancies/money';
import { selectApplication } from '@/lib/candidate-card-view';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
import { EmptyValue, OwnerName, SourceName, TagList } from './candidate-cells';

export function CandidateCardInfo({
  card,
  selectedApplicationId,
}: {
  card: CandidateCard;
  selectedApplicationId?: string | null;
}) {
  const t = useTranslations('candidates.card');
  const application = selectApplication(
    card.applications,
    selectedApplicationId,
  );
  return (
    <dl className="border-border bg-surface grid w-full min-w-0 grid-cols-1 gap-4 rounded-xl border p-4 sm:grid-cols-2 lg:grid-cols-5">
      <div className="min-w-0 space-y-1">
        <dt className="text-muted-foreground text-xs font-medium">
          {t('vacancy')}
        </dt>
        <dd className="text-foreground text-sm [overflow-wrap:anywhere]">
          {application
            ? t('applicationOption', {
                number: application.vacancy.number,
                title: application.vacancy.title,
              })
            : card.status === 'POOL'
              ? t('pool.empty')
              : t('noApplications')}
        </dd>
      </div>
      <div className="min-w-0 space-y-1">
        <dt className="text-muted-foreground text-xs font-medium">
          {t('source')}
        </dt>
        <dd className="text-foreground text-sm [overflow-wrap:anywhere]">
          <SourceName item={card} />
        </dd>
      </div>
      <div className="min-w-0 space-y-1">
        <dt className="text-muted-foreground text-xs font-medium">
          {t('owner')}
        </dt>
        <dd className="text-foreground text-sm [overflow-wrap:anywhere]">
          <OwnerName owner={card.owner} />
        </dd>
      </div>
      <div className="min-w-0 space-y-1">
        <dt className="text-muted-foreground text-xs font-medium">
          {t('salary')}
        </dt>
        <dd className="text-foreground text-sm [overflow-wrap:anywhere] tabular-nums">
          {card.expectedSalary ? (
            formatVacancyMoney(
              card.expectedSalary.amountMinor,
              card.expectedSalary.currency,
            )
          ) : (
            <EmptyValue hidden={t('emptyValue')} />
          )}
        </dd>
      </div>
      <div className="min-w-0 space-y-1">
        <dt className="text-muted-foreground text-xs font-medium">
          {t('tags')}
        </dt>
        <dd>
          <TagList tags={card.tags} />
        </dd>
      </div>
    </dl>
  );
}
