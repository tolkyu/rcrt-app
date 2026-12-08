import {
  candidateCardSchema,
  candidateIdParamsSchema,
} from '@/lib/schemas/candidate-card';
import {
  clearFormerEmployeeSchema,
  setFormerEmployeeSchema,
} from '@/lib/schemas/candidate-flag';
import { defineRoute } from '@/server/http/route';
import {
  clearFormerEmployee,
  setFormerEmployee,
} from '@/server/services/candidate-flag';

export const dynamic = 'force-dynamic';
export const PUT = defineRoute(
  {
    method: 'PUT',
    path: '/candidates/{candidateId}/former-employee',
    operationId: 'setCandidateFormerEmployee',
    permission: 'candidate.read',
    requireGrant: 'candidate.bonus_flags.set',
    summary:
      'Mark the candidate as a former employee with the mandatory leave date (CAND-05, D66, D158): Admin, Head Recruiter of the vertical and the Recruiter who sourced or owns the candidate; 403 for a caller without that grant, 404 for a candidate the caller may not open. `leftOn` is a Kyiv calendar date, a future one answers 400 `future_date`. `expectedVersion` is the card `version`: a different current version answers 409 `STALE_STATE`. The same flag with the same date writes nothing and answers 200; another date on a set flag answers 409 `FORMER_EMPLOYEE_ALREADY_SET` (only an Admin can clear it first). A change bumps the version by 1, writes `candidate.flag_set` with no values and an audit row; 429 `RATE_LIMITED` after 30 candidate writes per user per minute',
    tags: ['Candidates'],
    params: candidateIdParamsSchema,
    body: setFormerEmployeeSchema,
    response: candidateCardSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body }) => setFormerEmployee(ctx, params.candidateId, body),
);

export const DELETE = defineRoute(
  {
    method: 'DELETE',
    path: '/candidates/{candidateId}/former-employee',
    operationId: 'clearCandidateFormerEmployee',
    permission: 'candidate.read',
    summary:
      'Clear the former-employee flag (CAND-05, D66): Admin at aal2 only, with a mandatory multi-line `reason`. Admin at aal1 answers 401 `MFA_REQUIRED`; Head Recruiter, Recruiter and every other role answer 403, an Admin who is the candidate sourcer or owner, or sourcer or owner of any of its applications, answers 403 `SELF_BENEFIT_FORBIDDEN` (DG-19). `expectedVersion` must match (409 `STALE_STATE`). A flag that is not set writes nothing and answers 200. A clear bumps the version by 1, writes `candidate.flag_cleared` with the reason only in the purgeable side row, and an audit row',
    tags: ['Candidates'],
    params: candidateIdParamsSchema,
    body: clearFormerEmployeeSchema,
    response: candidateCardSchema,
    errors: [400, 401, 403, 404, 409, 429],
  },
  (ctx, { params, body }) => clearFormerEmployee(ctx, params.candidateId, body),
);
