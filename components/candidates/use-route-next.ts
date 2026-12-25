'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useSubmissionLock } from '@/components/vacancies/use-submission-lock';
import { ApiError, apiRequest, isSessionLoss } from '@/lib/api-client';
import { refreshApplicationCaches } from '@/lib/application-refresh';
import { queryKeys } from '@/lib/query-keys';
import type { RouteToNextTeamLeadInput } from '@/lib/schemas/routing';

export interface RouteNextTarget {
  candidateId: string;
  applicationId: string;
  vacancyId: string;
  capture: () => { isCurrent: () => boolean };
  onRouted: (applicationId: string) => void;
}

export function useRouteNext({
  candidateId,
  applicationId,
  vacancyId,
  capture,
  onRouted,
}: RouteNextTarget) {
  const queryClient = useQueryClient();
  const { busyRef, tryLock, release } = useSubmissionLock();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const attempt = useRef<{ signature: string; key: string } | null>(null);
  const card = { queryKey: queryKeys.candidate(candidateId) };

  const run = async (body: RouteToNextTeamLeadInput) => {
    const signature = JSON.stringify(body);
    if (attempt.current?.signature !== signature)
      attempt.current = { signature, key: crypto.randomUUID() };
    const { key } = attempt.current;
    const access = capture();
    let routed: { id: string; vacancyId: string };
    try {
      const { applicationSchema } = await import('@/lib/schemas/application');
      await queryClient.cancelQueries(card);
      routed = await apiRequest(
        `/applications/${encodeURIComponent(applicationId)}/route-next`,
        {
          method: 'POST',
          body,
          headers: { 'Idempotency-Key': key },
          schema: applicationSchema,
        },
      );
    } catch (failure) {
      if (failure instanceof ApiError) attempt.current = null;
      if (isSessionLoss(failure) || access.isCurrent())
        refreshApplicationCaches(queryClient, candidateId, vacancyId);
      setError(failure);
      setPending(false);
      release();
      return;
    }
    attempt.current = null;
    try {
      await queryClient.refetchQueries(card);
      if (access.isCurrent()) onRouted(routed.id);
    } finally {
      refreshApplicationCaches(
        queryClient,
        candidateId,
        vacancyId,
        routed.vacancyId,
      );
    }
  };

  const submit = (body: RouteToNextTeamLeadInput) => {
    if (busyRef.current || !tryLock()) return;
    setPending(true);
    setError(null);
    run(body).catch((failure: unknown) => {
      setError(failure);
      setPending(false);
      release();
    });
  };

  return { pending, error, submit };
}
