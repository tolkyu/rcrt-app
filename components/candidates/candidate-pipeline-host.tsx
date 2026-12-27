'use client';

import { useRef, type RefObject } from 'react';
import PipelineDialog from '@/components/applications/pipeline-dialog';
import InterviewDialogHost from '@/components/interviews/interview-dialog-host';
import { isFormKind, type PipelineKind } from '@/lib/application-pipeline';
import type { CandidateMessageChange } from '@/lib/candidate-message';
import type { CandidateCard } from '@/lib/schemas/candidate-card';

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
  const find = (selector: string) =>
    [...(root?.querySelectorAll<HTMLElement>(selector) ?? [])].find(visible);
  const own = opening.onBehalf
    ? undefined
    : find(`[data-card-action="${opening.kind}"]`);
  const opener = completed
    ? undefined
    : (own ?? find('[data-pipeline-status] [data-card-more] button'));
  (opener ?? status ?? root?.querySelector<HTMLElement>('h1'))?.focus();
}

export default function CandidatePipelineHost({
  opening,
  candidate,
  application,
  capture,
  root,
  onClose,
  onMessage,
  onCommitted,
  onWriteFailed,
}: {
  opening: PipelineOpening;
  candidate: { id: string; fullName: string };
  application: CandidateCard['applications'][number];
  capture: () => { isCurrent: () => boolean };
  root: RefObject<HTMLDivElement | null>;
  onClose: () => void;
  onMessage: (change: CandidateMessageChange, version: number) => void;
  onCommitted?: () => boolean;
  onWriteFailed?: () => void;
}) {
  const completed = useRef(false);
  const shared = {
    openedVersion: opening.version,
    candidate,
    application,
    capture,
    onClose,
    onMessage,
    onCommitted,
    onWriteFailed,
    onDone: () => {
      completed.current = true;
      if (opening.kind === 'start') onMessage('invite', 0);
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
