import { ApiError } from './api-client';
import type {
  CandidateFormErrorCode,
  CandidateFormErrors,
  CandidateFormField,
} from './candidate-form';
import { PATH_FIELDS, codeFor } from './candidate-form-parse';

export type CandidateFailure =
  | { readonly type: 'fields'; readonly errors: CandidateFormErrors }
  | { readonly type: 'duplicate'; readonly candidateId: string | null }
  | { readonly type: 'keyReused' }
  | { readonly type: 'stale' }
  | { readonly type: 'gone' }
  | { readonly type: 'session' }
  | { readonly type: 'rateLimited' }
  | { readonly type: 'forbidden' }
  | { readonly type: 'network' }
  | { readonly type: 'failed' };

const SERVER_CODES: Readonly<Record<string, CandidateFormErrorCode>> = {
  'body.sourcerId:required': 'sourcerRequired',
  'body.sourcerId:not_eligible': 'sourcerInvalid',
  'body.consentGivenOn:future_date': 'consentFuture',
};

export function classifyCandidateFailure(error: unknown): CandidateFailure {
  if (!(error instanceof ApiError)) return { type: 'network' };
  if (error.code === 'DUPLICATE_CANDIDATE')
    return {
      type: 'duplicate',
      candidateId:
        error.details.match === 'VISIBLE'
          ? (error.details.candidateId ?? null)
          : null,
    };
  if (error.code === 'IDEMPOTENCY_KEY_REUSED') return { type: 'keyReused' };
  if (error.code === 'STALE_STATE') return { type: 'stale' };
  if (error.status === 401) return { type: 'session' };
  if (error.status === 403) return { type: 'forbidden' };
  if (error.status === 404) return { type: 'gone' };
  if (error.status === 429) return { type: 'rateLimited' };
  if (error.status === 400) {
    const errors: CandidateFormErrors = {};
    for (const { path, code } of error.fieldErrors) {
      const [, name, ...rest] = path.split('.');
      const field: CandidateFormField | undefined = PATH_FIELDS[name ?? ''];
      if (field)
        errors[field] ??=
          SERVER_CODES[`${path}:${code}`] ??
          codeFor(field, {
            path: [name ?? '', ...rest],
            message: code,
          });
    }
    if (Object.keys(errors).length > 0) return { type: 'fields', errors };
  }
  return { type: 'failed' };
}
