import { useTranslations } from 'next-intl';

/** Column head shared by the list and its skeleton, so the loading table has the same column minimums and head height. */
export function CandidatesTableHead() {
  const t = useTranslations('candidates.list.columns');
  return (
    <thead>
      <tr className="border-border text-muted-foreground border-b text-left text-xs">
        <th scope="col" className="min-w-64 px-4 py-3 font-medium">
          {t('candidate')}
        </th>
        <th scope="col" className="min-w-72 px-4 py-3 font-medium">
          {t('applications')}
        </th>
        <th scope="col" className="min-w-40 px-4 py-3 font-medium">
          {t('owner')}
        </th>
        <th
          scope="col"
          className="hidden min-w-28 px-4 py-3 font-medium xl:table-cell"
        >
          {t('source')}
        </th>
        <th
          scope="col"
          className="hidden min-w-40 px-4 py-3 font-medium xl:table-cell"
        >
          {t('tags')}
        </th>
        <th scope="col" className="px-4 py-3 font-medium whitespace-nowrap">
          {t('lastActivity')}
        </th>
      </tr>
    </thead>
  );
}
