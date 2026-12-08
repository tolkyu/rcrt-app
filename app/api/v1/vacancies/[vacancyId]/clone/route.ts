import {
  vacancyDetailSchema,
  vacancyIdParamsSchema,
} from '@/lib/schemas/vacancy';
import { defineRoute } from '@/server/http/route';
import { cloneVacancy } from '@/server/services/vacancy-clone';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/vacancies/{vacancyId}/clone',
    operationId: 'cloneVacancy',
    permission: 'vacancy.read',
    requireGrant: 'vacancy.create',
    idempotent: true,
    summary:
      'Clone a readable vacancy of any status into a new private DRAFT of the caller (D154, D92). Copied: title, position (even an inactive one, to be replaced before publishing), headcount, level, work format, employment type, location, salary range and currency, rich-text description and requirements, and the probation length when the caller may set it (else the default). Never copied: status, urgency (reset to normal), Team Lead, recruiters, dates, applications, counters, history. A Recruiter is auto-assigned to the draft like on creation. 201 also for an idempotent replay; a source the caller cannot read or a malformed id is 404; a caller who may not author in the source vertical is 403; 409 `DRAFT_LIMIT_REACHED` or `IDEMPOTENCY_KEY_REUSED`; 429 after 30 writes per user per minute or the daily creation cap',
    tags: ['Vacancies'],
    params: vacancyIdParamsSchema,
    response: vacancyDetailSchema,
    successStatus: 201,
    errors: [403, 404, 409, 429],
  },
  (ctx, { params, idempotencyKey }) =>
    cloneVacancy(ctx, params.vacancyId, idempotencyKey),
);
