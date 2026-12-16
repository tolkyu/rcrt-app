'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useState, type ComponentType } from 'react';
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
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{
    key: string;
    Switcher: ComponentType<SwitcherProps> | null;
  } | null>(null);
  const key = `${kind}:${attempt}`;
  useEffect(() => {
    let current = true;
    const settle = (Switcher: ComponentType<SwitcherProps> | null) => {
      if (current) setLoaded({ key: `${kind}:${attempt}`, Switcher });
    };
    switchers[kind]().then(settle, (error: unknown) => {
      console.error(error);
      settle(null);
    });
    return () => {
      current = false;
    };
  }, [kind, attempt]);
  if (loaded?.key !== key) return <SlotPlaceholder />;
  const { Switcher } = loaded;
  if (Switcher)
    return <Switcher verticals={verticals} value={value} onChange={onChange} />;
  return kind === 'vacancies' ? (
    <button
      type="button"
      aria-label={t('verticalFilterRetry')}
      className="border-border flex h-11 min-w-0 items-center rounded-lg border px-3 text-sm md:h-10 pointer-coarse:h-11"
      onClick={() => setAttempt((previous) => previous + 1)}
    >
      {common('retry')}
    </button>
  ) : null;
}
