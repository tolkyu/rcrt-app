'use client';

import { useTranslations } from 'next-intl';
import { lazy, Suspense } from 'react';
import type { ApplicationActionCode } from '@/lib/application-actions';
import type { PipelineFormKind } from '@/lib/application-pipeline';
import MoveBackDialog from './move-back-dialog';
import StartScreeningDialog from './start-screening-dialog';
import SubmitToTeamLeadDialog from './submit-to-tl-dialog';
import UndoDialog from './undo-dialog';
import { AcceptDialog, DeclineDialog } from './tl-decision-dialogs';
import { PipelineGate, type PipelineGateProps } from './pipeline-gate';
import type { PipelineDialogProps } from './pipeline-dialog-types';

const ForceMoveDialog = lazy(() => import('./force-move-dialog'));

const ACTION_CODE = {
  start: 'START_SCREENING',
  submit: 'SUBMIT_TO_TL',
  accept: 'TL_ACCEPT',
  decline: 'TL_DECLINE',
  moveBack: 'MOVE_BACK',
  undo: 'UNDO_REJECT',
  forceMove: 'FORCE_MOVE',
} as const satisfies Record<
  PipelineFormKind,
  ApplicationActionCode | 'FORCE_MOVE'
>;

const TITLE = {
  start: 'start.title',
  submit: 'submit.title',
  accept: 'accept.title',
  decline: 'decline.title',
  moveBack: 'moveBack.title',
  undo: 'undo.title',
  forceMove: 'forceMove.title',
} as const satisfies Record<PipelineFormKind, string>;

export interface PipelineHostProps extends Omit<
  PipelineGateProps,
  'title' | 'action' | 'undo' | 'moveBack' | 'children'
> {
  kind: PipelineFormKind;
  onBehalf: boolean;
}

function form(
  kind: PipelineFormKind,
  onBehalf: boolean,
  props: PipelineDialogProps,
) {
  switch (kind) {
    case 'start':
      return <StartScreeningDialog {...props} />;
    case 'submit':
      return <SubmitToTeamLeadDialog {...props} />;
    case 'accept':
      return <AcceptDialog {...props} onBehalf={onBehalf} />;
    case 'decline':
      return <DeclineDialog {...props} onBehalf={onBehalf} />;
    case 'moveBack':
      return <MoveBackDialog {...props} />;
    case 'undo':
      return <UndoDialog {...props} />;
    case 'forceMove':
      return (
        <Suspense fallback={null}>
          <ForceMoveDialog {...props} />
        </Suspense>
      );
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

export default function PipelineDialog({
  kind,
  onBehalf,
  ...rest
}: PipelineHostProps) {
  const t = useTranslations('applications.pipeline');
  return (
    <PipelineGate
      {...rest}
      title={t(TITLE[kind])}
      action={ACTION_CODE[kind]}
      undo={kind === 'undo'}
      moveBack={kind === 'moveBack'}
    >
      {(props) => form(kind, onBehalf, props)}
    </PipelineGate>
  );
}
