'use client';

import { useTranslations } from 'next-intl';
import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type ReactNode,
  type RefObject,
} from 'react';
import type { RichTextAvailability } from '@/components/rich-text/rich-text-editor';
import {
  RichTextLoadFailed,
  RichTextSkeleton,
} from '@/components/rich-text/rich-text-slot';
import { FormField } from '@/components/ui/form-field';
import { FormGroup } from '@/components/ui/form-group';
import { LoadBoundary } from '@/components/ui/load-boundary';
import type {
  ContentDocs,
  FormContentHandle,
} from '@/lib/vacancy-content-form';
import { useLoadedComponent } from '@/lib/use-loaded-component';

const loadContent = () =>
  import('./vacancy-form-content').then((module) => module.default);

export function VacancyFormContentSlot(props: {
  baseline: ContentDocs;
  disabled: boolean;
  onDirtyChange: (dirty: boolean) => void;
  handleRef: RefObject<FormContentHandle | null>;
  onAvailabilityChange?: (status: RichTextAvailability) => void;
}) {
  const { onAvailabilityChange } = props;
  const t = useTranslations('vacancyForm');
  const tContent = useTranslations('vacancies.contentEdit');
  const {
    Component: Content,
    failed,
    attempt,
    retry: reload,
  } = useLoadedComponent(loadContent);
  const generation = useRef(0);
  const active = useRef(true);
  useLayoutEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const report = useCallback(
    (status: RichTextAvailability) => {
      if (active.current && generation.current === attempt)
        onAvailabilityChange?.(status);
    },
    [attempt, onAvailabilityChange],
  );
  const retry = () => {
    generation.current += 1;
    onAvailabilityChange?.('loading');
    reload();
  };
  useEffect(() => {
    if (failed) onAvailabilityChange?.('failed');
  }, [failed, onAvailabilityChange]);
  const placeholder = (failed: boolean) =>
    (['description', 'requirements'] as const).map((label) => (
      <div key={label} className="flex flex-col">
        <FormField
          id={`vacancy-content-${label}`}
          layout="group"
          label={tContent(label)}
        >
          {(control) =>
            failed ? (
              <RichTextLoadFailed
                onRetry={retry}
                describedBy={control['aria-labelledby']}
              />
            ) : (
              <RichTextSkeleton />
            )
          }
        </FormField>
        <div className="mt-2 h-11 md:h-8" />
      </div>
    ));
  const loading = (
    <ContentLoading report={report}>{placeholder(false)}</ContentLoading>
  );
  return (
    <FormGroup id="vacancy-form-content" title={t('content')}>
      {Content ? (
        <LoadBoundary
          key={attempt}
          onError={() => {
            generation.current += 1;
            onAvailabilityChange?.('failed');
          }}
          fallback={placeholder(true)}
        >
          <Suspense fallback={loading}>
            <Content {...props} onAvailabilityChange={report} />
          </Suspense>
        </LoadBoundary>
      ) : failed ? (
        placeholder(true)
      ) : (
        loading
      )}
    </FormGroup>
  );
}

function ContentLoading({
  report,
  children,
}: {
  report: (status: RichTextAvailability) => void;
  children: ReactNode;
}) {
  useLayoutEffect(() => report('loading'), [report]);
  return children;
}
