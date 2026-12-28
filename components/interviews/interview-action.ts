'use client';

import { useFormatter } from 'next-intl';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { PipelineDialogProps } from '@/components/applications/pipeline-dialog-types';
import {
  usePipelineAction,
  type PipelineActionOptions,
} from '@/components/applications/use-pipeline-action';
import type { InterviewKind } from '@/lib/application-pipeline';
import { queryKeys } from '@/lib/query-keys';

export const SLOT_AT = {
  weekday: 'short',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
} as const;

const WHEN = {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
} as const;

export function useInterviewWhen() {
  const format = useFormatter();
  return (iso: string) => format.dateTime(new Date(iso), WHEN);
}

export function useInterviewAction<K extends InterviewKind>(
  kind: K,
  {
    candidate,
    application,
    capture,
    retire,
  }: Pick<
    PipelineDialogProps,
    'candidate' | 'application' | 'capture' | 'retire'
  >,
  onDone: PipelineActionOptions<K>['onDone'],
  onCommitted?: PipelineActionOptions<K>['onCommitted'],
  onRefused?: PipelineActionOptions<K>['onRefused'],
) {
  return usePipelineAction({
    kind,
    candidateId: candidate.id,
    applicationId: application.id,
    vacancyId: application.vacancy.id,
    capture,
    retire,
    onDone,
    ...(onCommitted ? { onCommitted } : {}),
    ...(onRefused ? { onRefused } : {}),
  });
}

export function useDraft(applicationId: string, kind: InterviewKind) {
  const client = useQueryClient();
  const key = queryKeys.interviewDraft(applicationId, kind);
  const [text, setText] = useState(
    () => client.getQueryData<string>(key) ?? '',
  );
  return {
    text,
    setText: (next: string) => {
      setText(next);
      client.setQueryDefaults(key, { gcTime: Infinity });
      client.setQueryData(key, next);
    },
    clear: () => client.removeQueries({ queryKey: key }),
  };
}
