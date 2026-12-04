import { useTranslations } from 'next-intl';

/** Column head shared by the list and its skeleton, so the loading table has the same column minimums and head height. `menuColumn`: the last column also carries the draft menu, so it shows below `xl` too. */
export function VacanciesTableHead({
  menuColumn = false,
  showTeamLead = true,
}: {
  menuColumn?: boolean;
  showTeamLead?: boolean;
}) {
  const t = useTranslations('vacancies');
  return (
    <thead>
      <tr className="bg-surface-subtle border-border text-muted-foreground border-b text-left text-xs">
        <th
          scope="col"
          className="min-w-56 px-4 py-2.5 font-medium xl:max-2xl:min-w-48"
        >
          {t('columns.title')}
        </th>
        <th
          scope="col"
          className="min-w-28 px-4 py-2.5 font-medium xl:max-[1600px]:hidden"
        >
          {t('columns.vertical')}
        </th>
        {showTeamLead && (
          <th scope="col" className="min-w-44 px-4 py-2.5 font-medium">
            {t('columns.teamLead')}
          </th>
        )}
        <th scope="col" className="min-w-36 px-4 py-2.5 font-medium">
          {t('columns.recruiters')}
        </th>
        <th scope="col" className="min-w-32 px-4 py-2.5 font-medium">
          {t('columns.status')}
        </th>
        <th
          scope="col"
          className="px-4 py-2.5 font-medium whitespace-nowrap xl:max-[1720px]:hidden"
        >
          {t('columns.openedAt')}
        </th>
        <th
          scope="col"
          className={
            menuColumn
              ? 'bg-surface-subtle sticky right-0 z-10 w-14 px-2 py-2.5 xl:w-28'
              : 'bg-surface-subtle sticky right-0 z-10 hidden w-14 px-2 py-2.5 xl:table-cell'
          }
        >
          <span className="sr-only">{t('columns.preview')}</span>
        </th>
      </tr>
    </thead>
  );
}
