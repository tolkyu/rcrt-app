'use client';

import { useTranslations } from 'next-intl';
import { lazy, useRef, type RefObject } from 'react';
import { LazyDialog } from '@/components/vacancies/lazy-dialog';
import type { PipelineKind } from '@/lib/application-pipeline';
import type { CandidateCard } from '@/lib/schemas/candidate-card';

const PipelineDialog = lazy(
  () => import('@/components/applications/pipeline-dialog'),
);

export interface PipelineOpening {
  kind: PipelineKind;
  onBehalf: boolean;
  applicationId: string;
  version: number;
  token: string;
}

const visible = (element: HTMLElement) => element.checkVisibility?.() !== false;

function focusAfterClose(
  root: HTMLElement | null,
  opening: Pick<PipelineOpening, 'kind' | 'onBehalf'>,
  completed: boolean,
) {
  const status = root?.querySelector<HTMLElement>('[data-pipeline-status]');
  const selector =
    opening.onBehalf || opening.kind === 'moveBack'
      ? '[data-pipeline-status] [data-card-more] button'
      : `[data-card-action="${opening.kind}"]`;
  const opener = completed
    ? undefined
    : [...(root?.querySelectorAll<HTMLElement>(selector) ?? [])].find(visible);
  (opener ?? status ?? root?.querySelector<HTMLElement>('h1'))?.focus();
}

export function CandidatePipelineHost({
  opening,
  candidate,
  application,
  capture,
  root,
  onClose,
}: {
  opening: PipelineOpening;
  candidate: { id: string; fullName: string };
  application: CandidateCard['applications'][number];
  capture: () => { isCurrent: () => boolean };
  root: RefObject<HTMLDivElement | null>;
  onClose: () => void;
}) {
  const t = useTranslations('applications.pipeline.error');
  const completed = useRef(false);
  return (
    <LazyDialog open failedMessage={t('loadFailed')} onFailed={onClose}>
      <PipelineDialog
        kind={opening.kind}
        onBehalf={opening.onBehalf}
        openedVersion={opening.version}
        candidate={candidate}
        application={application}
        capture={capture}
        onClose={onClose}
        onDone={() => {
          completed.current = true;
          onClose();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          focusAfterClose(root.current, opening, completed.current);
        }}
      />
    </LazyDialog>
  );
}
