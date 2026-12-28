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
  const { mountedRef, busyRef, tryLock, release } = useSubmissionLock();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const attempt = useRef<{ signature: string; key: string } | null>(null);
  const card = { queryKey: queryKeys.candidate(candidateId) };
  const finish = () => {
    release();
    if (mountedRef.current) setPending(false);
  };

  const run = async (body: RouteToNextTeamLeadInput) => {
    const signature = JSON.stringify(body);
    if (attempt.current?.signature !== signature)
      attempt.current = { signature, key: crypto.randomUUID() };
    const { key } = attempt.current;
    const access = capture();
    const current = () => mountedRef.current && access.isCurrent();
    let routed: { id: string; vacancyId: string };
    try {
      const { applicationSchema } = await import('@/lib/schemas/application');
      if (current()) await queryClient.cancelQueries(card);
      if (!current()) {
        attempt.current = null;
        finish();
        return;
      }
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
      const active = current();
      const answered =
        failure instanceof ApiError &&
        failure.status < 500 &&
        failure.status !== 429;
      if (!active || answered) attempt.current = null;
      if (isSessionLoss(failure) || active)
        refreshApplicationCaches(queryClient, candidateId, vacancyId);
      if (active) setError(failure);
      finish();
      return;
    }
    attempt.current = null;
    try {
      await queryClient.refetchQueries(card);
      if (access.isCurrent()) onRouted(routed.id);
      else finish();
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
    run(body).catch(finish);
  };

  return { pending, error, submit };
}
