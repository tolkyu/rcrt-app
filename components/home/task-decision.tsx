'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import PipelineDialog from '@/components/applications/pipeline-dialog';
import { candidateCardQuery } from '@/lib/queries/candidate-card';
import { queryKeys } from '@/lib/query-keys';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
import type { TaskItem } from '@/lib/schemas/tasks';
import { toast } from '@/lib/toast';

export type DecisionKind = 'accept' | 'decline';

export type DecisionTask = Extract<TaskItem, { kind: 'TL_DECISION' }>;

const ACTION = { accept: 'TL_ACCEPT', decline: 'TL_DECLINE' } as const;

const current = () => ({ isCurrent: () => true });

interface Opened {
  candidate: { id: string; fullName: string };
  application: CandidateCard['applications'][number];
}

export default function TaskDecision({
  item,
  kind,
  opener,
  onClose,
}: {
  item: DecisionTask;
  kind: DecisionKind;
  opener: HTMLElement;
  onClose: () => void;
}) {
  const t = useTranslations('applications.pipeline.error');
  const queryClient = useQueryClient();
  const completed = useRef(false);
  const [opened, setOpened] = useState<Opened | null>(null);
  const card = useQuery({
    ...candidateCardQuery(item.candidateId),
    staleTime: 0,
    refetchOnMount: 'always',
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
  const failure =
    opened || !settled
      ? null
      : card.isError
        ? 'loadFailed'
        : allowed
          ? null
          : 'stale';

  useEffect(() => {
    if (!failure) return;
    toast.error(t(failure), { id: `task:${item.applicationId}` });
    void queryClient.invalidateQueries({ queryKey: queryKeys.tasksMe() });
    onClose();
  }, [failure, item.applicationId, onClose, queryClient, t]);

  if (!opened) return null;
  return (
    <PipelineDialog
      kind={kind}
      onBehalf={false}
      openedVersion={opened.application.version}
      candidate={opened.candidate}
      application={application ?? opened.application}
      capture={current}
      onClose={onClose}
      onDone={() => {
        completed.current = true;
        onClose();
      }}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        const next = completed.current
          ? opener.closest('li')?.nextElementSibling?.querySelector('a')
          : opener;
        (next?.isConnected
          ? next
          : document.getElementById('my-tasks-heading')
        )?.focus();
      }}
    />
  );
}
