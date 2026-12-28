'use client';

import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import type { ApplicationActionCode } from '@/lib/application-actions';
import { PipelineError } from './pipeline-error';
import { usePipelineLifetime } from './pipeline-lifetime';
import type {
  PipelineApplication,
  PipelineDialogProps,
} from './pipeline-dialog-types';

export interface PipelineGateProps extends Omit<
  PipelineDialogProps,
  'retire' | 'application' | 'capture'
> {
  application: PipelineApplication;
  openedVersion: number;
  capture: () => { isCurrent: () => boolean };
  onRetired?: () => void;
  title: string;
  action: ApplicationActionCode | 'FORCE_MOVE';
  undo?: boolean;
  moveBack?: boolean;
  children: (props: PipelineDialogProps) => ReactNode;
}

export function PipelineGate({
  title,
  action,
  undo = false,
  moveBack = false,
  openedVersion,
  capture,
  onRetired,
  children,
  ...rest
}: PipelineGateProps) {
  const common = useTranslations('common');
  const lifetime = usePipelineLifetime(
    rest.candidate.id,
    rest.application.id,
    openedVersion,
    action,
  );
  if (lifetime.failure !== null)
    return (
      <ConfirmDialog
        open
        title={title}
        error={
          <PipelineError
            failure={lifetime.failure}
            undo={undo}
            moveBack={moveBack}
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
  return children({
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
  });
}
