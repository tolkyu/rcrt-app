'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { isUnfinishedPolygraph } from '@/lib/polygraph-options';
import { reasonLength } from '@/lib/reason-length';
import { takeRefused } from '@/lib/reason-refusals';
import { APPLICATION_CLOSE_COMMENT_MAX } from '@/lib/schemas/application';
import { toast } from '@/lib/toast';
import { moveBackTarget } from '@/server/domain/pipeline/transitions';
import { PipelineError } from './pipeline-error';
import type { PipelineDialogProps } from './pipeline-dialog-types';
import { usePipelineAction } from './use-pipeline-action';

const CONSEQUENCE = {
  TL_INTERVIEW: 'consequenceInterview',
  POLYGRAPH: 'consequenceResult',
  OFFER: 'consequenceAttempt',
} as const;

export default function MoveBackDialog({
  candidate,
  application,
  capture,
  retire,
  onClose,
  onCloseAutoFocus,
  onDone,
  keepRoute = false,
  onCommitted,
  onWriteFailed,
}: PipelineDialogProps) {
  const routeHeld = useRef(false);
  const [refused, setRefused] = useState<string | null>(null);
  const t = useTranslations('applications.pipeline.moveBack');
  const tMenu = useTranslations('applications.pipeline.menu');
  const tStages = useTranslations('candidates.stages');
  const tPolygraph = useTranslations('applications.polygraph');
  const tHistory = useTranslations('candidates.history.events');
  const router = useRouter();
  const { stage } = application;
  const target = moveBackTarget(stage);
  const consequence =
    stage in CONSEQUENCE
      ? CONSEQUENCE[stage as keyof typeof CONSEQUENCE]
      : null;
  const label = target && tMenu('moveBackTo', { stage: tStages(target) });
  const offerState = application.offerState?.state;
  const cancelsOffer =
    stage === 'OFFER' &&
    offerState !== undefined &&
    offerState !== 'NONE' &&
    offerState !== 'SUPERSEDED';
  const losesAccess = application.actions.some(
    (item) => item.action === 'MOVE_BACK' && item.losesAccess === true,
  );
  const { pending, failure, submit } = usePipelineAction({
    kind: 'moveBack',
    candidateId: candidate.id,
    applicationId: application.id,
    vacancyId: application.vacancy.id,
    capture,
    retire,
    onWriteFailed,
    onRefused: (texts) => takeRefused(texts.comment, setRefused),
    onCommitted: () => {
      routeHeld.current = onCommitted?.() === true;
    },
    onDone: () => {
      onDone();
      if (routeHeld.current) return;
      toast.success(
        target && consequence
          ? tHistory('stageChanged', {
              from: tStages(stage),
              to: tStages(target),
            })
          : t('done'),
      );
      if (losesAccess && !keepRoute) router.push('/candidates');
    },
  });
  return (
    <ConfirmDialog
      open
      className="md:w-[min(32rem,calc(100vw-2rem))]"
      title={label ? t('titleTo', { action: label }) : t('title')}
      description={candidate.fullName}
      clampDescription
      consequence={
        consequence
          ? [
              ...(cancelsOffer ? [t('consequenceOffer')] : []),
              t(consequence),
              ...(isUnfinishedPolygraph(application.polygraph)
                ? [tPolygraph('cancelConsequence')]
                : []),
              ...(losesAccess ? [t('consequenceAccess')] : []),
            ]
          : [t('consequenceStage'), t('consequenceDecision')]
      }
      confirmLabel={label || t('confirm')}
      pending={pending}
      error={failure ? <PipelineError failure={failure} moveBack /> : null}
      reason={{
        label: t('comment'),
        maxLength: APPLICATION_CLOSE_COMMENT_MAX,
        countLength: reasonLength,
        refused,
      }}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onCloseAutoFocus={onCloseAutoFocus}
      onConfirm={(comment) =>
        submit({ expectedVersion: application.version, comment })
      }
    />
  );
}
