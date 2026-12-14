import {
  vacancyDeletedSchema,
  vacancyIdParamsSchema,
} from '@/lib/schemas/vacancy';
import { deleteVacancySchema } from '@/lib/schemas/vacancy-delete';
import { defineRoute } from '@/server/http/route';
import { deleteVacancy } from '@/server/services/vacancy-delete';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/vacancies/{vacancyId}/delete',
    operationId: 'deleteVacancy',
    permission: 'vacancy.read',
    requireGrant: 'vacancy.delete',
    idempotent: true,
    summary:
      'Soft-delete a published vacancy and resolve its `NEW` applications in one transaction (ARCH-03, D13, D152). `applications` carries one decision for every listed application the caller may decide: `POOL` (closes it as `REJECTED` with the system reason `VACANCY_DELETED` «Вакансію видалено», so the candidate returns to the talent pool) or `REJECT` with an offered reason (T23). `readOnlyApplications` echoes the listed ones the caller may not decide (readable but not owned by a Recruiter); they go to the pool, and so do the ones the caller cannot read. `baseline` is the value from the delete preview and covers every application of the vacancy, also closed and unreadable ones (D164). Locks the candidates of all of them, then the vacancy, then the applications. Writes `application.stage_changed` and an audit row per application, decrements the `NEW` counters, then `vacancy.deleted` and one audit row. Afterwards the vacancy is 404 for everyone and its number is not reused. 400 `unknown_reason`/`required` at `body.applications.N.decision`; 403 without the grant, for a Recruiter on a vacancy he did not initiate or with an application that ever went past `NEW`, or for `REJECT` without the reject grant; 404 for a vacancy the caller cannot read; 409 `STALE_STATE` (the vacancy version changed, or any application of the vacancy appeared, changed or disappeared after the preview, also one the caller cannot read; the answer names nothing), `VACANCY_HAS_ACTIVE_APPLICATIONS` (any application that ever went past `NEW`, also a closed one, D163), `VACANCY_IS_DRAFT`, `IDEMPOTENCY_KEY_REUSED`; 429 after 30 writes per user per minute. A replay answers 200 with the stored result',
    tags: ['Vacancies'],
    params: vacancyIdParamsSchema,
    body: deleteVacancySchema,
    response: vacancyDeletedSchema,
    errors: [400, 403, 404, 409, 429],
  },
  (ctx, { params, body, idempotencyKey }) =>
    deleteVacancy(ctx, params.vacancyId, body, idempotencyKey),
);
