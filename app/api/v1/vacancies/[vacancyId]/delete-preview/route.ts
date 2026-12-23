import { vacancyIdParamsSchema } from '@/lib/schemas/vacancy';
import { vacancyDeletePreviewSchema } from '@/lib/schemas/vacancy-delete';
import { defineRoute } from '@/server/http/route';
import { previewVacancyDelete } from '@/server/services/vacancy-delete';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/vacancies/{vacancyId}/delete-preview',
    operationId: 'previewVacancyDelete',
    permission: 'vacancy.read',
    requireGrant: 'vacancy.delete',
    summary:
      'List what the delete dialog shows for a published vacancy (ARCH-03, D152): the `NEW` and `IN_WORK` applications the caller can read, each with its stored version and `decidable` (true for an application the caller may close: all in the vertical for Admin and Head Recruiter, only owned ones for a Recruiter). The answer also has an opaque `baseline` of every application of the vacancy, and `moveTargets`. The delete must send the `baseline` back (D164); `moveTargets` is only offered for the choice and is not sent back. Applications the caller cannot read are never listed, counted or hinted at (VIS-02). 403 without the grant or, for a Recruiter, on a vacancy they did not initiate or one with an application that ever went past `NEW`; 404 for a vacancy the caller cannot read; 409 `VACANCY_HAS_ACTIVE_APPLICATIONS` when any application ever went past `IN_WORK`, also a closed one (D163), `VACANCY_IS_DRAFT` for a draft (use `DELETE /vacancies/{vacancyId}`)',
    tags: ['Vacancies'],
    params: vacancyIdParamsSchema,
    response: vacancyDeletePreviewSchema,
    errors: [403, 404, 409],
  },
  (ctx, { params }) => previewVacancyDelete(ctx, params.vacancyId),
);
