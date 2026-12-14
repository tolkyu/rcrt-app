import type { QueryClient } from '@tanstack/react-query';
import type { FieldErrors } from 'react-hook-form';
import { apiRequest } from './api-client';
import type {
  CandidateFormValues,
  CandidateSummaryState,
} from './candidate-form';
import {
  parseCandidateForm,
  type CandidateCreateBody,
} from './candidate-form-parse';
import { queryKeys } from './query-keys';
import { candidateCardSchema } from './schemas/candidate-card';
import { possibleDuplicatesSchema } from './schemas/candidate-possible-duplicate';
import { meSchema } from './schemas/me';

export { parseCandidateForm };
export { classifyCandidateFailure } from './candidate-form-failure';
export { createAttemptKeys } from './vacancy-create-result';

export function resolveCandidateForm(
  values: CandidateFormValues,
  summary: CandidateSummaryState,
  sourcer: boolean,
) {
  const parsed = parseCandidateForm(values, summary, {
    sourcer,
    now: new Date(),
  });
  if (parsed.ok) return { values, errors: {} };
  const errors: FieldErrors<CandidateFormValues> = Object.fromEntries(
    Object.entries(parsed.errors)
      .filter(([field]) => field !== 'summary')
      .map(([field, message]) => [field, { type: 'validate', message }]),
  );
  return { values: {}, errors };
}

export const isSameActor = (actorId: string) =>
  apiRequest('/me', { schema: meSchema, background: true }).then(
    (me) => me.user.id === actorId,
    () => false,
  );

export async function lookupPossibleDuplicates(body: CandidateCreateBody) {
  const { fullName, email, phone, linkedinUrl } = body;
  if (!email && !phone && !linkedinUrl) return [];
  const result = await apiRequest('/candidates/possible-duplicates', {
    method: 'POST',
    body: { fullName, email, phone, linkedinUrl },
    schema: possibleDuplicatesSchema,
  });
  return result.items;
}

export async function createCandidate(
  queryClient: QueryClient,
  body: CandidateCreateBody,
  key: string,
) {
  const card = await apiRequest('/candidates', {
    method: 'POST',
    body,
    headers: { 'Idempotency-Key': key },
    schema: candidateCardSchema,
  });
  queryClient
    .invalidateQueries({ queryKey: queryKeys.candidatesAll() })
    .catch(() => undefined);
  return card;
}
