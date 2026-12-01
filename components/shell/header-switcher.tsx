'use client';

import { lazy, Suspense, useEffect } from 'react';
import { LoadBoundary } from '@/components/ui/load-boundary';
import { useHydrated } from '@/lib/use-hydrated';
import type { VerticalOption } from '@/lib/vertical-filter';

export type SwitcherKind = 'dashboard' | 'vacancies';

const loadDashboard = () => import('./vertical-switcher');
const loadVacancies = () => import('./vacancies-vertical-switcher');

/** The switcher exists only on the dashboard and «Вакансії», so no other route carries it (PERF-04). */
const VerticalSwitcher = lazy(() =>
  loadDashboard().then((module) => ({ default: module.VerticalSwitcher })),
);

/** Only «Вакансії» mirrors the URL filter; the list filter code stays out of every other route's initial JavaScript (PERF-04). */
const VacanciesVerticalSwitcher = lazy(() =>
  loadVacancies().then((module) => ({
    default: module.VacanciesVerticalSwitcher,
  })),
);

/** Nothing sits after the selector in the header's left group, so its unknown width cannot move a neighbour. */
const SlotPlaceholder = () => (
  <span
    aria-hidden="true"
    data-switcher-slot=""
    className="block h-10 w-44 shrink-0 pointer-coarse:h-11"
  />
);

/**
 * The server HTML carries the placeholder, not the trigger: a press on a button whose chunk has not hydrated is
 * dropped without a trace. The import starts at mount, so the selector appears one render after hydration.
 */
export function HeaderSwitcher({
  kind,
  verticals,
  value,
  onChange,
}: {
  kind: SwitcherKind;
  verticals: readonly VerticalOption[];
  value: string;
  onChange: (value: string) => void;
}) {
  const hydrated = useHydrated();
  useEffect(() => {
    (kind === 'vacancies' ? loadVacancies : loadDashboard)().catch(
      () => undefined,
    );
  }, [kind]);
  if (!hydrated) return <SlotPlaceholder />;
  return (
    <LoadBoundary fallback={null}>
      <Suspense fallback={<SlotPlaceholder />}>
        {kind === 'vacancies' ? (
          <VacanciesVerticalSwitcher
            verticals={verticals}
            onChange={onChange}
          />
        ) : (
          <VerticalSwitcher
            verticals={verticals}
            value={value}
            onChange={onChange}
          />
        )}
      </Suspense>
    </LoadBoundary>
  );
}
