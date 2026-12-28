import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { fileStorageKey } from '../../lib/file-content';
import {
  applicationIdParamsSchema,
  applicationSchema,
  forceMoveApplicationSchema,
} from '../../lib/schemas/application';
import * as schema from '../../server/db/schema';
import { createRouteFactory } from '../../server/http/define-route';
import { createApiRegistry } from '../../server/http/openapi';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { forceMoveApplication } from '../../server/services/application-force-move';
import { addUser, type Args, type Identity } from './application-world';
import { TEST_APP_URL } from './auth-fakes';
import { closeScenario, MEET, type ScenarioOptions } from './close-world';

export const FORCE_COMMENT = 'Узгоджено з керівником вертикалі';
export const FORCE_AT = new Date('2026-11-16T09:30:00Z');
export const INTERVIEW_AT = '2026-11-20T10:00:00.000Z';

export const forceBody = (targetStage: string, extra: object = {}) => ({
  expectedVersion: 1,
  comment: FORCE_COMMENT,
  targetStage,
  ...(targetStage === 'TL_INTERVIEW'
    ? { scheduledAt: INTERVIEW_AT, meetUrl: MEET }
    : {}),
  ...extra,
});

export function forceRoute(args: Args, identity: Identity) {
  const route = createRouteFactory({
    db: () => args.ctx.db,
    clock: args.ctx.clock,
    appUrl: () => TEST_APP_URL,
    registry: createApiRegistry(),
    verifyIdentity: async () => identity,
  })(
    {
      method: 'POST',
      path: '/applications/{applicationId}/force-move',
      operationId: 'forceMoveApplication',
      permission: 'application.read',
      requireGrant: 'application.force_move',
      idempotent: true,
      summary: 'Force move',
      tags: ['Applications'],
      params: applicationIdParamsSchema,
      body: forceMoveApplicationSchema,
      response: applicationSchema,
      errors: [400, 403, 404, 409, 429],
    },
    (ctx, { params, body, idempotencyKey }) =>
      forceMoveApplication(ctx, params.applicationId, body, idempotencyKey),
  );
  return (applicationId: string, body: unknown, key: string = randomUUID()) =>
    route(
      new Request(
        `${TEST_APP_URL}/api/v1/applications/${applicationId}/force-move`,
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

type Stage = NonNullable<ScenarioOptions['stage']>;

const REACHED: Partial<Record<Stage, number>> = {
  NEW: 1,
  IN_WORK: 2,
  SUBMITTED_TO_TL: 3,
  TL_INTERVIEW: 4,
  POLYGRAPH: 5,
  OFFER: 6,
  PROBATION: 7,
};

export async function forceScenario(args: Args, options: ScenarioOptions = {}) {
  const stage = options.stage ?? 'NEW';
  const closedProbation =
    stage === 'PROBATION_PASSED' || stage === 'PROBATION_FAILED';
  const s = await closeScenario(
    args,
    closedProbation ? { ...options, stage: 'OFFER' } : options,
  );
  if (stage !== 'NEW' && stage !== 'IN_WORK') {
    await args.ctx.db
      .update(schema.application)
      .set({
        stage,
        teamLeadId: s.teamLead.id,
        maxStageReached: REACHED[stage] ?? 8,
        ...(closedProbation ? { closedAt: args.ctx.clock.now() } : {}),
      })
      .where(eq(schema.application.id, s.application.id));
    await recountStageCounts(args.ctx.db);
  }
  const admin = await addUser(args, 'ADMIN', null, { aal: 'aal2' });
  return { ...s, admin, force: forceRoute(args, admin.identity) };
}

export interface AttemptSeed {
  readonly attemptNo?: number;
  readonly status?:
    | 'PASSED'
    | 'FAILED'
    | 'NOT_CONFIRMED'
    | 'PENDING_REVIEW'
    | 'RESULT_RETURNED'
    | 'CANCELLED'
    | 'UNASSIGNED'
    | 'ASSIGNED'
    | 'SCHEDULED';
  readonly result?: boolean;
  readonly fileDeleted?: boolean;
}

export async function addAttempt(
  args: Args,
  target: {
    readonly applicationId: string;
    readonly verticalId: string;
    readonly userId: string;
  },
  seed: AttemptSeed = {},
) {
  const { attemptNo = 1, status = 'PASSED', result = true } = seed;
  const now = args.ctx.clock.now();
  const [attempt] = await args.ctx.db
    .insert(schema.polygraph)
    .values({
      applicationId: target.applicationId,
      attemptNo,
      status,
      ...(status === 'UNASSIGNED'
        ? {}
        : {
            hrUserId: target.userId,
            city: 'Київ',
            address: 'вул. Перевірочна, 7',
            scheduledAt: now,
          }),
      ...(status === 'CANCELLED' ? { cancelledAt: now } : {}),
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: schema.polygraph.id });
  if (!result) return attempt!.id;
  const fileId = randomUUID();
  await args.ctx.db.insert(schema.fileObject).values({
    id: fileId,
    bucket: 'polygraph',
    storageKey: fileStorageKey(target.verticalId, fileId),
    verticalId: target.verticalId,
    ownerType: 'polygraph',
    ownerId: attempt!.id,
    status: 'READY',
    completedAt: now,
    mimeType: 'application/pdf',
    sizeBytes: 10n,
    uploadedBy: target.userId,
    ...(seed.fileDeleted ? { storageDeletedAt: now } : {}),
  });
  await args.ctx.db.insert(schema.polygraphResult).values({
    polygraphId: attempt!.id,
    revisionNo: 1,
    outcome: status === 'FAILED' ? 'FAIL' : 'PASS',
    fileId,
    recordedBy: target.userId,
    recordedAt: now,
  });
  return attempt!.id;
}

export const attemptsOf = (args: Args, applicationId: string) =>
  args.ctx.db
    .select()
    .from(schema.polygraph)
    .where(eq(schema.polygraph.applicationId, applicationId))
    .orderBy(schema.polygraph.attemptNo);

export const forcedEventsOf = (args: Args, applicationId: string) =>
  args.ctx.db
    .select({
      actorId: schema.entityEvent.actorId,
      actorKind: schema.entityEvent.actorKind,
      payload: schema.entityEvent.payload,
      pii: schema.entityEventPii.data,
    })
    .from(schema.entityEvent)
    .leftJoin(
      schema.entityEventPii,
      eq(schema.entityEventPii.eventId, schema.entityEvent.id),
    )
    .where(
      and(
        eq(schema.entityEvent.applicationId, applicationId),
        eq(schema.entityEvent.type, 'application.force_moved'),
      ),
    );
