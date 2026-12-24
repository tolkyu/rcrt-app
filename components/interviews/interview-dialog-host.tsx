'use client';

import { useTranslations } from 'next-intl';
import { lazy } from 'react';
import {
  PipelineGate,
  type PipelineGateProps,
} from '@/components/applications/pipeline-gate';
import { loadOrReload } from '@/lib/load-or-reload';

const ScheduleDialog = lazy(() =>
  loadOrReload(() => import('./schedule-interview-dialog')),
);

export default function InterviewDialogHost(
  props: Omit<PipelineGateProps, 'title' | 'action' | 'children'>,
) {
  const t = useTranslations('applications.pipeline.schedule');
  return (
    <PipelineGate {...props} title={t('title')} action="SCHEDULE_TL_INTERVIEW">
      {(dialog) => <ScheduleDialog {...dialog} />}
    </PipelineGate>
  );
}
