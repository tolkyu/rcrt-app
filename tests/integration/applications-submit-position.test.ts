import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../../server/db/schema';
import {
  addApplication,
  addPosition,
  addUser,
  addVacancy,
  addVertical,
  applicationsOf,
  counts,
  createRoute,
  problem,
  world,
  type Args,
} from '../support/application-world';
import { createAuthFixture } from '../support/auth-fixture';
import { submitRoutes } from '../support/submit-routes';
import { startJwksFixture } from '../unit/auth/jwks-fixture';

let jwks: Awaited<ReturnType<typeof startJwksFixture>>;
let fixture: ReturnType<typeof createAuthFixture>;
beforeAll(async () => {
  jwks = await startJwksFixture();
  fixture = createAuthFixture(jwks);
});
afterAll(async () => {
  await Promise.all([jwks.stop(), fixture.close()]);
});

async function routingWorld(args: Args) {
  const base = await world(args);
  const { verticalId, head, positionId } = base;
  await args.ctx.db
    .update(schema.vacancy)
    .set({ status: 'ON_HOLD' })
    .where(eq(schema.vacancy.id, base.vacancyId));
  const leadOf = async (priority: number) => {
    const lead = await addUser(args, 'TEAM_LEAD', verticalId);
    await args.ctx.db.insert(schema.teamLeadPriority).values({
      verticalId,
      userId: lead.id,
      priority,
      updatedBy: head.id,
    });
    const vacancyId = await addVacancy(args, {
      verticalId,
      positionId,
      createdBy: head.id,
      teamLeadId: lead.id,
    });
    return { ...lead, vacancyId };
  };
  const first = await leadOf(0);
  const second = await leadOf(1);
  return { ...base, first, second };
}

type World = Awaited<ReturnType<typeof routingWorld>>;

const body = (w: World, extra: object = {}) => ({
  candidateId: w.candidateId,
  positionId: w.positionId,
  expectedVacancyId: w.first.vacancyId,
  ...extra,
});

const rejection = (args: Args, w: World, at: Date) =>
  addApplication(args, {
    candidateId: w.candidateId,
    vacancyId: w.first.vacancyId,
    verticalId: w.verticalId,
    positionId: w.positionId,
    ownerId: args.user.id,
    sourcerId: args.user.id,
    teamLeadId: w.first.id,
    stage: 'REJECTED',
    maxStageReached: 3,
    tlRejectedAt: at,
    submittedAt: at,
  });

describe('«Подати на посаду» [ROUTE-02, ROUTE-06, ADR-026 §6]', () => {
  it('shows the first Team Lead by priority and creates a NEW application with source POSITION, counter, event and audit', async () => {
    await fixture.run(async (args) => {
      const w = await routingWorld(args);
      const api = submitRoutes(args, args.identity);
      const preview = await api.preview(w.candidateId, w.positionId);
      expect(preview.status).toBe(200);
      const [shown] = await args.ctx.db
        .select()
        .from(schema.vacancy)
        .where(eq(schema.vacancy.id, w.first.vacancyId));
      expect(await preview.json()).toEqual({
        choice: {
          vacancyId: w.first.vacancyId,
          number: `V-${String(shown!.publicNo).padStart(4, '0')}`,
          title: 'Медіабаєр — Facebook',
          teamLeadName: 'Користувач TEAM_LEAD',
        },
        warnings: [],
      });
      expect(await applicationsOf(args, w.candidateId)).toHaveLength(0);

      const response = await api.submit(body(w));
      expect(response.status).toBe(201);
      const created = (await response.json()) as { id: string };
      expect(created).toMatchObject({
        vacancyId: w.first.vacancyId,
        positionId: w.positionId,
        stage: 'NEW',
        sourceType: 'POSITION',
        ownerId: args.user.id,
        sourcerId: args.user.id,
      });
      const [row] = await applicationsOf(args, w.candidateId);
      expect(row).toMatchObject({
        teamLeadId: w.first.id,
        maxStageReached: 1,
        createdBy: args.user.id,
      });
      expect(await counts(args, w.first.vacancyId)).toEqual({ NEW: 1 });
      expect(await counts(args, w.second.vacancyId)).toEqual({});
      const events = await args.ctx.db
        .select()
        .from(schema.entityEvent)
        .where(eq(schema.entityEvent.applicationId, created.id));
      expect(events.map((event) => [event.type, event.payload])).toEqual([
        [
          'application.created',
          expect.objectContaining({
            sourceType: 'POSITION',
            vacancyId: w.first.vacancyId,
          }),
        ],
      ]);
      const audit = await args.ctx.db
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.entityId, created.id));
      expect(audit.map((entry) => entry.action)).toEqual([
        'application.created',
      ]);
    });
  });

  it('replays one key without a second application and refuses the key for another body', async () => {
    await fixture.run(async (args) => {
      const w = await routingWorld(args);
      const api = submitRoutes(args, args.identity);
      const key = randomUUID();
      const one = await api.submit(body(w), key);
      const two = await api.submit(body(w), key);
      expect([one.status, two.status]).toEqual([201, 201]);
      expect(await two.json()).toEqual(await one.json());
      const other = await api.submit(
        body(w, { expectedVacancyId: w.second.vacancyId }),
        key,
      );
      expect((await problem(other)).code).toBe('IDEMPOTENCY_KEY_REUSED');
      expect(await applicationsOf(args, w.candidateId)).toHaveLength(1);
    });
  });

  it('reads priorities when the command runs and answers with the new choice [D223]', async () => {
    await fixture.run(async (args) => {
      const w = await routingWorld(args);
      const api = submitRoutes(args, args.identity);
      await args.ctx.db
        .update(schema.teamLeadPriority)
        .set({ priority: 5 })
        .where(eq(schema.teamLeadPriority.userId, w.first.id));
      const response = await api.submit(body(w));
      expect(response.status).toBe(409);
      expect(await problem(response)).toMatchObject({
        code: 'ROUTING_CHOICE_CHANGED',
        details: { vacancyId: w.second.vacancyId },
      });
      expect(await applicationsOf(args, w.candidateId)).toHaveLength(0);
      expect(
        (await api.submit(body(w, { expectedVacancyId: w.second.vacancyId })))
          .status,
      ).toBe(201);
    });
  });

  it('refuses with ROUTING_NO_VACANCY and creates nothing when no vacancy is eligible', async () => {
    await fixture.run(async (args) => {
      const w = await routingWorld(args);
      await args.ctx.db
        .update(schema.vacancy)
        .set({ status: 'ON_HOLD' })
        .where(eq(schema.vacancy.positionId, w.positionId));
      const api = submitRoutes(args, args.identity);
      const preview = await api.preview(w.candidateId, w.positionId);
      expect(await preview.json()).toEqual({ choice: null, warnings: [] });
      const response = await api.submit(body(w));
      expect((await problem(response)).code).toBe('ROUTING_NO_VACANCY');
      expect(await applicationsOf(args, w.candidateId)).toHaveLength(0);
    });
  });

  it('skips a Team Lead who rejected the candidate inside the cooldown and takes him again after it', async () => {
    await fixture.run(async (args) => {
      const w = await routingWorld(args);
      const api = submitRoutes(args, args.identity);
      await rejection(args, w, new Date('2026-10-01T09:00:00Z'));
      const preview = await api.preview(w.candidateId, w.positionId);
      expect(await preview.json()).toMatchObject({
        choice: { vacancyId: w.second.vacancyId },
      });
      await args.ctx.db
        .update(schema.appSetting)
        .set({ routingRejectionCooldownDays: 0 });
      const after = await api.preview(w.candidateId, w.positionId);
      expect(await after.json()).toMatchObject({
        choice: { vacancyId: w.first.vacancyId },
      });
    });
  });

  it('refuses a second application in the group and names the vacancy only to a reader', async () => {
    await fixture.run(async (args) => {
      const w = await routingWorld(args);
      const api = submitRoutes(args, args.identity);
      expect((await api.submit(body(w))).status).toBe(201);
      for (const response of [
        await api.submit(body(w)),
        await api.preview(w.candidateId, w.positionId),
      ]) {
        expect(response.status).toBe(409);
        expect((await problem(response)).code).toBe(
          'ACTIVE_APPLICATION_IN_GROUP',
        );
      }
      expect(await applicationsOf(args, w.candidateId)).toHaveLength(1);
    });
  });

  it('refuses a position of another vertical as a field error and an inactive one', async () => {
    await fixture.run(async (args) => {
      const w = await routingWorld(args);
      const api = submitRoutes(args, args.identity);
      const other = await addVertical(args);
      const foreign = await addPosition(args, other, w.head.id);
      const response = await api.submit(body(w, { positionId: foreign }));
      expect(response.status).toBe(400);
      expect((await problem(response)).errors).toEqual([
        { path: 'body.positionId', code: 'invalid_position' },
      ]);
      await args.ctx.db
        .update(schema.position)
        .set({ isActive: false })
        .where(eq(schema.position.id, w.positionId));
      expect((await problem(await api.submit(body(w)))).code).toBe(
        'POSITION_INACTIVE',
      );
    });
  });

  it.each([
    ['HEAD_RECRUITER', 201],
    ['ADMIN', 201],
    ['TEAM_LEAD', 404],
    ['HR', 404],
    ['HEAD_HR', 404],
    ['FINANCE', 404],
  ] as const)('answers %s of the vertical with %i', async (role, status) => {
    await fixture.run(async (args) => {
      const w = await routingWorld(args);
      const global = role === 'ADMIN' || role === 'FINANCE';
      const user = await addUser(args, role, global ? null : w.verticalId, {
        aal: role === 'ADMIN' ? 'aal2' : 'aal1',
      });
      const api = submitRoutes(args, user.identity);
      expect((await api.submit(body(w))).status).toBe(status);
      expect(await applicationsOf(args, w.candidateId)).toHaveLength(
        status === 201 ? 1 : 0,
      );
    });
  });

  it('lets the candidate Recruiter only; another vertical and an unreadable candidate are 404', async () => {
    await fixture.run(async (args) => {
      const w = await routingWorld(args);
      const other = await addVertical(args);
      for (const [role, verticalId] of [
        ['RECRUITER', w.verticalId],
        ['RECRUITER', other],
        ['HEAD_RECRUITER', other],
        ['TEAM_LEAD', other],
      ] as const) {
        const user = await addUser(args, role, verticalId);
        const api = submitRoutes(args, user.identity);
        const responses = [
          await api.preview(w.candidateId, w.positionId),
          await api.submit(body(w)),
        ];
        expect([role, ...responses.map((response) => response.status)]).toEqual(
          [role, 404, 404],
        );
      }
      expect(await applicationsOf(args, w.candidateId)).toHaveLength(0);
    });
  });

  it('refuses a candidate of a vertical where the caller only reads', async () => {
    await fixture.run(async (args) => {
      const w = await routingWorld(args);
      const other = await addVertical(args);
      const user = await addUser(args, 'HEAD_HR', w.verticalId);
      await args.ctx.db
        .insert(schema.userRole)
        .values({ userId: user.id, role: 'RECRUITER', verticalId: other });
      const api = submitRoutes(args, user.identity);
      expect((await api.submit(body(w))).status).toBe(404);
      expect((await api.preview(w.candidateId, w.positionId)).status).toBe(404);
    });
  });

  it('asks to confirm work on another position, in the submit and in the direct add [D216]', async () => {
    await fixture.run(async (args) => {
      const w = await routingWorld(args);
      const otherPosition = await addPosition(args, w.verticalId, w.head.id);
      const elsewhere = await addVacancy(args, {
        verticalId: w.verticalId,
        positionId: otherPosition,
        createdBy: w.head.id,
      });
      await addApplication(args, {
        candidateId: w.candidateId,
        vacancyId: elsewhere,
        verticalId: w.verticalId,
        positionId: otherPosition,
        ownerId: args.user.id,
        sourcerId: args.user.id,
      });
      const api = submitRoutes(args, args.identity);
      const preview = await api.preview(w.candidateId, w.positionId);
      expect(await preview.json()).toMatchObject({
        warnings: ['ACTIVE_IN_OTHER_GROUP'],
      });
      expect((await problem(await api.submit(body(w)))).code).toBe(
        'ACTIVE_IN_OTHER_GROUP',
      );
      const add = createRoute(args, args.identity);
      const direct = {
        candidateId: w.candidateId,
        vacancyId: w.first.vacancyId,
      };
      expect(
        (await problem(await add({ ...direct, acknowledged: [] }))).code,
      ).toBe('ACTIVE_IN_OTHER_GROUP');
      expect(
        (await api.submit(body(w, { acknowledged: ['ACTIVE_IN_OTHER_GROUP'] })))
          .status,
      ).toBe(201);
    });
  });

  it('asks to confirm a direct add to the Team Lead who rejected recently, with the date [D216, D188]', async () => {
    await fixture.run(async (args) => {
      const w = await routingWorld(args);
      await rejection(args, w, new Date('2026-10-01T22:30:00Z'));
      const add = createRoute(args, args.identity);
      const direct = {
        candidateId: w.candidateId,
        vacancyId: w.first.vacancyId,
      };
      const refused = await add({ ...direct, acknowledged: [] });
      expect(refused.status).toBe(409);
      expect(await problem(refused)).toMatchObject({
        code: 'TL_REJECTED_RECENTLY',
        details: {
          pending: 'TL_REJECTED_RECENTLY',
          rejectedOn: '2026-10-02',
        },
      });
      expect(
        (
          await add({
            ...direct,
            acknowledged: ['TL_REJECTED_RECENTLY'],
          })
        ).status,
      ).toBe(201);
      expect(
        await args.ctx.db
          .select()
          .from(schema.application)
          .where(
            and(
              eq(schema.application.candidateId, w.candidateId),
              eq(schema.application.stage, 'NEW'),
            ),
          ),
      ).toHaveLength(1);
    });
  });
});
