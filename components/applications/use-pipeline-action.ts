'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useLayoutEffect, useRef, useState } from 'react';
import { useSubmissionLock } from '@/components/vacancies/use-submission-lock';
import { isSessionLoss } from '@/lib/api-client';
import { refreshApplicationCaches } from '@/lib/application-refresh';
import { refusedTexts } from '@/lib/reason-refusals';
import {
  classifyPipelineFailure,
  pipelineRequest,
  RETIRING_FAILURES,
  type PipelineBodies,
  type PipelineFailure,
  type PipelineKind,
} from '@/lib/application-pipeline';
import { queryKeys } from '@/lib/query-keys';
import type { ApplicationDto } from '@/lib/schemas/application';

const REFRESHING_FAILURES: readonly PipelineFailure[] = [
  'onHold',
  'notOpen',
  'noTeamLead',
  'polygraphRequired',
];

export interface PipelineActionOptions<K extends PipelineKind> {
  kind: K;
  candidateId: string;
  applicationId: string;
  vacancyId: string;
  capture: () => { isCurrent: () => boolean };
  retire: (failure: PipelineFailure) => void;
  onDone: (application: ApplicationDto) => void;
  onCommitted?: (application: ApplicationDto) => void;
  onWriteFailed?: (() => void) | undefined;
  onRefused?: (texts: Partial<Record<string, string>>) => boolean;
}

export function usePipelineAction<K extends PipelineKind>({
  kind,
  candidateId,
  applicationId,
  vacancyId,
  capture,
  retire,
  onDone,
  onCommitted,
  onWriteFailed,
  onRefused,
}: PipelineActionOptions<K>) {
  const queryClient = useQueryClient();
  const { mountedRef, busyRef, tryLock } = useSubmissionLock();
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<PipelineFailure | null>(null);
  const attempt = useRef<{ signature: string; key: string } | null>(null);
  const generation = useRef(0);
  useLayoutEffect(
    () => () => {
      generation.current += 1;
      attempt.current = null;
    },
    [],
  );

  const release = () => {
    busyRef.current = false;
    if (mountedRef.current) setPending(false);
  };
  const refresh = () =>
    refreshApplicationCaches(queryClient, candidateId, vacancyId);

  const run = async (body: PipelineBodies[K]) => {
    const signature = JSON.stringify(body);
    const frozen =
      attempt.current?.signature === signature
        ? attempt.current
        : { signature, key: crypto.randomUUID() };
    attempt.current = frozen;
    const access = capture();
    const operation = generation.current;
    const current = () =>
      mountedRef.current &&
      operation === generation.current &&
      access.isCurrent();
    const cancelCard = () =>
      queryClient.cancelQueries({ queryKey: queryKeys.candidate(candidateId) });
    let result: ApplicationDto;
    try {
      if (current()) await cancelCard();
      if (!current()) {
        attempt.current = null;
        onWriteFailed?.();
        release();
        return;
      }
      result = await pipelineRequest(
        applicationId,
        kind,
        body,
        frozen.key,
        current,
      );
    } catch (error) {
      onWriteFailed?.();
      if (!current()) {
        attempt.current = null;
        release();
        return;
      }
      const next = classifyPipelineFailure(error);
      if (!['network', 'failed', 'rateLimited'].includes(next))
        attempt.current = null;
      const retiring = isSessionLoss(error) || RETIRING_FAILURES.includes(next);
      if (retiring || REFRESHING_FAILURES.includes(next)) refresh();
      if (retiring) retire(next);
      else if (!onRefused?.(refusedTexts(error, body))) setFailure(next);
      release();
      return;
    }
    attempt.current = null;
    let showSuccess = false;
    try {
      await cancelCard();
      showSuccess = current();
    } finally {
      refresh();
    }
    onCommitted?.(result);
    if (showSuccess && current()) onDone(result);
  };

  const submit = (body: PipelineBodies[K]) => {
    if (!tryLock()) return;
    setPending(true);
    setFailure(null);
    run(body).catch(() => {
      onWriteFailed?.();
      release();
    });
  };

  return { pending, failure, submit };
}
