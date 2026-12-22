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
      'Finish the hand-over of a Team Lead decline (D179, D180): any reader of the application may call it. Once `handover_due_at` has passed and `handover_at` is empty it sets `handover_at` and writes the system event `application.handed_over`; before that, after it, or when the application is not `REJECTED` (also after an undo) it changes nothing. No body and no `Idempotency-Key`; every call answers 200 with the current application. No routing runs in 3.1. 404 for an application the caller cannot read; 429 `RATE_LIMITED`',
    tags: ['Applications'],
    params: applicationIdParamsSchema,
    response: applicationSchema,
    errors: [404, 429],
  },
  (ctx, { params }) => finalizeHandover(ctx, params.applicationId),
);
