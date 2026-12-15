import type { QueryClient } from '@tanstack/react-query';
import type { FieldErrors } from 'react-hook-form';
import { apiRequest } from './api-client';
import type {
  CandidateFormErrors,
  CandidateFormValues,
  CandidateSummaryState,
  StoredCandidate,
} from './candidate-form';
import {
  parseCandidateEdit,
  parseCandidateForm,
  type CandidateBaseline,
  type CandidateCreateBody,
  type CandidatePatch,
} from './candidate-form-parse';
import { queryKeys } from './query-keys';
import { candidateCardSchema } from './schemas/candidate-card';
import { updateCandidateSchema } from './schemas/candidate-edit';
import { possibleDuplicatesSchema } from './schemas/candidate-possible-duplicate';
import { meSchema } from './schemas/me';

export { parseCandidateEdit, parseCandidateForm };
export { classifyCandidateFailure } from './candidate-form-failure';
export { createAttemptKeys } from './vacancy-create-result';

export function resolveCandidateForm(
  values: CandidateFormValues,
  summary: CandidateSummaryState,
  sourcer: boolean,
) {
  return resolved(
    values,
    parseCandidateForm(values, summary, { sourcer, now: new Date() }),
  );
}

export function resolveCandidateEdit(
  values: CandidateFormValues,
  summary: CandidateSummaryState,
  baseline: CandidateBaseline,
) {
  return resolved(
    values,
    parseCandidateEdit(values, summary, baseline, new Date()),
  );
}

function resolved(
  values: CandidateFormValues,
  parsed: { ok: true } | { ok: false; errors: CandidateFormErrors },
) {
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
  refreshNamed(queryClient);
  return card;
}

export async function updateCandidate(
  queryClient: QueryClient,
  id: string,
  body: CandidatePatch,
) {
  await apiRequest(`/candidates/${id}`, {
    method: 'PATCH',
    body,
    schema: candidateCardSchema,
  });
  queryClient
    .invalidateQueries({ queryKey: queryKeys.candidate(id) })
    .catch(() => undefined);
  refreshNamed(queryClient);
  queryClient
    .invalidateQueries({
      predicate: ({ queryKey }) =>
        queryKey[0] === queryKeys.vacancyAll()[0] &&
        queryKey[2] === 'applications',
    })
    .catch(() => undefined);
}

function refreshNamed(queryClient: QueryClient) {
  for (const queryKey of [
    queryKeys.candidatesAll(),
    queryKeys.globalSearchAll(),
  ])
    queryClient.invalidateQueries({ queryKey }).catch(() => undefined);
}

export async function readCandidateVersion(id: string) {
  const card = await apiRequest(`/candidates/${id}`, {
    schema: candidateCardSchema,
  });
  return card.version;
}

export function patchIsStored(
  { expectedVersion, ...sent }: CandidatePatch,
  stored: StoredCandidate,
) {
  const keys = Object.keys(sent) as (keyof typeof sent)[];
  const current = updateCandidateSchema.safeParse({
    expectedVersion,
    ...Object.fromEntries(keys.map((key) => [key, stored[key]])),
  });
  const wanted = updateCandidateSchema.safeParse({ expectedVersion, ...sent });
  return (
    current.success &&
    wanted.success &&
    keys.every((key) => sameValue(wanted.data[key], current.data[key]))
  );
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((key) =>
    sameValue(
      (a as Record<string, unknown>)[key],
      (b as Record<string, unknown>)[key],
    ),
  );
}
