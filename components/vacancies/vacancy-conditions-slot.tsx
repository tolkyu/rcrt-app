'use client';

import { useTranslations } from 'next-intl';
import {
  lazy,
  Suspense,
  useCallback,
  useLayoutEffect,
  useState,
  type ReactNode,
} from 'react';
import { Button } from '@/components/ui/button';
import { FormGroup } from '@/components/ui/form-group';
import { LoadBoundary } from '@/components/ui/load-boundary';
import { useHydrated } from '@/lib/use-hydrated';
import type {
  VacancyConditionsBody,
  VacancyConditionsProps,
} from './vacancy-conditions-group';
import type { ConditionsStatus } from './use-conditions-readiness';

export type ConditionsFrames = {
  withProbation: ReactNode;
  withoutProbation: ReactNode;
};

let body: Promise<{ default: typeof VacancyConditionsBody }> | undefined;
const loadBody = () =>
  (body ??= import('./vacancy-conditions-group').then(
    ({ VacancyConditionsBody }) => ({ default: VacancyConditionsBody }),
  ));
// Keep Suspense retries independent from the shared module promise.
const createBody = () => lazy(async () => loadBody());

export function VacancyConditionsSlot({
  onStatusChange,
  frames,
  ...props
}: VacancyConditionsProps & {
  onStatusChange: (status: ConditionsStatus) => void;
  frames: ConditionsFrames;
}) {
  if (typeof window !== 'undefined') void loadBody().catch(() => undefined);
  const hydrated = useHydrated();
  const t = useTranslations('vacancyForm');
  const states = useTranslations('states');
  const common = useTranslations('common');
  const [attempt, setAttempt] = useState(() => ({
    Body: createBody(),
    key: 0,
  }));
  const ready = useCallback(
    (value: boolean) => onStatusChange(value ? 'ready' : 'loading'),
    [onStatusChange],
  );
  useLayoutEffect(() => () => onStatusChange('loading'), [onStatusChange]);
  const retry = () => {
    body = undefined;
    onStatusChange('loading');
    setAttempt(({ key }) => ({ Body: createBody(), key: key + 1 }));
  };
  const frame = (failed: boolean) => (
    <>
      {props.showProbation ? frames.withProbation : frames.withoutProbation}
      <div className="absolute inset-0 flex items-center justify-center p-4">
        <div
          role={failed ? 'alert' : 'status'}
          className="bg-surface rounded-lg border p-4 text-sm"
        >
          <p>{failed ? states('errorTitle') : states('loading')}</p>
          {failed && (
            <Button variant="outline" className="mt-3" onClick={retry}>
              {common('retry')}
            </Button>
          )}
        </div>
      </div>
    </>
  );
  const { Body } = attempt;
  return (
    <FormGroup id="vacancy-form-conditions" title={t('conditions')}>
      <div className="relative flex flex-col gap-6">
        <LoadBoundary
          key={attempt.key}
          onError={() => onStatusChange('failed')}
          fallback={frame(true)}
        >
          <Suspense fallback={frame(false)}>
            {hydrated ? (
              <Body {...props} onReadyChange={ready} />
            ) : (
              frame(false)
            )}
          </Suspense>
        </LoadBoundary>
      </div>
    </FormGroup>
  );
}
