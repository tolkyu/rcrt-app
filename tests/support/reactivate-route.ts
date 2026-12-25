import { randomUUID } from 'node:crypto';
import {
  applicationIdParamsSchema,
  applicationSchema,
} from '../../lib/schemas/application';
import { reactivateApplicationSchema } from '../../lib/schemas/reactivate';
import { hasAnyGrant } from '../../server/authz/can';
import { createRouteFactory } from '../../server/http/define-route';
import { createApiRegistry } from '../../server/http/openapi';
import { reactivateApplication } from '../../server/services/application-reactivate';
import type { Args, Identity } from './application-world';
import { TEST_APP_URL } from './auth-fakes';

export function reactivateRoute(args: Args, identity: Identity) {
  const defineRoute = createRouteFactory({
    db: () => args.ctx.db,
    clock: args.ctx.clock,
    appUrl: () => TEST_APP_URL,
    registry: createApiRegistry(),
    verifyIdentity: async () => identity,
  });
  const post = defineRoute(
    {
      method: 'POST',
      path: '/applications/{applicationId}/reactivate',
      operationId: 'reactivateApplication',
      permission: 'application.read',
      hideUnless: (auth) => hasAnyGrant(auth, 'application.reactivate'),
      idempotent: true,
      summary: 'Reactivate',
      tags: ['Applications'],
      params: applicationIdParamsSchema,
      body: reactivateApplicationSchema,
      response: applicationSchema,
      successStatus: 201,
      errors: [400, 403, 404, 409],
    },
    (ctx, { params, body, idempotencyKey }) =>
      reactivateApplication(ctx, params.applicationId, body, idempotencyKey),
  );
  return (applicationId: string, body: unknown, key: string = randomUUID()) =>
    post(
      new Request(
        `${TEST_APP_URL}/api/v1/applications/${applicationId}/reactivate`,
        {
          method: 'POST',
          headers: {
            origin: TEST_APP_URL,
            'content-type': 'application/json',
            'x-csrf-protection': '1',
            'idempotency-key': key,
          },
          body: JSON.stringify(body),
        },
      ),
      { params: Promise.resolve({ applicationId }) },
    );
}
