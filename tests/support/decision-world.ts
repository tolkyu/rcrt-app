import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import {
  acceptByTeamLeadSchema,
  applicationIdParamsSchema,
  applicationSchema,
  declineByTeamLeadSchema,
  undoApplicationCloseSchema,
} from '../../lib/schemas/application';
import * as schema from '../../server/db/schema';
import { createRouteFactory } from '../../server/http/define-route';
import { createApiRegistry } from '../../server/http/openapi';
import { undoApplicationClose } from '../../server/services/application-undo';
import { finalizeHandover } from '../../server/services/application-handover';
import {
  acceptByTeamLead,
  declineByTeamLead,
} from '../../server/services/application-tl-decision';
import type { Args, Identity } from './application-world';
import { TEST_APP_URL } from './auth-fakes';
import { closeScenario, type ScenarioOptions } from './close-world';

export function decisionRoutes(args: Args, identity: Identity) {
  const defineRoute = createRouteFactory({
    db: () => args.ctx.db,
    clock: args.ctx.clock,
    appUrl: () => TEST_APP_URL,
    registry: createApiRegistry(),
    verifyIdentity: async () => identity,
  });
  const common = {
    method: 'POST',
    permission: 'application.read',
    tags: ['Applications'],
    params: applicationIdParamsSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  } as const;
  const accept = defineRoute(
    {
      ...common,
      idempotent: true,
      path: '/applications/{applicationId}/tl-accept',
      operationId: 'acceptByTeamLead',
      summary: 'Accept',
      body: acceptByTeamLeadSchema,
    },
    (ctx, { params, body, idempotencyKey }) =>
      acceptByTeamLead(ctx, params.applicationId, body, idempotencyKey),
  );
  const decline = defineRoute(
    {
      ...common,
      idempotent: true,
      path: '/applications/{applicationId}/tl-decline',
      operationId: 'declineByTeamLead',
      summary: 'Decline',
      body: declineByTeamLeadSchema,
    },
    (ctx, { params, body, idempotencyKey }) =>
      declineByTeamLead(ctx, params.applicationId, body, idempotencyKey),
  );
  const undo = defineRoute(
    {
      ...common,
      idempotent: true,
      path: '/applications/{applicationId}/undo-close',
      operationId: 'undoApplicationClose',
      summary: 'Undo',
      body: undoApplicationCloseSchema,
    },
    (ctx, { params, body, idempotencyKey }) =>
      undoApplicationClose(ctx, params.applicationId, body, idempotencyKey),
  );
  const handover = defineRoute(
    {
      ...common,
      path: '/applications/{applicationId}/handover',
      operationId: 'finalizeHandover',
      summary: 'Handover',
    },
    (ctx, { params }) => finalizeHandover(ctx, params.applicationId),
  );
  const send = (
    handler: typeof accept,
    action: string,
    applicationId: string,
    body: unknown,
    key: string | null,
  ) =>
    handler(
      new Request(
        `${TEST_APP_URL}/api/v1/applications/${applicationId}/${action}`,
        {
          method: 'POST',
          headers: {
            origin: TEST_APP_URL,
            'x-csrf-protection': '1',
            'content-type': 'application/json',
            ...(key === null ? {} : { 'idempotency-key': key }),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        },
      ),
      { params: Promise.resolve({ applicationId }) },
    );
  return {
    accept: (
      applicationId: string,
      body: unknown,
      key: string | null = randomUUID(),
    ) => send(accept, 'tl-accept', applicationId, body, key),
    decline: (
      applicationId: string,
      body: unknown,
      key: string | null = randomUUID(),
    ) => send(decline, 'tl-decline', applicationId, body, key),
    undo: (
      applicationId: string,
      body: unknown,
      key: string | null = randomUUID(),
    ) => send(undo, 'undo-close', applicationId, body, key),
    handover: (applicationId: string) =>
      send(handover, 'handover', applicationId, undefined, null),
  };
}

export async function pendingScenario(
  args: Args,
  options: ScenarioOptions = {},
) {
  const scenario = await closeScenario(args, {
    stage: 'SUBMITTED_TO_TL',
    ...options,
  });
  await args.ctx.db
    .update(schema.application)
    .set({ tlDecision: 'PENDING', tlDecidedAt: null, tlDecidedBy: null })
    .where(eq(schema.application.id, scenario.application.id));
  return scenario;
}
