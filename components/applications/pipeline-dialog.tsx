'use client';

import { useTranslations } from 'next-intl';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import type { ApplicationActionCode } from '@/lib/application-actions';
import type { PipelineKind } from '@/lib/application-pipeline';
import MoveBackDialog from './move-back-dialog';
import StartScreeningDialog from './start-screening-dialog';
import SubmitToTeamLeadDialog from './submit-to-tl-dialog';
import UndoDialog from './undo-dialog';
import { AcceptDialog, DeclineDialog } from './tl-decision-dialogs';
import { PipelineError } from './pipeline-error';
import { usePipelineLifetime } from './pipeline-lifetime';
import type {
  PipelineApplication,
  PipelineDialogProps,
} from './pipeline-dialog-types';

const ACTION_CODE = {
  start: 'START_SCREENING',
  submit: 'SUBMIT_TO_TL',
  accept: 'TL_ACCEPT',
  decline: 'TL_DECLINE',
  moveBack: 'MOVE_BACK',
  undo: 'UNDO_REJECT',
} as const satisfies Record<PipelineKind, ApplicationActionCode>;

const TITLE = {
  start: 'start.title',
  submit: 'submit.title',
  accept: 'accept.title',
  decline: 'decline.title',
  moveBack: 'moveBack.title',
  undo: 'undo.title',
} as const satisfies Record<PipelineKind, string>;

export interface PipelineHostProps extends Omit<
  PipelineDialogProps,
  'retire' | 'application' | 'capture'
> {
  kind: PipelineKind;
  onBehalf: boolean;
  application: PipelineApplication;
  openedVersion: number;
  capture: () => { isCurrent: () => boolean };
  onRetired?: () => void;
}

export default function PipelineDialog({
  kind,
  onBehalf,
  openedVersion,
  capture,
  onRetired,
  ...rest
}: PipelineHostProps) {
  const t = useTranslations('applications.pipeline');
  const common = useTranslations('common');
  const lifetime = usePipelineLifetime(
    rest.candidate.id,
    rest.application.id,
    openedVersion,
    ACTION_CODE[kind],
  );
  if (lifetime.failure !== null)
    return (
      <ConfirmDialog
        open
        title={t(TITLE[kind])}
        error={
          <PipelineError
            failure={lifetime.failure}
            undo={kind === 'undo'}
            moveBack={kind === 'moveBack'}
          />
        }
        confirmLabel={common('close')}
        retired
        onConfirm={rest.onClose}
        onOpenChange={(open) => {
          if (!open) rest.onClose();
        }}
        onCloseAutoFocus={rest.onCloseAutoFocus}
      />
    );
  const props: PipelineDialogProps = {
    ...rest,
    retire: (failure) => {
      if (failure === 'stale') onRetired?.();
      lifetime.retire(failure);
    },
    capture: () => {
      const access = capture();
      const own = lifetime.capture();
      return { isCurrent: () => access.isCurrent() && own.isCurrent() };
    },
  };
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
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}
