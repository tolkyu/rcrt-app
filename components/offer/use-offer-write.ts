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
import type {
  CreateOfferVersionInput,
  UpdateOfferDraftInput,
} from '@/lib/schemas/offer';
import type { OfferAccess } from './candidate-offer';

export type OfferWriteRequest =
  | { readonly method: 'POST'; readonly body: CreateOfferVersionInput }
  | { readonly method: 'PATCH'; readonly body: UpdateOfferDraftInput };

const PATHS = { POST: 'versions', PATCH: 'draft' } as const;

export function useOfferWrite({
  candidateId,
  applicationId,
  vacancyId,
  access,
  onStored,
  onSaved,
  onRefused,
}: {
  candidateId: string;
  applicationId: string;
  vacancyId: string;
  access: OfferAccess;
  onStored: () => void;
  onSaved: () => void;
  onRefused: (failure: PipelineFailure, error: unknown) => void;
}) {
  const client = useQueryClient();
  const { mountedRef, tryLock, release } = useSubmissionLock();
  const attempts = useRef(createAttemptKeys());
  const [pending, setPending] = useState(false);
  const submit = async ({ method, body }: OfferWriteRequest) => {
    if (!access.enabled() || !tryLock()) return;
    const capture = access.capture();
    const current = () => mountedRef.current && capture.isCurrent();
    setPending(true);
    try {
      const { applicationSchema } = await import('@/lib/schemas/application');
      if (!current()) return;
      await apiRequest(
        `/applications/${encodeURIComponent(applicationId)}/offer/${PATHS[method]}`,
        {
          method,
          body,
          headers: { 'Idempotency-Key': attempts.current.keyFor(body) },
          schema: applicationSchema,
        },
      );
      attempts.current.reset();
      onStored();
      refreshApplicationCaches(client, candidateId, vacancyId);
      if (current()) onSaved();
    } catch (error) {
      if (error instanceof ApiError && error.status < 500)
        attempts.current.reset();
      const failure = classifyPipelineFailure(error);
      if (failure !== 'network')
        refreshApplicationCaches(client, candidateId, vacancyId);
      if (current()) onRefused(failure, error);
    } finally {
      release();
      if (mountedRef.current) setPending(false);
    }
  };
  return { pending, submit };
}
