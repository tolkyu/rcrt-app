'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useSubmissionLock } from '@/components/vacancies/use-submission-lock';
import { ApiError, apiRequest } from '@/lib/api-client';
import { refreshApplicationCaches } from '@/lib/application-refresh';
import { createAttemptKeys } from '@/lib/attempt-keys';
import type { SchedulePolygraphInput } from '@/lib/schemas/polygraph';
import type { PolygraphAccess } from './candidate-polygraph';

export function useSchedulePolygraph(
  candidateId: string,
  applicationId: string,
  vacancyId: string,
  access: PolygraphAccess,
  onDone: () => void,
  onStale: () => void,
) {
  const client = useQueryClient();
  const { mountedRef, tryLock, release } = useSubmissionLock();
  const attempts = useRef(createAttemptKeys());
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<
    'stale' | 'failed' | 'placeUnavailable' | 'unchanged' | 'timeInPast' | null
  >(null);
  const submit = async (body: SchedulePolygraphInput) => {
    if (!access.enabled() || !tryLock()) return;
    const capture = access.capture();
    const current = () => mountedRef.current && capture.isCurrent();
    setPending(true);
    setFailure(null);
    try {
      const { applicationSchema } = await import('@/lib/schemas/application');
      if (!current()) return;
      await apiRequest(
        `/applications/${encodeURIComponent(applicationId)}/polygraph/schedule`,
        {
          method: 'POST',
          body,
          headers: { 'Idempotency-Key': attempts.current.keyFor(body) },
          schema: applicationSchema,
        },
      );
      attempts.current.reset();
      if (current()) onDone();
    } catch (error) {
      if (error instanceof ApiError && error.status < 500)
        attempts.current.reset();
      if (!current()) return;
      const field = error instanceof ApiError ? error.fieldErrors : [];
      if (field.some(({ code }) => code === 'not_eligible'))
        setFailure('placeUnavailable');
      else if (field.some(({ code }) => code === 'nothing_changed'))
        setFailure('unchanged');
      else if (error instanceof ApiError && error.code === 'TIME_IN_PAST')
        setFailure('timeInPast');
      else if (
        error instanceof ApiError &&
        [403, 404, 409].includes(error.status)
      ) {
        setFailure('stale');
        onStale();
      } else setFailure('failed');
    } finally {
      refreshApplicationCaches(client, candidateId, vacancyId);
      release();
      if (mountedRef.current) setPending(false);
    }
  };
  return { pending, failure, submit, clearFailure: () => setFailure(null) };
}
