'use client';

import { useTranslations } from 'next-intl';
import type { PipelineDialogProps } from '@/components/applications/pipeline-dialog-types';
import type { CandidateMessageChange } from '@/lib/candidate-message';
import { toast } from '@/lib/toast';
import { useInterviewWhen } from './interview-action';

export function useInterviewTimeSet(
  onMessage: PipelineDialogProps['onMessage'],
) {
  const t = useTranslations('applications.pipeline');
  const when = useInterviewWhen();
  return ({
    scheduledAt,
    change,
    version,
    scheduled = false,
  }: {
    scheduledAt: string;
    change: CandidateMessageChange;
    version: number;
    scheduled?: boolean;
  }) => {
    toast.success(
      scheduled
        ? t('status.interviewAt', { at: when(scheduledAt) })
        : t('interview.timeChanged'),
    );
    onMessage?.(change, version);
  };
}
