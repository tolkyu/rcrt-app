import type { QueryClient } from '@tanstack/react-query';
import { apiRequest } from './api-client';
import type { CandidateCreateBody } from './candidate-form-parse';
import { queryKeys } from './query-keys';
import { candidateCardSchema } from './schemas/candidate-card';
import { possibleDuplicatesSchema } from './schemas/candidate-possible-duplicate';

export { parseCandidateForm } from './candidate-form-parse';
export { classifyCandidateFailure } from './candidate-form-failure';
export { createAttemptKeys } from './vacancy-create-result';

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
