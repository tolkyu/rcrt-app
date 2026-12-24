'use client';

import { useTranslations } from 'next-intl';
import { lazy } from 'react';
import type { PipelineDialogProps } from '@/components/applications/pipeline-dialog-types';
import {
  PipelineGate,
  type PipelineGateProps,
} from '@/components/applications/pipeline-gate';
import type { ApplicationActionCode } from '@/lib/application-actions';
import type { InterviewKind } from '@/lib/application-pipeline';
import { loadOrReload } from '@/lib/load-or-reload';

const ScheduleDialog = lazy(() =>
  loadOrReload(() => import('./schedule-interview-dialog')),
);
const ConfirmSlotDialog = lazy(() =>
  loadOrReload(() => import('./confirm-slot-dialog')),
);
const PassDialog = lazy(() =>
  loadOrReload(() =>
    import('./result-dialogs').then((m) => ({ default: m.PassDialog })),
  ),
);
const NotPassDialog = lazy(() =>
  loadOrReload(() =>
    import('./result-dialogs').then((m) => ({ default: m.NotPassDialog })),
  ),
);
const NoShowDialog = lazy(() =>
  loadOrReload(() =>
    import('./no-show-dialog').then((m) => ({ default: m.NoShowDialog })),
  ),
);
const ChangeScreeningDialog = lazy(() =>
  loadOrReload(() => import('./change-screening-dialog')),
);
const ProposeTimeDialog = lazy(() =>
  loadOrReload(() =>
    import('./propose-time-dialog').then((m) => ({
      default: m.ProposeTimeDialog,
    })),
  ),
);

const ACTION = {
  schedule: 'SCHEDULE_TL_INTERVIEW',
  pass: 'TL_INTERVIEW_PASS',
  notPass: 'TL_INTERVIEW_REJECT',
  changeScreening: 'CHANGE_SCREENING',
  noShowCandidate: 'MARK_NO_SHOW',
  noShowTl: 'MARK_NO_SHOW',
  requestTime: 'REQUEST_RESCHEDULE',
  counterTime: 'COUNTER_PROPOSE',
  changeTime: 'INTERVIEW_UPDATE',
  confirmTime: 'CONFIRM_RESCHEDULE',
  acceptCounter: 'TL_CONFIRM_COUNTER',
} as const satisfies Record<InterviewKind, ApplicationActionCode>;

function form(kind: InterviewKind, title: string, props: PipelineDialogProps) {
  switch (kind) {
    case 'schedule':
      return <ScheduleDialog {...props} />;
    case 'changeTime':
      return <ScheduleDialog {...props} change />;
    case 'confirmTime':
    case 'acceptCounter':
      return <ConfirmSlotDialog {...props} kind={kind} />;
    case 'pass':
      return <PassDialog {...props} />;
    case 'notPass':
      return <NotPassDialog {...props} />;
    case 'changeScreening':
      return <ChangeScreeningDialog {...props} />;
    case 'noShowCandidate':
    case 'noShowTl':
      return <NoShowDialog {...props} kind={kind} />;
    case 'requestTime':
    case 'counterTime':
      return <ProposeTimeDialog {...props} kind={kind} title={title} />;
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

export default function InterviewDialogHost({
  kind,
  ...rest
}: Omit<PipelineGateProps, 'title' | 'action' | 'children'> & {
  kind: InterviewKind;
}) {
  const t = useTranslations('applications.pipeline');
  const counter =
    rest.application.interview?.reschedule?.status === 'PENDING_TL';
  const title =
    kind === 'schedule'
      ? t('schedule.title')
      : kind === 'acceptCounter'
        ? t('interview.confirmTime')
        : t(
            `interview.${kind === 'requestTime' && counter ? 'counterTime' : kind}`,
          );
  return (
    <PipelineGate {...rest} title={title} action={ACTION[kind]}>
      {(dialog) => form(kind, title, dialog)}
    </PipelineGate>
  );
}
