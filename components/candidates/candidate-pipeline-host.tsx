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

/** Success lands on the status block (the announced result); a cancelled dialog returns to its opener, else to the status block. */
function focusAfterClose(
  root: HTMLElement | null,
  kind: PipelineKind,
  completed: boolean,
) {
  const status = root?.querySelector<HTMLElement>('[data-pipeline-status]');
  const opener = completed
    ? undefined
    : [
        ...(root?.querySelectorAll<HTMLElement>(
          `[data-card-action="${kind}"]`,
        ) ?? []),
      ].find(visible);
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
          focusAfterClose(root.current, opening.kind, completed.current);
        }}
      />
    </LazyDialog>
  );
}
