'use client';

import { useTranslations } from 'next-intl';
import {
  lazy,
  Suspense,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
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
import { useHydrated } from '@/lib/use-hydrated';
import type {
  ContentDocs,
  FormContentHandle,
} from '@/lib/vacancy-content-form';
import type FormContent from './vacancy-form-content';

let content: Promise<{ default: typeof FormContent }> | undefined;
const loadContent = async () => (content ??= import('./vacancy-form-content'));
const createContent = () => lazy(loadContent);

/** Group «Опис і вимоги» of the create and draft forms (D117): the fields arrive in their own chunk, outside the route's initial JavaScript (PERF-04); while it loads, and when it fails, each field keeps its label and final height. */
export function VacancyFormContentSlot(props: {
  baseline: ContentDocs;
  disabled: boolean;
  onDirtyChange: (dirty: boolean) => void;
  handleRef: RefObject<FormContentHandle | null>;
  onAvailabilityChange?: (status: RichTextAvailability) => void;
}) {
  if (typeof window !== 'undefined') void loadContent().catch(() => undefined);
  const hydrated = useHydrated();
  const { onAvailabilityChange } = props;
  const t = useTranslations('vacancyForm');
  const tContent = useTranslations('vacancies.contentEdit');
  const [attempt, setAttempt] = useState(() => ({
    Content: createContent(),
    key: 0,
  }));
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
      if (active.current && generation.current === attempt.key)
        onAvailabilityChange?.(status);
    },
    [attempt.key, onAvailabilityChange],
  );
  const retry = () => {
    content = undefined;
    generation.current += 1;
    onAvailabilityChange?.('loading');
    setAttempt({ Content: createContent(), key: generation.current });
  };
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
  const { Content } = attempt;
  return (
    <FormGroup id="vacancy-form-content" title={t('content')}>
      <LoadBoundary
        key={attempt.key}
        onError={() => {
          generation.current += 1;
          onAvailabilityChange?.('failed');
        }}
        fallback={placeholder(true)}
      >
        <Suspense
          fallback={
            <ContentLoading report={report}>
              {placeholder(false)}
            </ContentLoading>
          }
        >
          {hydrated ? (
            <Content {...props} onAvailabilityChange={report} />
          ) : (
            <ContentLoading report={report}>
              {placeholder(false)}
            </ContentLoading>
          )}
        </Suspense>
      </LoadBoundary>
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
