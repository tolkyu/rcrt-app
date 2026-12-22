import { applicationIdParamsSchema } from '@/lib/schemas/application';
import { applicationDetailSchema } from '@/lib/schemas/candidate-card';
import { defineRoute } from '@/server/http/route';
import { getApplication } from '@/server/services/application-read';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/applications/{applicationId}',
    operationId: 'getApplication',
    permission: 'application.read',
    summary:
      'Read one application the caller may open (CAND-04, PIPE-01): `version` for `expectedVersion`, the Team Lead `subState`, `onBehalf`, `actions[]` derived from the pipeline state machine for this caller now, and `screening` (notes and Team Lead summary) only for roles that may read them (Admin, Head Recruiter, the owner or sourcer Recruiter, the Team Lead of the application, Head HR and HR once it reached POLYGRAPH). The reject or decline comment and an earlier Team Lead reason are never returned. An application the caller may not open, or an unknown, malformed or deleted-candidate id, is the same 404',
    tags: ['Applications'],
    params: applicationIdParamsSchema,
    response: applicationDetailSchema,
    errors: [404],
  },
  (ctx, { params }) => getApplication(ctx, params.applicationId),
);
