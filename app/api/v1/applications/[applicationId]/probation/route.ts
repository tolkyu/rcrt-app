import { applicationIdParamsSchema } from '@/lib/schemas/application';
import { probationViewSchema } from '@/lib/schemas/probation';
import { defineRoute } from '@/server/http/route';
import { getApplicationProbation } from '@/server/services/probation-read';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/applications/{applicationId}/probation',
    operationId: 'getApplicationProbation',
    permission: 'application.read',
    summary:
      'Read the probation block of an application (PROB-01..09, ADR-030 §7): planned first day, dates, progress, reason, latest probation comment and the actions of the caller on this application. Never cached; no salary. 404 for an application the caller cannot read',
    tags: ['Probation'],
    params: applicationIdParamsSchema,
    response: probationViewSchema,
    errors: [404],
  },
  (ctx, { params }) => getApplicationProbation(ctx, params.applicationId),
);
