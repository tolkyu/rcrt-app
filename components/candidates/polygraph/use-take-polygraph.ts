'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useSubmissionLock } from '@/components/vacancies/use-submission-lock';
import { ApiError, apiRequest } from '@/lib/api-client';
import { refreshApplicationCaches } from '@/lib/application-refresh';
import { createAttemptKeys } from '@/lib/attempt-keys';
import { queryKeys } from '@/lib/query-keys';
import type { Me } from '@/lib/schemas/me';
import type { PolygraphAccess } from './candidate-polygraph';

export function useTakePolygraph(
  candidateId: string,
  applicationId: string,
  vacancyId: string,
  access: PolygraphAccess,
  onDone: () => void,
  onStale?: () => void,
) {
  const client = useQueryClient();
  const { mountedRef, tryLock, release } = useSubmissionLock();
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<
    'stale' | 'notEligible' | 'failed' | null
  >(null);
  const attempts = useRef(createAttemptKeys());
  const submit = async (expectedVersion: number, hrUserId?: string) => {
    if (!access.enabled() || !tryLock()) return;
    const capture = access.capture();
    const current = () => mountedRef.current && capture.isCurrent();
    const actorId =
      hrUserId ?? client.getQueryData<Me>(queryKeys.me())?.user.id;
    if (!actorId) {
      release();
      return;
    }
    setPending(true);
    setFailure(null);
    const body = { expectedVersion, hrUserId: actorId };
    try {
      const { applicationSchema } = await import('@/lib/schemas/application');
      if (!current()) return;
      await apiRequest(
        `/applications/${encodeURIComponent(applicationId)}/polygraph/assign`,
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
      if (
        current() &&
        error instanceof ApiError &&
        [403, 404, 409].includes(error.status)
      )
        onStale?.();
      if (current())
        setFailure(
          error instanceof ApiError &&
            error.fieldErrors.some(({ code }) => code === 'not_eligible')
            ? 'notEligible'
            : error instanceof ApiError &&
                [403, 404, 409].includes(error.status)
              ? 'stale'
              : 'failed',
        );
    } finally {
      refreshApplicationCaches(client, candidateId, vacancyId);
      release();
      if (mountedRef.current) setPending(false);
    }
  };
  return { pending, failure, submit };
}
