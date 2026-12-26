import { applicationIdParamsSchema } from '@/lib/schemas/application';
import { polygraphReadSchema } from '@/lib/schemas/polygraph-read';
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
      'Read the latest polygraph and available actions (POLY-05, D258). Authorized HR, Head HR and Admin also read all attempts and protected revisions. Other application readers receive a neutral state and a result only after review. Inaccessible, unknown or deleted applications return 404',
    tags: ['Polygraph'],
    params: applicationIdParamsSchema,
    response: polygraphReadSchema,
    errors: [404],
  },
  (ctx, { params }) => getApplicationPolygraph(ctx, params.applicationId),
);
