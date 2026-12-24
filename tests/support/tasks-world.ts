import { sql } from 'drizzle-orm';
import { myTasksSchema, type MyTasks } from '../../lib/schemas/tasks';
import type * as schema from '../../server/db/schema';
import { createRouteFactory } from '../../server/http/define-route';
import { createApiRegistry } from '../../server/http/openapi';
import { listMyTasks } from '../../server/services/tasks';
import {
  addApplication,
  addCandidate,
  addPosition,
  addUser,
  addVacancy,
  addVertical,
  type Args,
  type Identity,
  type StageValue,
} from './application-world';
import { TEST_APP_URL } from './auth-fakes';

export const SUBMITTED = new Date('2026-11-13T10:00:00Z');
export const EMAIL = 'private.contact@example.test';
export const PHONE = '+380501234567';

export async function at(args: Args, value: string) {
  args.at(new Date(value));
  const instant = new Date(value).toISOString();
  await args.ctx.db.execute(
    sql`update app.user_session set started_at = ${instant}::timestamptz, last_seen_at = ${instant}::timestamptz,
      mfa_verified_at = case when mfa_verified_at is null then null else ${instant}::timestamptz end`,
  );
}

export function tasksRoute(args: Args, identity: Identity | null) {
  const defineRoute = createRouteFactory({
    db: () => args.ctx.db,
    clock: args.ctx.clock,
    appUrl: () => TEST_APP_URL,
    registry: createApiRegistry(),
    verifyIdentity: async () => identity,
    onComplete: () => undefined,
  });
  const handler = defineRoute(
    {
      method: 'GET',
      path: '/me/tasks',
      operationId: 'listMyTasks',
      permission: 'application.read',
      summary: 'Tasks',
      tags: ['Tasks'],
      response: myTasksSchema,
      errors: [404],
    },
    (ctx) => listMyTasks(ctx),
  );
  return async () => {
    const response = await handler(
      new Request(`${TEST_APP_URL}/api/v1/me/tasks`),
      { params: Promise.resolve({}) },
    );
    const text = await response.text();
    return {
      status: response.status,
      text,
      body: response.status === 200 ? (JSON.parse(text) as MyTasks) : null,
    };
  };
}

export async function tasksWorld(args: Args) {
  const verticalId = args.user.verticalId;
  const otherVertical = await addVertical(args);
  const head = await addUser(args, 'HEAD_RECRUITER', verticalId);
  const teamLead = await addUser(args, 'TEAM_LEAD', verticalId);
  const otherTeamLead = await addUser(args, 'TEAM_LEAD', verticalId);
  const colleague = await addUser(args, 'RECRUITER', verticalId);
  const admin = await addUser(args, 'ADMIN', null, { aal: 'aal2' });
  const people = {
    hr: await addUser(args, 'HR', verticalId),
    headHr: await addUser(args, 'HEAD_HR', verticalId),
    finance: await addUser(args, 'FINANCE', null),
    foreignHead: await addUser(args, 'HEAD_RECRUITER', otherVertical),
    foreignLead: await addUser(args, 'TEAM_LEAD', otherVertical),
  };
  const positionId = await addPosition(args, verticalId, head.id);
  const vacancy = (
    teamLeadId: string,
    vertical = verticalId,
    position = positionId,
  ) =>
    addVacancy(args, {
      verticalId: vertical,
      positionId: position,
      createdBy: head.id,
      teamLeadId,
    });
  const ownVacancy = await vacancy(teamLead.id);
  const otherVacancy = await vacancy(otherTeamLead.id);
  const foreignPosition = await addPosition(
    args,
    otherVertical,
    people.foreignHead.id,
  );
  const foreignVacancy = await vacancy(
    people.foreignLead.id,
    otherVertical,
    foreignPosition,
  );

  const place = async (
    stage: StageValue,
    options: {
      ownerId?: string;
      vacancyId?: string;
      verticalId?: string;
      positionId?: string;
      teamLeadId?: string;
      candidate?: Partial<typeof schema.candidate.$inferInsert>;
      application?: Partial<typeof schema.application.$inferInsert>;
    } = {},
  ) => {
    const ownerId = options.ownerId ?? args.user.id;
    const vertical = options.verticalId ?? verticalId;
    const candidateId = await addCandidate(args, {
      verticalId: vertical,
      sourcerId: ownerId,
      email: EMAIL,
      phone: PHONE,
      ...options.candidate,
    });
    return addApplication(args, {
      candidateId,
      vacancyId: options.vacancyId ?? ownVacancy,
      verticalId: vertical,
      positionId: options.positionId ?? positionId,
      ownerId,
      sourcerId: ownerId,
      stage,
      ...(options.teamLeadId ? { teamLeadId: options.teamLeadId } : {}),
      stageEnteredAt: SUBMITTED,
      ...options.application,
    });
  };
  const pending = (options: Parameters<typeof place>[1] = {}) =>
    place('SUBMITTED_TO_TL', {
      teamLeadId: teamLead.id,
      ...options,
      application: {
        maxStageReached: 3,
        tlDecision: 'PENDING',
        submittedAt: SUBMITTED,
        tlRemindOn: '2026-11-17',
        tlEscalateOn: '2026-11-19',
        ...options.application,
      },
    });
  return {
    verticalId,
    otherVertical,
    head,
    teamLead,
    otherTeamLead,
    colleague,
    admin,
    ...people,
    ownVacancy,
    otherVacancy,
    foreignVacancy,
    foreignPosition,
    place,
    pending,
  };
}
