'use client';

import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useTranslations } from 'next-intl';
import { candidateCardHref } from '@/lib/candidate-card-link';
import type { CandidatePageFilters } from '@/lib/candidate-filters';
import type { CandidateListItem } from '@/lib/schemas/candidate';
import {
  ApplicationChips,
  CandidateIdentity,
  CandidateMeta,
  OwnerName,
  SourceName,
  TagList,
  sameLabel,
} from './candidate-cells';
import {
  CARDS_CLASS,
  TABLE_CLASS,
  TABLE_WRAPPER_CLASS,
  WIDE_CELL,
} from './candidates-list-geometry';
import { CandidatesTableHead } from './candidates-table-head';
import {
  useCandidatesListLayout,
  useCandidatesVirtualRows,
  useListPresentation,
} from './use-candidates-list-layout';

const CARD_TAGS = 3;
const NO_FILTERS: CandidatePageFilters = {};

function LastActivity({ at }: { at: string }) {
  const t = useTranslations('candidates.list');
  return <>{t('date', { at: new Date(at) })}</>;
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

const ROW_ENTRY_CLASS =
  'relative hover:bg-surface-muted active:bg-surface-muted';

const TableRow = memo(function TableRow({
  item,
  index,
  filters,
  rowRef,
}: {
  item: CandidateListItem;
  index: number;
  filters: CandidatePageFilters;
  rowRef?: RowRef;
}) {
  return (
    <tr
      ref={rowRef}
      data-index={index}
      aria-rowindex={index + 2}
      className={`border-border border-b align-top ${ROW_ENTRY_CLASS}`}
    >
      <th scope="row" className="px-4 py-3 text-left font-normal">
        <CandidateIdentity
          item={item}
          href={candidateCardHref(item.id, filters)}
        />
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
        <TagList tags={item.tags} max={1} />
      </td>
      <td className="px-4 py-3 whitespace-nowrap tabular-nums">
        <LastActivity at={item.lastActivityAt} />
      </td>
    </tr>
  );
});

const CardItem = memo(function CardItem({
  item,
  index,
  count,
  filters,
  rowRef,
}: {
  item: CandidateListItem;
  index: number;
  count: number;
  filters: CandidatePageFilters;
  rowRef?: RowRef;
}) {
  const t = useTranslations('candidates.list');
  const tags = item.tags.slice(0, CARD_TAGS);
  const poolTagShown = tags.some((tag) => sameLabel(tag, t('badge.pool')));
  return (
    <li
      ref={rowRef}
      data-index={index}
      aria-posinset={index + 1}
      aria-setsize={count}
      className={`flex flex-col gap-2 px-4 py-3 ${ROW_ENTRY_CLASS}`}
    >
      <CandidateIdentity
        item={item}
        href={candidateCardHref(item.id, filters)}
        chevron
      />
      <ApplicationChips item={item} cards hidePoolBadge={poolTagShown} />
      <CandidateMeta item={item} />
      {item.tags.length > 0 && <TagList tags={item.tags} max={CARD_TAGS} />}
    </li>
  );
});

export function CandidatesList({
  items,
  filters = NO_FILTERS,
  generation = '',
  epoch = 0,
  resumed = false,
  onShown,
}: {
  items: readonly CandidateListItem[];
  filters?: CandidatePageFilters;
  generation?: string;
  epoch?: number;
  resumed?: boolean;
  onShown?: (epoch: number) => void;
}) {
  const [resetOnMount] = useState(resumed);
  const [lifetime, setLifetime] = useState({ generation, count: 0 });
  if (lifetime.generation !== generation)
    setLifetime({ generation, count: lifetime.count + 1 });
  useEffect(() => onShown?.(epoch), [epoch, onShown]);
  return (
    <CandidatesListLifetime
      key={lifetime.count}
      items={items}
      filters={filters}
      resetToTop={lifetime.count > 0 || resetOnMount}
    />
  );
}

function CandidatesListLifetime({
  items,
  filters,
  resetToTop,
}: {
  items: readonly CandidateListItem[];
  filters: CandidatePageFilters;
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
          filters={filters}
          rowRef={rowRef}
        />
      ) : (
        <TableRow
          key={item.id}
          item={item}
          index={part.index}
          filters={filters}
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
        <div data-list-presentation="table" className={TABLE_WRAPPER_CLASS}>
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
          className={CARDS_CLASS}
        >
          {render(true)}
        </ul>
      )}
    </div>
  );
}
