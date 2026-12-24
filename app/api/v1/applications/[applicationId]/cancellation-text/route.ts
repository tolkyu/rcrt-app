import { applicationIdParamsSchema } from '@/lib/schemas/application';
import { cancellationTextSchema } from '@/lib/schemas/cancellation-text';
import { getCancellationText } from '@/server/services/cancellation-text';
import { hasAnyGrant } from '@/server/authz/can';
import { defineRoute } from '@/server/http/route';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/applications/{applicationId}/cancellation-text',
    operationId: 'getCancellationText',
    permission: 'application.read',
    hideUnless: (auth) => hasAnyGrant(auth, 'application.read'),
    summary:
      'Ready text after a cancelled Team Lead interview whose time is still ahead, else `text: null` (D202, D209), for Admin, Head Recruiter of the vertical and the Recruiter who owns the application. Never cached. 403 for Team Lead, Head HR, HR and a reader without write scope; 404 for Finance and for an application the caller cannot read',
    tags: ['Applications'],
    params: applicationIdParamsSchema,
    response: cancellationTextSchema,
    errors: [403, 404],
  },
  (ctx, { params }) => getCancellationText(ctx, params.applicationId),
);
