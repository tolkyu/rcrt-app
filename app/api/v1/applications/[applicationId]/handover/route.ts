import {
  applicationIdParamsSchema,
  applicationSchema,
} from '@/lib/schemas/application';
import { defineRoute } from '@/server/http/route';
import { finalizeHandover } from '@/server/services/application-handover';

export const dynamic = 'force-dynamic';
export const POST = defineRoute(
  {
    method: 'POST',
    path: '/applications/{applicationId}/handover',
    operationId: 'finalizeHandover',
    permission: 'application.read',
    summary:
      'Finish the hand-over of a Team Lead decline (D179, D180): any reader of the application may call it. Once `handover_due_at` has passed and `handover_at` is empty it sets `handover_at` and writes the system event `application.handed_over`; before that, after it, or when the application is not `REJECTED` (also after an undo) it changes nothing. No body and no `Idempotency-Key`; every call answers 200 with the current application. After a Team Lead rejection the same transaction routes the candidate (ROUTE-03..09): a successor application at `SUBMITTED_TO_TL` for the next Team Lead, or a stored offer to pick one, or nothing; the response is always the old application. 404 for an application the caller cannot read; 409 `STALE_STATE` (the group changed while it was being locked, call again) or `ACTIVE_APPLICATION_IN_GROUP`; 429 `RATE_LIMITED`',
    tags: ['Applications'],
    params: applicationIdParamsSchema,
    response: applicationSchema,
    errors: [404, 409, 429],
  },
  (ctx, { params }) => finalizeHandover(ctx, params.applicationId),
);
