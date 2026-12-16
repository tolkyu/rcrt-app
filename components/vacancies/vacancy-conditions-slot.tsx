'use client';

import { useTranslations } from 'next-intl';
import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  type ReactNode,
} from 'react';
import { Button } from '@/components/ui/button';
import { FormGroup } from '@/components/ui/form-group';
import { LoadBoundary } from '@/components/ui/load-boundary';
import { useLoadedComponent } from '@/lib/use-loaded-component';
import type { VacancyConditionsProps } from './vacancy-conditions-group';
import type { ConditionsStatus } from './use-conditions-readiness';

export type ConditionsFrames = {
  withProbation: ReactNode;
  withoutProbation: ReactNode;
};

const loadBody = () =>
  import('./vacancy-conditions-group').then(
    (module) => module.VacancyConditionsBody,
  );

export function VacancyConditionsSlot({
  onStatusChange,
  frames,
  ...props
}: VacancyConditionsProps & {
  onStatusChange: (status: ConditionsStatus) => void;
  frames: ConditionsFrames;
}) {
  const t = useTranslations('vacancyForm');
  const states = useTranslations('states');
  const common = useTranslations('common');
  const {
    Component: Body,
    failed,
    attempt,
    retry: reload,
  } = useLoadedComponent(loadBody);
  const ready = useCallback(
    (value: boolean) => onStatusChange(value ? 'ready' : 'loading'),
    [onStatusChange],
  );
  useLayoutEffect(() => () => onStatusChange('loading'), [onStatusChange]);
  useEffect(() => {
    if (failed) onStatusChange('failed');
  }, [failed, onStatusChange]);
  const retry = () => {
    onStatusChange('loading');
    reload();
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
  return (
    <FormGroup id="vacancy-form-conditions" title={t('conditions')}>
      <div className="relative flex flex-col gap-6">
        {Body ? (
          <LoadBoundary
            key={attempt}
            onError={() => onStatusChange('failed')}
            fallback={frame(true)}
          >
            <Suspense fallback={frame(false)}>
              <Body {...props} onReadyChange={ready} />
            </Suspense>
          </LoadBoundary>
        ) : (
          frame(failed)
        )}
      </div>
    </FormGroup>
  );
}
