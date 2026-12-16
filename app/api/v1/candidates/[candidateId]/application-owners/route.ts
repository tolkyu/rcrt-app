import { applicationOwnersSchema } from '@/lib/schemas/application';
import { candidateIdParamsSchema } from '@/lib/schemas/candidate-card';
import { defineRoute } from '@/server/http/route';
import { listApplicationOwners } from '@/server/services/application-owners';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/candidates/{candidateId}/application-owners',
    operationId: 'listApplicationOwners',
    permission: 'application.read',
    requireGrant: 'application.create',
    summary:
      'Recruiters who may own a new application of the candidate: active, activated Recruiters and Head Recruiters of the candidate vertical, by name (D142, D148); `defaultOwnerId` is the caller when the caller is in that list, else null (D172). 403 without the right to add in that vertical, 404 for a candidate the caller may not open',
    tags: ['Applications'],
    params: candidateIdParamsSchema,
    response: applicationOwnersSchema,
    errors: [403, 404],
  },
  (ctx, { params }) => listApplicationOwners(ctx, params.candidateId),
);
