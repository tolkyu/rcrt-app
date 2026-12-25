import { randomUUID } from 'node:crypto';
import { applicationSchema } from '../../lib/schemas/application';
import {
  routingPreviewQuerySchema,
  routingPreviewSchema,
  submitToPositionSchema,
} from '../../lib/schemas/routing-submit';
import { hasAnyGrant } from '../../server/authz/can';
import { createRouteFactory } from '../../server/http/define-route';
import { createApiRegistry } from '../../server/http/openapi';
import {
  previewRouting,
  submitToPosition,
} from '../../server/services/application-submit-position';
import type { Args, Identity } from './application-world';
import { TEST_APP_URL } from './auth-fakes';

export function submitRoutes(args: Args, identity: Identity) {
  const defineRoute = createRouteFactory({
    db: () => args.ctx.db,
    clock: args.ctx.clock,
    appUrl: () => TEST_APP_URL,
    registry: createApiRegistry(),
    verifyIdentity: async () => identity,
  });
  const preview = defineRoute(
    {
      method: 'GET',
      path: '/applications/routing-preview',
      operationId: 'previewRouting',
      permission: 'application.read',
      hideUnless: (auth) => hasAnyGrant(auth, 'application.create'),
      summary: 'Preview',
      tags: ['Applications'],
      query: routingPreviewQuerySchema,
      response: routingPreviewSchema,
      errors: [404, 409],
    },
    (ctx, { query }) => previewRouting(ctx, query),
  );
  const submit = defineRoute(
    {
      method: 'POST',
      path: '/applications/submit-to-position',
      operationId: 'submitToPosition',
      permission: 'application.read',
      hideUnless: (auth) => hasAnyGrant(auth, 'application.create'),
      idempotent: true,
      summary: 'Submit',
      tags: ['Applications'],
      body: submitToPositionSchema,
      response: applicationSchema,
      successStatus: 201,
      errors: [404, 409],
    },
    (ctx, { body, idempotencyKey }) =>
      submitToPosition(ctx, body, idempotencyKey),
  );
  const context = { params: Promise.resolve({}) };
  return {
    preview: (
      candidateId: string,
      positionId: string,
      sourceApplicationId?: string,
    ) =>
      preview(
        new Request(
          `${TEST_APP_URL}/api/v1/applications/routing-preview?${new URLSearchParams(
            {
              candidateId,
              positionId,
              ...(sourceApplicationId ? { sourceApplicationId } : {}),
            },
          ).toString()}`,
        ),
        context,
      ),
    submit: (body: unknown, key: string = randomUUID()) =>
      submit(
        new Request(`${TEST_APP_URL}/api/v1/applications/submit-to-position`, {
          method: 'POST',
          headers: {
            origin: TEST_APP_URL,
            'content-type': 'application/json',
            'x-csrf-protection': '1',
            'idempotency-key': key,
          },
          body: JSON.stringify(body),
        }),
        context,
      ),
  };
}
