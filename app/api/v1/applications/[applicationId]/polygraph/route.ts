import { applicationIdParamsSchema } from '@/lib/schemas/application';
import {
  polygraphPlanningReadSchema,
  polygraphReadQuerySchema,
} from '@/lib/schemas/polygraph-read';
import { defineRoute } from '@/server/http/route';
import { getApplicationPolygraph } from '@/server/services/polygraph-read';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/applications/{applicationId}/polygraph',
    operationId: 'getApplicationPolygraph',
    permission: 'application.read',
    summary:
      'Read the latest polygraph and available actions (POLY-05, D258). Authorized HR, Head HR and Admin also read all attempts and protected revisions. Other application readers receive a neutral state and a result only after review. Opt in with includePlanning=true for schedule prefill when SCHEDULE is available and a ready-message descriptor for eligible polygraph.message readers before the scheduled start, and the time of that session for the cancellation text, also on a cancelled vacancy (POLY-02, D244, D248); none of these fields is present by default. Inaccessible, unknown or deleted applications return 404',
    tags: ['Polygraph'],
    params: applicationIdParamsSchema,
    query: polygraphReadQuerySchema,
    response: polygraphPlanningReadSchema,
    errors: [404],
  },
  (ctx, { params, query }) =>
    getApplicationPolygraph(
      ctx,
      params.applicationId,
      query.includePlanning === 'true',
    ),
);
