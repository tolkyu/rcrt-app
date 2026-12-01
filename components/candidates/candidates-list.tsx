'use client';

import { useTranslations } from 'next-intl';
import { memo } from 'react';
import type { CandidateListItem } from '@/lib/schemas/candidate';
import {
  ApplicationChips,
  CandidateIdentity,
  OwnerName,
  SourceName,
  TagList,
} from './candidate-cells';
import { CandidatesTableHead } from './candidates-table-head';

/** Rows are not links yet: `/candidates/{id}` does not exist, so the name is a table row header (read as the row's name) and no control is inert. Table from md, cards below; both stay in the DOM and CSS picks one, so there is no hydration swap. */
export const CandidatesList = memo(function CandidatesList({
  items,
}: {
  items: readonly CandidateListItem[];
}) {
  const t = useTranslations('candidates.list');
  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <caption className="sr-only">{t('caption')}</caption>
          <CandidatesTableHead />
          <tbody>
            {items.map((item) => (
              <tr
                key={item.id}
                className="border-border bg-surface hover:bg-surface-muted border-b align-top last:border-0"
              >
                <th scope="row" className="px-4 py-3 text-left font-normal">
                  <CandidateIdentity item={item} />
                </th>
                <td className="px-4 py-3">
                  <ApplicationChips item={item} />
                </td>
                <td className="px-4 py-3">
                  <OwnerName owner={item.owner} />
                </td>
                <td className="hidden px-4 py-3 xl:table-cell">
                  <SourceName item={item} />
                </td>
                <td className="hidden px-4 py-3 xl:table-cell">
                  <TagList tags={item.tags} />
                </td>
                <td className="text-muted-foreground px-4 py-3 whitespace-nowrap tabular-nums">
                  {t('date', { at: new Date(item.lastActivityAt) })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul
        aria-label={t('caption')}
        className="divide-border divide-y md:hidden"
      >
        {items.map((item) => (
          <li key={item.id} className="flex flex-col gap-3 p-4">
            <CandidateIdentity item={item} />
            <ApplicationChips item={item} />
            <p className="flex flex-wrap gap-x-1 text-sm">
              <span className="text-muted-foreground">{t('ownerLine')}</span>
              <OwnerName owner={item.owner} />
            </p>
            {item.sourceChannel && (
              <p className="flex flex-wrap gap-x-1 text-sm">
                <span className="text-muted-foreground">{t('sourceLine')}</span>
                <SourceName item={item} />
              </p>
            )}
            {item.tags.length > 0 && <TagList tags={item.tags} />}
            <p className="text-muted-foreground text-xs">
              {t('lastActivityOn', { at: new Date(item.lastActivityAt) })}
            </p>
          </li>
        ))}
      </ul>
    </>
  );
});
