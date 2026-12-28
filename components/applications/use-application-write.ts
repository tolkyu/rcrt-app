'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useSubmissionLock } from '@/components/vacancies/use-submission-lock';
import { ApiError, apiRequest } from '@/lib/api-client';
import {
  classifyPipelineFailure,
  type PipelineFailure,
} from '@/lib/application-pipeline';
import { refreshApplicationCaches } from '@/lib/application-refresh';
import { createAttemptKeys } from '@/lib/attempt-keys';

export interface ApplicationWriteRequest {
  readonly route: string;
  readonly method: 'POST' | 'PATCH';
  readonly body: object;
}

export interface ApplicationWriteOptions {
  candidateId: string;
  applicationId: string;
  vacancyId: string;
  access: {
    enabled: () => boolean;
    capture: () => { isCurrent: () => boolean };
  };
  onStored?: (() => void) | undefined;
  onSaved: () => void;
  onRefused: (failure: PipelineFailure, error: unknown) => void;
}

export function useApplicationWrite({
  candidateId,
  applicationId,
  vacancyId,
  access,
  onStored,
  onSaved,
  onRefused,
}: ApplicationWriteOptions) {
  const client = useQueryClient();
  const { mountedRef, tryLock, release } = useSubmissionLock();
  const attempts = useRef(createAttemptKeys());
  const [pending, setPending] = useState(false);
  const submit = async ({ route, method, body }: ApplicationWriteRequest) => {
    if (!access.enabled() || !tryLock()) return;
    const capture = access.capture();
    const current = () => mountedRef.current && capture.isCurrent();
    setPending(true);
    try {
      const { applicationSchema } = await import('@/lib/schemas/application');
      if (!current()) return;
      await apiRequest(
        `/applications/${encodeURIComponent(applicationId)}/${route}`,
        {
          method,
          body,
          headers: { 'Idempotency-Key': attempts.current.keyFor(body) },
          schema: applicationSchema,
        },
      );
      attempts.current.reset();
      onStored?.();
      refreshApplicationCaches(client, candidateId, vacancyId);
      if (current()) onSaved();
    } catch (error) {
      const limited = error instanceof ApiError && error.status === 429;
      if (error instanceof ApiError && error.status < 500 && !limited)
        attempts.current.reset();
      const failure = classifyPipelineFailure(error);
      if (failure !== 'network' && !limited)
        refreshApplicationCaches(client, candidateId, vacancyId);
      if (current()) onRefused(failure, error);
    } finally {
      release();
      if (mountedRef.current) setPending(false);
    }
  };
  return { pending, submit };
}
