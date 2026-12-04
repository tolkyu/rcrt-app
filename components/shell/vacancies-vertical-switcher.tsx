'use client';

import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useMemo } from 'react';
import {
  parseVacancyPageState,
  withVacancyFilters,
} from '@/lib/vacancy-filters';
import { navigateVacancies } from '@/lib/vacancy-navigation';
import { ALL_VERTICALS, type VerticalOption } from '@/lib/vertical-filter';
import { VerticalSwitcher } from './vertical-switcher';

/** The vacancy URL remains authoritative even when its vertical is no longer accessible (D83, D150). */
export function VacanciesVerticalSwitcher({
  verticals,
  onChange,
}: {
  verticals: readonly VerticalOption[];
  onChange: (value: string) => void;
}) {
  const t = useTranslations('vacancies');
  const searchKey = useSearchParams().toString();
  const filterVertical = useMemo(
    () =>
      parseVacancyPageState(new URLSearchParams(searchKey)).filters.vertical,
    [searchKey],
  );
  return (
    <VerticalSwitcher
      verticals={verticals}
      value={filterVertical ?? ALL_VERTICALS}
      showSingle
      unknownLabel={t('unknownVertical')}
      onChange={(next) => {
        onChange(next);
        navigateVacancies(
          (current) => withVacancyFilters(current, { vertical: next }),
          'replaceState',
        );
      }}
    />
  );
}
