'use client';

import { useTranslations } from 'next-intl';
import { Suspense, useLayoutEffect, useRef, type ComponentProps } from 'react';
import { FormField } from '@/components/ui/form-field';
import { LoadBoundary } from '@/components/ui/load-boundary';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import { useLoadedComponent } from '@/lib/use-loaded-component';
import type UrgencyToggleComponent from './urgency-toggle';

const loadToggle = () =>
  import('./urgency-toggle').then((module) => module.default);

const ControlPlaceholder = () => (
  <span
    aria-hidden="true"
    className="bg-surface-muted box-content block h-13 rounded-xl border border-transparent md:h-12"
  />
);

function Unavailable() {
  const t = useTranslations('vacancies.urgency');
  return (
    <p role="status" className="text-muted-foreground min-h-11 text-sm">
      {t('unavailable')}
    </p>
  );
}

function UrgencyControl(props: ComponentProps<typeof UrgencyToggleComponent>) {
  const { Component: UrgencyToggle, failed } = useLoadedComponent(loadToggle);
  if (failed) return <Unavailable />;
  if (!UrgencyToggle) return <ControlPlaceholder />;
  return (
    <LoadBoundary fallback={<Unavailable />}>
      <Suspense fallback={<ControlPlaceholder />}>
        <UrgencyToggle {...props} />
      </Suspense>
    </LoadBoundary>
  );
}

export function UrgencySection({
  vacancy,
  preview,
  Heading,
  onRemoved,
}: {
  vacancy: Pick<VacancyDetail, 'id' | 'number' | 'priority' | 'version'>;
  preview: boolean;
  Heading: 'h2' | 'h3';
  onRemoved: () => void;
}) {
  const t = useTranslations('vacancies.urgency');
  const sectionRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const section = sectionRef.current;
    return () => {
      if (section?.contains(document.activeElement)) onRemoved();
    };
  }, [onRemoved]);
  const key = preview ? 'preview' : 'detail';
  return (
    <section ref={sectionRef} aria-labelledby={`vacancy-urgency-${key}`}>
      <Heading
        id={`vacancy-urgency-${key}`}
        className="mb-0.5 text-sm font-semibold"
      >
        {t('title')}
      </Heading>
      <FormField
        id={`vacancy-urgency-field-${key}`}
        layout="group"
        label={<span className="sr-only">{t('label')}</span>}
        hint={t('hint')}
      >
        {(controlProps) => (
          <UrgencyControl vacancy={vacancy} controlProps={controlProps} />
        )}
      </FormField>
    </section>
  );
}
