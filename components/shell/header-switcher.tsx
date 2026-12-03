'use client';

import { lazy, Suspense, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { LoadBoundary } from '@/components/ui/load-boundary';
import { useHydrated } from '@/lib/use-hydrated';
import type { VerticalOption } from '@/lib/vertical-filter';

export type SwitcherKind = 'dashboard' | 'vacancies';

const loadDashboard = () => import('./vertical-switcher');
const loadVacancies = () => import('./vacancies-vertical-switcher');

// React.lazy retains rejected promises, so retry needs fresh lazy instances.
const createSwitchers = (attempt = 0) => ({
  attempt,
  dashboard: lazy(() =>
    loadDashboard().then((module) => ({ default: module.VerticalSwitcher })),
  ),
  vacancies: lazy(() =>
    loadVacancies().then((module) => ({
      default: module.VacanciesVerticalSwitcher,
    })),
  ),
});

/** Nothing sits after the selector in the header's left group, so its unknown width cannot move a neighbour. */
const SlotPlaceholder = () => (
  <span
    aria-hidden="true"
    data-switcher-slot=""
    className="block h-11 w-44 max-w-full md:h-10 pointer-coarse:h-11"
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
  const t = useTranslations('shell');
  const common = useTranslations('common');
  const [switchers, setSwitchers] = useState(() => createSwitchers());
  const Switcher = switchers[kind];
  useEffect(() => {
    (kind === 'vacancies' ? loadVacancies : loadDashboard)().catch(
      () => undefined,
    );
  }, [kind]);
  if (!hydrated) return <SlotPlaceholder />;
  return (
    <LoadBoundary
      key={`${kind}:${switchers.attempt}`}
      fallback={
        kind === 'vacancies' ? (
          <button
            type="button"
            aria-label={t('verticalFilterRetry')}
            className="border-border flex h-11 min-w-0 items-center rounded-lg border px-3 text-sm md:h-10 pointer-coarse:h-11"
            onClick={() =>
              setSwitchers((previous) => createSwitchers(previous.attempt + 1))
            }
          >
            {common('retry')}
          </button>
        ) : null
      }
    >
      <Suspense fallback={<SlotPlaceholder />}>
        <Switcher verticals={verticals} value={value} onChange={onChange} />
      </Suspense>
    </LoadBoundary>
  );
}
