'use client';

import { useRef, type RefObject } from 'react';
import PipelineDialog from '@/components/applications/pipeline-dialog';
import InterviewDialogHost from '@/components/interviews/interview-dialog-host';
import { isFormKind, type PipelineKind } from '@/lib/application-pipeline';
import type { CandidateCard } from '@/lib/schemas/candidate-card';

export interface PipelineOpening {
  kind: PipelineKind;
  onBehalf: boolean;
  applicationId: string;
  version: number;
  token: string;
}

const MENU_KINDS: readonly PipelineKind[] = [
  'moveBack',
  'changeScreening',
  'changeTime',
  'noShowCandidate',
  'noShowTl',
];

const visible = (element: HTMLElement) => element.checkVisibility?.() !== false;

function focusAfterClose(
  root: HTMLElement | null,
  opening: Pick<PipelineOpening, 'kind' | 'onBehalf'>,
  completed: boolean,
) {
  const status = root?.querySelector<HTMLElement>('[data-pipeline-status]');
  const selector =
    opening.onBehalf || MENU_KINDS.includes(opening.kind)
      ? '[data-pipeline-status] [data-card-more] button'
      : `[data-card-action="${opening.kind}"]`;
  const opener = completed
    ? undefined
    : [...(root?.querySelectorAll<HTMLElement>(selector) ?? [])].find(visible);
  (opener ?? status ?? root?.querySelector<HTMLElement>('h1'))?.focus();
}

export default function CandidatePipelineHost({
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
  const completed = useRef(false);
  const shared = {
    openedVersion: opening.version,
    candidate,
    application,
    capture,
    onClose,
    onDone: () => {
      completed.current = true;
      onClose();
    },
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      focusAfterClose(root.current, opening, completed.current);
    },
  };
  return isFormKind(opening.kind) ? (
    <PipelineDialog
      {...shared}
      kind={opening.kind}
      onBehalf={opening.onBehalf}
    />
  ) : (
    <InterviewDialogHost {...shared} kind={opening.kind} />
  );
}
