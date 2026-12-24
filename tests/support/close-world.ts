import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { expect } from 'vitest';
import {
  applicationIdParamsSchema,
  applicationSchema,
  moveApplicationBackSchema,
  rejectApplicationSchema,
  withdrawApplicationSchema,
} from '../../lib/schemas/application';
import * as schema from '../../server/db/schema';
import { createRouteFactory } from '../../server/http/define-route';
import { createApiRegistry } from '../../server/http/openapi';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { moveApplicationBack } from '../../server/services/application-move-back';
import {
  rejectApplication,
  withdrawApplication,
} from '../../server/services/application-close';
import {
  addApplication,
  addCandidate,
  addUser,
  addVacancy,
  counts,
  world,
  type Args,
  type Identity,
  type StageValue,
} from './application-world';
import { TEST_APP_URL } from './auth-fakes';

export const MEET = 'https://meet.google.com/abc-defg-hij';
export const SCHEDULED_AT = new Date('2026-11-17T08:00:00Z');
export const SUBMITTED_AT = new Date('2026-11-15T09:00:00Z');

export function closeRoutes(args: Args, identity: Identity) {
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
    idempotent: true,
    tags: ['Applications'],
    params: applicationIdParamsSchema,
    response: applicationSchema,
    errors: [400, 403, 404, 409, 429],
  } as const;
  const reject = defineRoute(
    {
      ...common,
      path: '/applications/{applicationId}/reject',
      operationId: 'rejectApplication',
      requireGrant: ['application.reject.recruiting', 'application.reject.hr'],
      summary: 'Reject',
      body: rejectApplicationSchema,
    },
    (ctx, { params, body, idempotencyKey }) =>
      rejectApplication(ctx, params.applicationId, body, idempotencyKey),
  );
  const withdraw = defineRoute(
    {
      ...common,
      path: '/applications/{applicationId}/withdraw',
      operationId: 'withdrawApplication',
      requireGrant: 'application.withdraw',
      summary: 'Withdraw',
      body: withdrawApplicationSchema,
    },
    (ctx, { params, body, idempotencyKey }) =>
      withdrawApplication(ctx, params.applicationId, body, idempotencyKey),
  );
  const moveBack = defineRoute(
    {
      ...common,
      path: '/applications/{applicationId}/move-back',
      operationId: 'moveApplicationBack',
      requireGrant: [
        'application.move_back.recruiting',
        'application.move_back.hr',
      ],
      summary: 'Move back',
      body: moveApplicationBackSchema,
    },
    (ctx, { params, body, idempotencyKey }) =>
      moveApplicationBack(ctx, params.applicationId, body, idempotencyKey),
  );
  const send =
    (handler: typeof reject, action: string) =>
    (applicationId: string, body: unknown, key: string | null = randomUUID()) =>
      handler(
        new Request(
          `${TEST_APP_URL}/api/v1/applications/${applicationId}/${action}`,
          {
            method: 'POST',
            headers: {
              origin: TEST_APP_URL,
              'content-type': 'application/json',
              'x-csrf-protection': '1',
              ...(key === null ? {} : { 'idempotency-key': key }),
            },
            body: JSON.stringify(body),
          },
        ),
        { params: Promise.resolve({ applicationId }) },
      );
  return {
    reject: send(reject, 'reject'),
    withdraw: send(withdraw, 'withdraw'),
    moveBack: send(moveBack, 'move-back'),
  };
}

export interface ScenarioOptions {
  readonly stage?: Stage;
  readonly vacancy?: Partial<typeof schema.vacancy.$inferInsert>;
  readonly interview?: boolean;
}

type Stage = NonNullable<StageValue>;

const MAX_STAGE: Partial<Record<Stage, number>> = {
  NEW: 1,
  IN_WORK: 2,
  SUBMITTED_TO_TL: 3,
};

export async function placeApplication(
  args: Args,
  base: {
    readonly verticalId: string;
    readonly vacancyId: string;
    readonly positionId: string;
    readonly teamLeadId: string;
    readonly ownerId: string;
    readonly sourcerId: string;
  },
  stage: Stage,
  withInterview = true,
) {
  const candidateId = await addCandidate(args, {
    verticalId: base.verticalId,
    sourcerId: base.sourcerId,
  });
  const submitted = stage === 'SUBMITTED_TO_TL';
  const application = await addApplication(args, {
    candidateId,
    vacancyId: base.vacancyId,
    verticalId: base.verticalId,
    positionId: base.positionId,
    ownerId: base.ownerId,
    sourcerId: base.sourcerId,
    stage,
    maxStageReached: MAX_STAGE[stage] ?? 8,
    ...(submitted
      ? {
          teamLeadId: base.teamLeadId,
          tlDecision: 'ACCEPTED' as const,
          tlDecidedAt: new Date('2026-11-15T12:00:00Z'),
          tlDecidedBy: base.teamLeadId,
          submittedAt: SUBMITTED_AT,
          tlRemindOn: '2026-11-17',
          tlEscalateOn: '2026-11-19',
        }
      : {}),
  });
  if (withInterview && (stage === 'IN_WORK' || submitted))
    await args.ctx.db.insert(schema.interview).values({
      applicationId: application.id,
      kind: 'SCREENING',
      status: submitted ? 'COMPLETED' : 'SCHEDULED',
      meetUrl: MEET,
      scheduledAt: SCHEDULED_AT,
      interviewerId: base.ownerId,
      createdBy: base.ownerId,
      completedAt: submitted ? SUBMITTED_AT : null,
    });
  return { candidateId, application };
}

export async function closeScenario(args: Args, options: ScenarioOptions = {}) {
  const w = await world(args);
  const teamLead = await addUser(args, 'TEAM_LEAD', w.verticalId);
  const colleague = await addUser(args, 'RECRUITER', w.verticalId);
  const vacancyId = await addVacancy(args, {
    verticalId: w.verticalId,
    positionId: w.positionId,
    createdBy: w.head.id,
    teamLeadId: teamLead.id,
    ...options.vacancy,
  });
  const base = {
    verticalId: w.verticalId,
    vacancyId,
    positionId: w.positionId,
    teamLeadId: teamLead.id,
    ownerId: args.user.id,
    sourcerId: colleague.id,
  };
  const { candidateId, application } = await placeApplication(
    args,
    base,
    options.stage ?? 'NEW',
    options.interview ?? true,
  );
  await recountStageCounts(args.ctx.db);
  return { ...w, ...base, teamLead, colleague, candidateId, application };
}

export const stored = async (args: Args, id: string) =>
  (
    await args.ctx.db
      .select()
      .from(schema.application)
      .where(eq(schema.application.id, id))
  )[0]!;

export const interviewsOf = (args: Args, applicationId: string) =>
  args.ctx.db
    .select()
    .from(schema.interview)
    .where(eq(schema.interview.applicationId, applicationId))
    .orderBy(asc(schema.interview.createdAt), asc(schema.interview.id));

export const eventsOf = (args: Args, applicationId: string) =>
  args.ctx.db
    .select()
    .from(schema.entityEvent)
    .where(eq(schema.entityEvent.applicationId, applicationId))
    .orderBy(asc(schema.entityEvent.id));

export const auditsOf = (args: Args, applicationId: string) =>
  args.ctx.db
    .select()
    .from(schema.auditLog)
    .where(eq(schema.auditLog.entityId, applicationId))
    .orderBy(asc(schema.auditLog.id));

export const serialized = (value: unknown) =>
  JSON.stringify(value, (_key, item: unknown) =>
    typeof item === 'bigint' ? item.toString() : item,
  );

const nonZero = (value: Record<string, number>) =>
  Object.fromEntries(Object.entries(value).filter(([, count]) => count > 0));

export const recounted = async (args: Args, vacancyId: string) => {
  const before = nonZero(await counts(args, vacancyId));
  await recountStageCounts(args.ctx.db);
  expect(nonZero(await counts(args, vacancyId))).toEqual(before);
  return before;
};
