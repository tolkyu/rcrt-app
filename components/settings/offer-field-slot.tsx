'use client';

import { Braces } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { lazy, Suspense, useState, type ComponentProps } from 'react';
import { Button } from '@/components/ui/button';
import { LoadBoundary } from '@/components/ui/load-boundary';

const loadMenu = () =>
  import('./offer-field-menu').then((module) => ({
    default: module.OfferFieldMenu,
  }));

type Props = ComponentProps<Awaited<ReturnType<typeof loadMenu>>['default']>;

export function OfferFieldSlot(props: Props) {
  const t = useTranslations('settings.offerTemplate');
  const [attempt, setAttempt] = useState(() => ({
    Menu: lazy(loadMenu),
    key: 0,
  }));
  const button = (disabled: boolean, onClick?: () => void) => (
    <Button
      type="button"
      variant="outline"
      className="h-11 md:h-10"
      disabled={disabled}
      onClick={onClick}
    >
      <Braces aria-hidden="true" />
      {t('insertField')}
    </Button>
  );
  return (
    <LoadBoundary
      key={attempt.key}
      fallback={button(false, () =>
        setAttempt(({ key }) => ({ Menu: lazy(loadMenu), key: key + 1 })),
      )}
    >
      <Suspense fallback={button(true)}>
        <attempt.Menu {...props} />
      </Suspense>
    </LoadBoundary>
  );
}
