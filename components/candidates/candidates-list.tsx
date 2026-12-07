'use client';

import { memo, useMemo, useRef, useState, type ReactNode } from 'react';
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
  useCandidatesVirtualRows,
  useListPresentation,
} from './use-candidates-list-layout';

const TABLE_CLASS = [
  'w-full min-w-[48rem] table-fixed text-sm xl:min-w-[64rem]',
  '[&_thead_th:nth-child(1)]:w-[14rem]',
  '[&_thead_th:nth-child(2)]:w-[15rem]',
  '[&_thead_th:nth-child(3)]:w-[9rem]',
  '[&_thead_th:nth-child(4)]:w-[8rem]',
  '[&_thead_th:nth-child(5)]:w-[8rem]',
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

type RowRef = (element: HTMLElement | null) => void;

function Spacer({ height, cards }: { height: number; cards: boolean }) {
  return cards ? (
    <li aria-hidden="true" className="border-0 p-0" style={{ height }} />
  ) : (
    <tr aria-hidden="true">
      <td colSpan={4} className="border-0 p-0 xl:hidden" style={{ height }} />
      <td
        colSpan={6}
        className="hidden border-0 p-0 xl:table-cell"
        style={{ height }}
      />
    </tr>
  );
}

const TableRow = memo(function TableRow({
  item,
  index,
  rowRef,
}: {
  item: CandidateListItem;
  index: number;
  rowRef?: RowRef;
}) {
  return (
    <tr
      ref={rowRef}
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
});

const CardItem = memo(function CardItem({
  item,
  index,
  count,
  rowRef,
}: {
  item: CandidateListItem;
  index: number;
  count: number;
  rowRef?: RowRef;
}) {
  const t = useTranslations('candidates.list');
  return (
    <li
      ref={rowRef}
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
});

export function CandidatesList({
  items,
  generation = '',
}: {
  items: readonly CandidateListItem[];
  generation?: string;
}) {
  const [lifetime, setLifetime] = useState({ generation, count: 0 });
  if (lifetime.generation !== generation)
    setLifetime({ generation, count: lifetime.count + 1 });
  return (
    <CandidatesListLifetime
      key={lifetime.count}
      items={items}
      resetToTop={lifetime.count > 0}
    />
  );
}

function CandidatesListLifetime({
  items,
  resetToTop,
}: {
  items: readonly CandidateListItem[];
  resetToTop: boolean;
}) {
  const t = useTranslations('candidates.list');
  const root = useRef<HTMLDivElement>(null);
  const presentation = useListPresentation();
  const geometry = useCandidatesListLayout(root, presentation);
  const ids = useMemo(() => items.map((item) => item.id), [items]);
  const virtual = useCandidatesVirtualRows(
    root,
    ids,
    presentation,
    geometry,
    resetToTop,
  );
  const render = (cards: boolean): ReactNode[] => {
    const rowRef = virtual?.measureRef;
    const parts =
      virtual?.parts ??
      items.map((_, index) => ({ kind: 'row' as const, index }));
    return parts.map((part) => {
      if (part.kind === 'space')
        return <Spacer key={part.key} height={part.height} cards={cards} />;
      const item = items[part.index];
      if (!item) return null;
      return cards ? (
        <CardItem
          key={item.id}
          item={item}
          index={part.index}
          count={items.length}
          rowRef={rowRef}
        />
      ) : (
        <TableRow
          key={item.id}
          item={item}
          index={part.index}
          rowRef={rowRef}
        />
      );
    });
  };
  return (
    <div
      ref={root}
      data-list-origin={geometry?.origin}
      data-list-width={geometry?.width}
      className="[overflow-anchor:none]"
    >
      {presentation !== 'cards' && (
        <div
          data-list-presentation="table"
          className="hidden overflow-x-auto md:block"
        >
          <table className={TABLE_CLASS} aria-rowcount={items.length + 1}>
            <caption className="sr-only">{t('caption')}</caption>
            <CandidatesTableHead />
            <tbody>{render(false)}</tbody>
          </table>
        </div>
      )}
      {presentation !== 'table' && (
        <ul
          data-list-presentation="cards"
          aria-label={t('caption')}
          className="divide-border divide-y md:hidden"
        >
          {render(true)}
        </ul>
      )}
    </div>
  );
}
