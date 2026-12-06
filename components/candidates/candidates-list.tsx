'use client';

import { useRef } from 'react';
import { useTranslations } from 'next-intl';
import type { CandidateListItem } from '@/lib/schemas/candidate';
import {
  ApplicationChips,
  CandidateIdentity,
  OwnerName,
  SourceName,
  TagList,
} from './candidate-cells';
import { CandidatesTableHead } from './candidates-table-head';
import {
  useCandidatesListLayout,
  useListPresentation,
} from './use-candidates-list-layout';

/** Fixed layout takes widths from the first header row; below `xl` the hidden source/tags cells drop out. */
const TABLE_CLASS = [
  'w-full min-w-[54rem] table-fixed text-sm xl:min-w-[71rem]',
  '[&_thead_th:nth-child(1)]:w-[16rem]',
  '[&_thead_th:nth-child(2)]:w-[18rem]',
  '[&_thead_th:nth-child(3)]:w-[10rem]',
  '[&_thead_th:nth-child(4)]:w-[7rem]',
  '[&_thead_th:nth-child(5)]:w-[10rem]',
  '[&_thead_th:nth-child(6)]:w-[10rem]',
].join(' ');
const WIDE_CELL = 'hidden xl:table-cell';

function LastActivity({ at, line }: { at: string; line?: boolean }) {
  const t = useTranslations('candidates.list');
  const date = new Date(at);
  return (
    <>{line ? t('lastActivityOn', { at: date }) : t('date', { at: date })}</>
  );
}

function TableRow({ item, index }: { item: CandidateListItem; index: number }) {
  return (
    <tr
      data-index={index}
      aria-rowindex={index + 2}
      className="border-border border-b align-top"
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
      <td className={`px-4 py-3 ${WIDE_CELL}`}>
        <SourceName item={item} />
      </td>
      <td className={`px-4 py-3 ${WIDE_CELL}`}>
        <TagList tags={item.tags} />
      </td>
      <td className="px-4 py-3 text-xs whitespace-nowrap">
        <LastActivity at={item.lastActivityAt} />
      </td>
    </tr>
  );
}

function CardItem({
  item,
  index,
  count,
}: {
  item: CandidateListItem;
  index: number;
  count: number;
}) {
  const t = useTranslations('candidates.list');
  return (
    <li
      data-index={index}
      aria-posinset={index + 1}
      aria-setsize={count}
      className="flex flex-col gap-3 px-4 py-3"
    >
      <CandidateIdentity item={item} />
      <ApplicationChips item={item} />
      <div className="text-muted-foreground flex flex-col gap-1 text-xs">
        <p>
          {t('ownerLine')} <OwnerName owner={item.owner} />
        </p>
        <p>
          {t('sourceLine')} <SourceName item={item} />
        </p>
        <p>
          <LastActivity at={item.lastActivityAt} line />
        </p>
      </div>
      <TagList tags={item.tags} />
    </li>
  );
}

/**
 * Server and first hydration pass render both CSS-gated presentations with the real page data;
 * afterwards only the visible one stays mounted, keeping its keyed DOM nodes.
 */
export function CandidatesList({
  items,
}: {
  items: readonly CandidateListItem[];
}) {
  const t = useTranslations('candidates.list');
  const root = useRef<HTMLDivElement>(null);
  const presentation = useListPresentation();
  const geometry = useCandidatesListLayout(root, presentation);
  return (
    <div
      ref={root}
      data-list-origin={geometry?.origin}
      data-list-width={geometry?.width}
    >
      {presentation !== 'cards' && (
        <div
          data-list-presentation="table"
          className="hidden overflow-x-auto md:block"
        >
          <table className={TABLE_CLASS} aria-rowcount={items.length + 1}>
            <caption className="sr-only">{t('caption')}</caption>
            <CandidatesTableHead />
            <tbody>
              {items.map((item, index) => (
                <TableRow key={item.id} item={item} index={index} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {presentation !== 'table' && (
        <ul
          data-list-presentation="cards"
          aria-label={t('caption')}
          className="divide-border divide-y md:hidden"
        >
          {items.map((item, index) => (
            <CardItem
              key={item.id}
              item={item}
              index={index}
              count={items.length}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
