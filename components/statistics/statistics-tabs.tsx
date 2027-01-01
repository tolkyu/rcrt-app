'use client';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { statisticsParams } from '@/lib/statistics-filters';

const tabs = [
  ['overview', '/statistics'],
  ['recruiters', '/statistics/recruiters'],
  ['teamLeads', '/statistics/team-leads'],
  ['bonuses', '/statistics/bonuses'],
] as const;

export function StatisticsTabs() {
  const t = useTranslations('statistics');
  const pathname = usePathname();
  const params = useSearchParams();
  const bonus = pathname === '/statistics/bonuses';
  const search = params.toString();
  const statisticsSearch = new URLSearchParams(
    Object.entries(statisticsParams(params)).flatMap(([key, value]) =>
      typeof value === 'string' ? [[key, value]] : [],
    ),
  ).toString();
  const [saved, setSaved] = useState({
    statistics: bonus ? '' : statisticsSearch,
    bonus: bonus ? search : '',
    location: `${bonus}:${search}`,
  });
  if (saved.location !== `${bonus}:${search}`) {
    setSaved({
      ...saved,
      location: `${bonus}:${search}`,
      [bonus ? 'bonus' : 'statistics']: bonus ? search : statisticsSearch,
    });
  }
  const stats = bonus ? saved.statistics : statisticsSearch;
  return (
    <nav
      aria-label={t('tabsLabel')}
      className="mb-6 flex overflow-x-auto border-b"
    >
      {tabs.map(([key, path]) => {
        const query =
          key === 'bonuses' ? (bonus ? search : saved.bonus) : stats;
        return (
          <Link
            key={key}
            href={`${path}${query ? `?${query}` : ''}`}
            aria-current={pathname === path ? 'page' : undefined}
            className="text-muted-foreground hover:text-foreground aria-[current=page]:border-primary aria-[current=page]:text-foreground min-h-11 shrink-0 border-b-2 border-transparent px-4 py-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            {t(`tabs.${key}`)}
          </Link>
        );
      })}
    </nav>
  );
}
