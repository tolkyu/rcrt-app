import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import * as schema from '../../server/db/schema';
import {
  applicationOwnersSchema,
  applicationSchema,
  createApplicationSchema,
} from '../../lib/schemas/application';
import { createRouteFactory } from '../../server/http/define-route';
import { createApiRegistry } from '../../server/http/openapi';
import { candidateIdParamsSchema } from '../../lib/schemas/candidate-card';
import { createApplication } from '../../server/services/application-create';
import { listApplicationOwners } from '../../server/services/application-owners';
import { TEST_APP_URL } from './auth-fakes';
import type { createAuthFixture } from './auth-fixture';

export type Args = Parameters<
  Parameters<ReturnType<typeof createAuthFixture>['run']>[0]
>[0];
export type Identity = Args['identity'];
export type Role =
  | 'ADMIN'
  | 'HEAD_RECRUITER'
  | 'RECRUITER'
  | 'HEAD_HR'
  | 'HR'
  | 'TEAM_LEAD'
  | 'FINANCE';
export interface Problem {
  code: string;
  errors?: { path: string; code: string }[];
  details?: Record<string, string>;
}

export async function addUser(
  args: Args,
  role: Role,
  verticalId: string | null,
  options: {
    active?: boolean;
    activated?: boolean;
    aal?: 'aal1' | 'aal2';
  } = {},
) {
  const id = randomUUID();
  const authUserId = randomUUID();
  const session = await args.provider.issueSession(authUserId);
  const now = args.ctx.clock.now();
  const active = options.active ?? true;
  await args.ctx.db.insert(schema.appUser).values({
    id,
    authUserId,
    email: `${id}@fixture.test`,
    fullName: `Користувач ${role}`,
    activatedAt: options.activated === false ? null : now,
    isActive: active,
    deactivatedAt: active ? null : now,
  });
  await args.ctx.db
    .insert(schema.userRole)
    .values({ userId: id, role, verticalId });
  await args.ctx.db.insert(schema.userSession).values({
    userId: id,
    sessionId: session.sessionId,
    method: 'MAGIC_LINK',
    startedAt: now,
    lastSeenAt: now,
    ...(options.aal === 'aal2' ? { mfaVerifiedAt: now } : {}),
  });
  return {
    id,
    identity: {
      authUserId,
      sessionId: session.sessionId,
      aal: options.aal ?? 'aal1',
    } as Identity,
  };
}

export async function addVertical(args: Args) {
  const id = randomUUID();
  await args.ctx.db
    .insert(schema.vertical)
    .values({ id, name: `Вертикаль ${id}` });
  return id;
}

export async function addPosition(
  args: Args,
  verticalId: string,
  createdBy: string,
) {
  const id = randomUUID();
  await args.ctx.db.insert(schema.position).values({
    id,
    verticalId,
    name: `Медіабаєр ${id}`,
    nameKey: `mediabayer-${id}`,
    createdBy,
  });
  return id;
}

export async function addVacancy(
  args: Args,
  values: {
    verticalId: string;
    positionId: string | null;
    createdBy: string;
  } & Partial<typeof schema.vacancy.$inferInsert>,
) {
  const id = randomUUID();
  const now = args.ctx.clock.now();
  const status = values.status ?? 'OPEN';
  await args.ctx.db.insert(schema.vacancy).values({
    id,
    title: 'Медіабаєр — Facebook',
    recruiterInitiated: true,
    status,
    openedAt: status === 'DRAFT' ? null : now,
    ...(status === 'FILLED' || status === 'CANCELLED'
      ? { closedAt: now, cancelledAt: status === 'CANCELLED' ? now : null }
      : {}),
    ...values,
  });
  return id;
}

export async function addCandidate(
  args: Args,
  values: {
    verticalId: string;
    sourcerId: string;
  } & Partial<typeof schema.candidate.$inferInsert>,
) {
  const id = randomUUID();
  await args.ctx.db.insert(schema.candidate).values({
    id,
    fullName: 'Катерина Бойко',
    searchName: 'катерина бойко',
    ownerId: values.sourcerId,
    sourcerSince: new Date('2026-11-01T00:00:00Z'),
    lastActivityAt: new Date('2026-11-01T00:00:00Z'),
    createdBy: values.sourcerId,
    ...values,
  });
  return id;
}

export type StageValue = (typeof schema.application.$inferInsert)['stage'];

export async function addApplication(
  args: Args,
  values: {
    candidateId: string;
    vacancyId: string;
    verticalId: string;
    positionId: string | null;
    ownerId: string;
    sourcerId: string;
  } & Partial<typeof schema.application.$inferInsert>,
) {
  const now = args.ctx.clock.now();
  const stage: StageValue = values.stage ?? 'NEW';
  const [row] = await args.ctx.db
    .insert(schema.application)
    .values({
      sourceType: 'DIRECT',
      stageEnteredAt: now,
      lastActivityAt: now,
      maxStageReached: stage === 'NEW' ? 1 : 2,
      ...(stage === 'REJECTED' || stage === 'WITHDRAWN'
        ? { closedAt: now }
        : {}),
      ...(stage === 'REJECTED' ? { closedReasonCode: 'DUPLICATE' } : {}),
      ...values,
    })
    .returning();
  return row!;
}

export async function world(args: Args) {
  const verticalId = args.user.verticalId;
  const head = await addUser(args, 'HEAD_RECRUITER', verticalId);
  const positionId = await addPosition(args, verticalId, head.id);
  const vacancyId = await addVacancy(args, {
    verticalId,
    positionId,
    createdBy: head.id,
  });
  const candidateId = await addCandidate(args, {
    verticalId,
    sourcerId: args.user.id,
  });
  return { verticalId, head, positionId, vacancyId, candidateId };
}

export const problem = async (response: Response) =>
  (await response.json()) as Problem & { requestId?: string };

export const applicationsOf = (args: Args, candidateId: string) =>
  args.ctx.db
    .select()
    .from(schema.application)
    .where(eq(schema.application.candidateId, candidateId));

export const counts = async (args: Args, vacancyId: string) =>
  Object.fromEntries(
    (
      await args.ctx.db
        .select()
        .from(schema.vacancyStageCount)
        .where(eq(schema.vacancyStageCount.vacancyId, vacancyId))
        .orderBy(asc(schema.vacancyStageCount.stage))
    ).map((row) => [row.stage, row.count]),
  );

export function createRoute(args: Args, identity: Identity) {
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
      path: '/applications',
      operationId: 'createApplication',
      permission: 'application.read',
      requireGrant: 'application.create',
      idempotent: true,
      summary: 'Create',
      tags: ['Applications'],
      body: createApplicationSchema,
      response: applicationSchema,
      successStatus: 201,
      errors: [403, 404, 409],
    },
    (ctx, { body, idempotencyKey }) =>
      createApplication(ctx, body, idempotencyKey),
  );
  return (body: unknown, key: string | null = randomUUID()) =>
    post(
      new Request(`${TEST_APP_URL}/api/v1/applications`, {
        method: 'POST',
        headers: {
          origin: TEST_APP_URL,
          'content-type': 'application/json',
          'x-csrf-protection': '1',
          ...(key === null ? {} : { 'idempotency-key': key }),
        },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({}) },
    );
}

export function ownersRoute(args: Args, identity: Identity) {
  const defineRoute = createRouteFactory({
    db: () => args.ctx.db,
    clock: args.ctx.clock,
    appUrl: () => TEST_APP_URL,
    registry: createApiRegistry(),
    verifyIdentity: async () => identity,
  });
  const get = defineRoute(
    {
      method: 'GET',
      path: '/candidates/{candidateId}/application-owners',
      operationId: 'listApplicationOwners',
      permission: 'application.read',
      requireGrant: 'application.create',
      summary: 'Owners',
      tags: ['Applications'],
      params: candidateIdParamsSchema,
      response: applicationOwnersSchema,
      errors: [404],
    },
    (ctx, { params }) => listApplicationOwners(ctx, params.candidateId),
  );
  return (candidateId: string) =>
    get(
      new Request(
        `${TEST_APP_URL}/api/v1/candidates/${candidateId}/application-owners`,
      ),
      { params: Promise.resolve({ candidateId }) },
    );
}
