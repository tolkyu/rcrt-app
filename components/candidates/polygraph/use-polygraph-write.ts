'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useSubmissionLock } from '@/components/vacancies/use-submission-lock';
import { ApiError, apiRequest } from '@/lib/api-client';
import { refreshApplicationCaches } from '@/lib/application-refresh';
import { createAttemptKeys } from '@/lib/attempt-keys';
import type { PolygraphAccess } from './candidate-polygraph';

export interface PolygraphWriteTarget<Failure extends string> {
  candidateId: string;
  applicationId: string;
  vacancyId: string;
  access: PolygraphAccess;
  onDone: () => void;
  onStale?: (() => void) | undefined;
  onPending?: ((pending: boolean, refusal?: Failure) => void) | undefined;
  fieldFailures?: Readonly<Record<string, Failure>>;
  codeFailures?: Readonly<Record<string, Failure>>;
}

export function usePolygraphWrite<Failure extends string = never>(
  command:
    | 'assign'
    | 'schedule'
    | 'no-show'
    | 'result'
    | 'return'
    | 'review'
    | 'retake',
  {
    candidateId,
    applicationId,
    vacancyId,
    access,
    onDone,
    onStale,
    onPending,
    fieldFailures,
    codeFailures,
  }: PolygraphWriteTarget<Failure>,
) {
  const client = useQueryClient();
  const { mountedRef, tryLock, release } = useSubmissionLock();
  const attempts = useRef(createAttemptKeys());
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<Failure | 'stale' | 'failed' | null>(
    null,
  );
  const submit = async (body: object) => {
    if (!access.enabled() || !tryLock()) return;
    const capture = access.capture();
    const current = () => mountedRef.current && capture.isCurrent();
    setPending(true);
    setFailure(null);
    onPending?.(true);
    let refusal: Failure | undefined;
    try {
      const { applicationSchema } = await import('@/lib/schemas/application');
      if (!current()) return;
      await apiRequest(
        `/applications/${encodeURIComponent(applicationId)}/polygraph/${command}`,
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
      if (
        error instanceof ApiError &&
        error.status < 500 &&
        error.status !== 429
      )
        attempts.current.reset();
      if (!current()) return;
      const field =
        error instanceof ApiError
          ? (codeFailures?.[error.code] ??
            error.fieldErrors
              .map(({ code }) => fieldFailures?.[code])
              .find((value) => value !== undefined))
          : undefined;
      if (field !== undefined) {
        refusal = field;
        setFailure(field);
      } else if (
        error instanceof ApiError &&
        [403, 404, 409].includes(error.status)
      ) {
        setFailure('stale');
        onStale?.();
      } else setFailure('failed');
    } finally {
      refreshApplicationCaches(client, candidateId, vacancyId);
      release();
      if (mountedRef.current) {
        setPending(false);
        onPending?.(false, refusal);
      }
    }
  };
  return { pending, failure, submit, clearFailure: () => setFailure(null) };
}
