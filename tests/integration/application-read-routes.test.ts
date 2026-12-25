import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applicationIdParamsSchema } from '../../lib/schemas/application';
import {
  applicationDetailSchema,
  type ApplicationDetail,
} from '../../lib/schemas/candidate-card';
import * as schema from '../../server/db/schema';
import { createRouteFactory } from '../../server/http/define-route';
import { createApiRegistry } from '../../server/http/openapi';
import { getApplication } from '../../server/services/application-read';
import { TEST_APP_URL } from '../support/auth-fakes';
import { createAuthFixture } from '../support/auth-fixture';
import { startJwksFixture } from '../unit/auth/jwks-fixture';

let jwks: Awaited<ReturnType<typeof startJwksFixture>>;
let fixture: ReturnType<typeof createAuthFixture>;
beforeAll(async () => {
  jwks = await startJwksFixture();
  fixture = createAuthFixture(jwks, 'migration');
});
afterAll(async () => {
  await Promise.all([jwks.stop(), fixture.close()]);
});

type Args = Parameters<
  Parameters<ReturnType<typeof createAuthFixture>['run']>[0]
>[0];
type Identity = Args['identity'] | null;

const AT = new Date('2026-11-14T09:00:00.000Z');
const NOTES = 'Нотатки маршруту 41ce';
const SUMMARY = 'Резюме маршруту 87ab';

function route(args: Args, identity: Identity, served?: ApplicationDetail[]) {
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
      path: '/applications/{applicationId}',
      operationId: 'getApplication',
      permission: 'application.read',
      summary: 'Application',
      tags: ['Applications'],
      params: applicationIdParamsSchema,
      response: applicationDetailSchema,
      errors: [404],
    },
    async (ctx, { params }) => {
      const detail = await getApplication(ctx, params.applicationId);
      served?.push(detail);
      return detail;
    },
  );
  return (id: string) =>
    handler(new Request(`${TEST_APP_URL}/api/v1/applications/${id}`), {
      params: Promise.resolve({ applicationId: id }),
    });
}

async function submitted(args: Args, verticalId = args.user.verticalId) {
  const db = args.ctx.db;
  const [candidate] = await db
    .insert(schema.candidate)
    .values({
      verticalId,
      fullName: 'Алла Тестова',
      searchName: 'алла тестова',
      sourcerId: args.user.id,
      ownerId: args.user.id,
      sourcerSince: AT,
      lastActivityAt: AT,
      sourceChannel: 'OTHER',
    })
    .returning({ id: schema.candidate.id });
  const [position] = await db
    .insert(schema.position)
    .values({
      verticalId,
      name: `Позиція ${randomUUID()}`,
      nameKey: randomUUID(),
      createdBy: args.user.id,
    })
    .returning({ id: schema.position.id });
  const [vacancy] = await db
    .insert(schema.vacancy)
    .values({
      verticalId,
      positionId: position!.id,
      title: `Вакансія ${randomUUID()}`,
      status: 'OPEN',
      openedAt: AT,
      createdBy: args.user.id,
      teamLeadId: args.user.id,
    })
    .returning({ id: schema.vacancy.id });
  const [row] = await db
    .insert(schema.application)
    .values({
      candidateId: candidate!.id,
      vacancyId: vacancy!.id,
      verticalId,
      positionId: position!.id,
      teamLeadId: args.user.id,
      stage: 'SUBMITTED_TO_TL',
      maxStageReached: 3,
      tlDecision: 'PENDING',
      ownerId: args.user.id,
      sourcerId: args.user.id,
      sourceType: 'DIRECT',
      stageEnteredAt: AT,
      lastActivityAt: AT,
    })
    .returning({ id: schema.application.id });
  const [event] = await db
    .insert(schema.entityEvent)
    .values({
      occurredAt: AT,
      actorKind: 'USER',
      actorId: args.user.id,
      type: 'interview.completed',
      verticalId,
      candidateId: candidate!.id,
      applicationId: row!.id,
      subjectType: 'application',
      subjectId: row!.id,
      payload: { v: 1, kind: 'SCREENING', interviewId: randomUUID() },
    })
    .returning({ id: schema.entityEvent.id });
  await db.insert(schema.entityEventPii).values({
    eventId: event!.id,
    data: { screeningNotes: NOTES, tlSummary: SUMMARY },
  });
  return row!.id;
}

describe('GET /applications/{id} over HTTP [CAND-04, VIS-02]', () => {
  it('returns exactly what the service returns, private and uncached', async () => {
    await fixture.run(async (args) => {
      const id = await submitted(args);
      const served: ApplicationDetail[] = [];
      const response = await route(args, args.identity, served)(id);
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      const body = (await response.json()) as ApplicationDetail;
      expect(served).toHaveLength(1);
      expect(body).toEqual(JSON.parse(JSON.stringify(served[0])));
      expect(applicationDetailSchema.parse(body)).toEqual(body);
      expect(body.screening).toEqual({ notes: NOTES, summary: SUMMARY });
      expect(Object.keys(body).sort()).toEqual(
        [
          'actions',
          'blocked',
          'candidateId',
          'closedAt',
          'decidedAt',
          'id',
          'meetLinkStored',
          'onBehalf',
          'overdue',
          'owner',
          'reachedStage',
          'screening',
          'stage',
          'stageEnteredAt',
          'subState',
          'teamLeadName',
          'vacancy',
          'version',
          'verticalId',
          'canManageInterview',
          'canReject',
          'canReactivate',
          'canWithdraw',
        ].sort(),
      );
    });
  });

  it('answers 401 without a session', async () => {
    await fixture.run(async (args) => {
      const response = await route(args, null)(await submitted(args));
      expect(response.status).toBe(401);
    });
  });

  it('gives an unknown id, a malformed id, another vertical and Finance one 404 body', async () => {
    await fixture.run(async (args) => {
      const own = await submitted(args);
      const otherVertical = randomUUID();
      await args.ctx.db
        .insert(schema.vertical)
        .values({ id: otherVertical, name: `Вертикаль ${otherVertical}` });
      const foreign = await submitted(args, otherVertical);
      const api = route(args, args.identity);
      const strip = async (response: Response) => {
        const body = (await response.json()) as Record<string, unknown>;
        delete body.requestId;
        return body;
      };
      const unknown = await api(randomUUID());
      expect(unknown.status).toBe(404);
      const expected = await strip(unknown);
      expect(expected).toMatchObject({ code: 'NOT_FOUND' });
      const refused = [await api('not-a-uuid'), await api(foreign)];
      await args.ctx.db
        .delete(schema.userRole)
        .where(eq(schema.userRole.userId, args.user.id));
      await args.ctx.db
        .insert(schema.userRole)
        .values({ userId: args.user.id, role: 'FINANCE' });
      refused.push(await route(args, args.identity)(own));
      for (const response of refused) {
        expect(response.status).toBe(404);
        expect(response.headers.get('cache-control')).toBe('private, no-store');
        expect(await strip(response)).toEqual(expected);
      }
    });
  });
});
