'use client';

import { useTranslations } from 'next-intl';
import type { ComponentType } from 'react';
import { useLoadedComponent } from '@/lib/use-loaded-component';
import type { VerticalOption } from '@/lib/vertical-filter';

export type SwitcherKind = 'dashboard' | 'vacancies';

type SwitcherProps = {
  verticals: readonly VerticalOption[];
  value: string;
  onChange: (value: string) => void;
};

const switchers: Record<
  SwitcherKind,
  () => Promise<ComponentType<SwitcherProps>>
> = {
  dashboard: () =>
    import('./vertical-switcher').then((module) => module.VerticalSwitcher),
  vacancies: () =>
    import('./vacancies-vertical-switcher').then(
      (module) => module.VacanciesVerticalSwitcher,
    ),
};

const SlotPlaceholder = () => (
  <span
    aria-hidden="true"
    data-switcher-slot=""
    className="block h-11 w-44 max-w-full md:h-10 pointer-coarse:h-11"
  />
);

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
  const t = useTranslations('shell');
  const common = useTranslations('common');
  const {
    Component: Switcher,
    failed,
    retry,
  } = useLoadedComponent(switchers[kind]);
  if (Switcher)
    return <Switcher verticals={verticals} value={value} onChange={onChange} />;
  if (!failed) return <SlotPlaceholder />;
  return kind === 'vacancies' ? (
    <button
      type="button"
      aria-label={t('verticalFilterRetry')}
      className="border-border flex h-11 min-w-0 items-center rounded-lg border px-3 text-sm md:h-10 pointer-coarse:h-11"
      onClick={retry}
    >
      {common('retry')}
    </button>
  ) : null;
}
