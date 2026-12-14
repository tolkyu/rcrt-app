'use client';

import { useTranslations } from 'next-intl';
import { useMemo, useRef, useState, type FocusEvent } from 'react';
import {
  useCandidatesListLayout,
  useCandidatesVirtualRows,
  useListPresentation,
} from '@/components/candidates/use-candidates-list-layout';
import type { VacancyApplicationItem } from '@/lib/schemas/vacancy-application';
import { VacancyApplicationRow } from './vacancy-application-row';
import { APPLICATION_LIST_CLASS } from './vacancy-candidates-geometry';

function keyboardRows(
  items: readonly VacancyApplicationItem[],
  focused: string | null,
) {
  const linked = items.flatMap((item, index) =>
    item.candidate.id ? [index] : [],
  );
  const at = linked.findIndex((index) => items[index]?.id === focused);
  const around = at < 0 ? [] : linked.slice(Math.max(0, at - 1), at + 2);
  return [...linked.slice(0, 1), ...around, ...linked.slice(-1)];
}

export function VacancyApplicationsList({
  items,
  hasMore,
}: {
  items: readonly VacancyApplicationItem[];
  hasMore: boolean;
}) {
  const t = useTranslations('vacancies.candidates');
  const root = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const presentation = useListPresentation();
  const geometry = useCandidatesListLayout(root, presentation);
  const ids = useMemo(() => items.map((item) => item.id), [items]);
  const pinned = useMemo(() => keyboardRows(items, focused), [items, focused]);
  const virtual = useCandidatesVirtualRows(
    root,
    ids,
    presentation,
    geometry,
    false,
    pinned,
  );
  const parts =
    virtual?.parts ??
    items.map((_, index) => ({ kind: 'row' as const, index }));
  const onFocus = (event: FocusEvent<HTMLUListElement>) => {
    const row = event.target.closest<HTMLElement>('[data-index]');
    if (row) setFocused(ids[Number(row.dataset.index)] ?? null);
  };
  return (
    <div ref={root} className="min-w-0 [overflow-anchor:none]">
      <ul
        aria-label={t('listLabel')}
        className={APPLICATION_LIST_CLASS}
        onFocus={onFocus}
      >
        {parts.map((part) => {
          if (part.kind === 'space')
            return (
              <li
                key={part.key}
                aria-hidden="true"
                className="border-0 p-0"
                style={{ height: part.height }}
              />
            );
          const item = items[part.index];
          return (
            item && (
              <VacancyApplicationRow
                key={item.id}
                item={item}
                rowRef={virtual?.measureRef}
                index={part.index}
                setSize={hasMore ? -1 : items.length}
              />
            )
          );
        })}
      </ul>
    </div>
  );
}
