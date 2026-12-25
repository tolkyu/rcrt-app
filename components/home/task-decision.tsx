'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import PipelineDialog from '@/components/applications/pipeline-dialog';
import InterviewDialogHost from '@/components/interviews/interview-dialog-host';
import { BLOCK_TEXT } from '@/lib/application-actions';
import { candidateCardQuery } from '@/lib/queries/candidate-card';
import { queryKeys } from '@/lib/query-keys';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
import type { TaskItem } from '@/lib/schemas/tasks';
import { toast } from '@/lib/toast';

export type DecisionKind =
  'accept' | 'decline' | 'pass' | 'notPass' | 'acceptCounter';

export type DecisionTask = Extract<
  TaskItem,
  { kind: 'TL_DECISION' | 'ENTER_RESULT' | 'CONFIRM_TIME' }
>;

const ACTION = {
  accept: 'TL_ACCEPT',
  decline: 'TL_DECLINE',
  pass: 'TL_INTERVIEW_PASS',
  notPass: 'TL_INTERVIEW_REJECT',
  acceptCounter: 'TL_CONFIRM_COUNTER',
} as const;

const current = () => ({ isCurrent: () => true });

interface Opened {
  candidate: { id: string; fullName: string };
  application: CandidateCard['applications'][number];
}

export default function TaskDecision({
  item,
  kind,
  onClose,
  onReturnFocus,
}: {
  item: DecisionTask;
  kind: DecisionKind;
  onClose: () => void;
  onReturnFocus: (completed: boolean) => void;
}) {
  const t = useTranslations('applications.pipeline');
  const queryClient = useQueryClient();
  const completed = useRef(false);
  const [opened, setOpened] = useState<Opened | null>(null);
  const card = useQuery({
    ...candidateCardQuery(item.candidateId),
    staleTime: 0,
    refetchOnMount: 'always',
    networkMode: 'always',
  });
  const application = card.data?.applications.find(
    (candidate) => candidate.id === item.applicationId,
  );
  const settled = card.isFetchedAfterMount && !card.isFetching;
  const allowed =
    application?.actions.some(
      (action) => action.action === ACTION[kind] && action.onBehalf === false,
    ) === true;
  if (!opened && settled && card.isSuccess && application && allowed)
    setOpened({
      candidate: { id: card.data.id, fullName: card.data.fullName },
      application,
    });
  const blocked = application?.blocked?.find(
    (entry) => entry.action === ACTION[kind],
  )?.reason;
  const failure =
    opened || !settled
      ? null
      : card.isError
        ? t('error.loadFailed')
        : allowed
          ? null
          : blocked === 'OTHER_OWNER'
            ? t('blocked.otherOwner', {
                owner: application?.owner.fullName ?? '',
              })
            : t(
                blocked && blocked !== 'UNDO_WINDOW_EXPIRED'
                  ? BLOCK_TEXT[blocked]
                  : 'error.stale',
              );

  useEffect(() => {
    if (!failure) return;
    toast.error(failure, { id: `task:${item.applicationId}` });
    void queryClient.invalidateQueries({ queryKey: queryKeys.tasksMe() });
    onClose();
  }, [failure, item.applicationId, onClose, queryClient]);

  if (!opened) return null;
  const shared = {
    openedVersion: opened.application.version,
    candidate: opened.candidate,
    application: application ?? opened.application,
    capture: current,
    onClose,
    onDone: () => {
      completed.current = true;
      onClose();
    },
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      onReturnFocus(completed.current);
    },
  };
  return kind === 'accept' || kind === 'decline' ? (
    <PipelineDialog {...shared} kind={kind} onBehalf={false} />
  ) : (
    <InterviewDialogHost {...shared} kind={kind} />
  );
}
