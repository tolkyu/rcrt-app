import { useTranslations } from 'next-intl';
import { Skeleton } from '@/components/ui/skeleton';
import {
  VACANCY_PROBATION_DEFAULT,
  VACANCY_PROBATION_MIN,
  VACANCY_PROBATION_MAX,
} from '@/lib/vacancy-options';

export function VacancyConditionsPlaceholder({
  showProbation,
}: {
  showProbation: boolean;
}) {
  const t = useTranslations('vacancyForm');
  const field = (label: string) => (
    <div role="group" aria-label={label} className="flex min-w-0 flex-col">
      <span className="text-foreground mb-1.5 text-sm font-medium">
        {label}
      </span>
      <Skeleton className="h-11 w-full rounded-lg md:h-10" />
    </div>
  );
  return (
    <>
      <div className="grid items-start gap-6 md:grid-cols-2">
        {field(t('seniority.label'))}
        {field(t('workFormat.label'))}
      </div>
      <div className="grid items-start gap-6 md:grid-cols-2">
        {field(t('employmentType.label'))}
        {field(t('location.label'))}
      </div>
      <fieldset className="min-w-0">
        <legend className="text-foreground mb-1.5 text-sm font-medium">
          {t('salary.legend')}
        </legend>
        <div className="grid grid-cols-2 items-start gap-6 md:grid-cols-3">
          {field(t('salary.from'))}
          {field(t('salary.to'))}
          <div className="col-span-2 md:col-span-1">
            {field(t('salary.currency'))}
          </div>
        </div>
        <p className="text-muted-foreground mt-1.5 text-xs">
          {t('salary.hint')}
        </p>
      </fieldset>
      {showProbation ? (
        <div className="grid items-start gap-6 md:grid-cols-2">
          <div>
            {field(t('probation.label'))}
            <p className="text-muted-foreground mt-1.5 text-xs">
              {t('probation.hint', {
                min: VACANCY_PROBATION_MIN,
                max: VACANCY_PROBATION_MAX,
                standard: VACANCY_PROBATION_DEFAULT,
              })}
            </p>
          </div>
        </div>
      ) : (
        <p data-slot="form-note" className="text-muted-foreground text-xs">
          {t('probation.readOnly', { days: VACANCY_PROBATION_DEFAULT })}
        </p>
      )}
    </>
  );
}
