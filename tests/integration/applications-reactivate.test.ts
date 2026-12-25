import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../../server/db/schema';
import { getApplication } from '../../server/services/application-read';
import { getCandidateHistory } from '../../server/services/candidate-card';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import {
  addApplication,
  addCandidate,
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
  type Role,
  type StageValue,
} from '../support/application-world';
import { createAuthFixture } from '../support/auth-fixture';
import { reactivateRoute } from '../support/reactivate-route';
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

async function returnWorld(args: Args) {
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
    await args.ctx.db
      .insert(schema.vacancyRecruiter)
      .values({ vacancyId, userId: args.user.id, assignedBy: head.id });
    return { ...lead, vacancyId };
  };
  const first = await leadOf(0);
  const second = await leadOf(1);
  return { ...base, first, second };
}

type World = Awaited<ReturnType<typeof returnWorld>>;

const closed = (
  args: Args,
  w: World,
  extra: Partial<typeof schema.application.$inferInsert> = {},
) =>
  addApplication(args, {
    candidateId: w.candidateId,
    vacancyId: w.first.vacancyId,
    verticalId: w.verticalId,
    positionId: w.positionId,
    ownerId: args.user.id,
    sourcerId: args.user.id,
    teamLeadId: w.first.id,
    stage: 'WITHDRAWN',
    ...extra,
  });

const toVacancy = (vacancyId: string, extra: object = {}) => ({
  expectedVersion: 1,
  vacancyId,
  ...extra,
});

const toPosition = (w: World, expectedVacancyId: string, extra = {}) => ({
  expectedVersion: 1,
  positionId: w.positionId,
  expectedVacancyId,
  ...extra,
});

const eventsFor = async (args: Args, applicationId: string) =>
  (
    await args.ctx.db
      .select()
      .from(schema.entityEvent)
      .where(eq(schema.entityEvent.applicationId, applicationId))
      .orderBy(asc(schema.entityEvent.id))
  ).map((event) => [event.type, event.payload]);

const code = async (response: Response) => [
  response.status,
  (await problem(response)).code,
];

describe('«Повернути в роботу» [ROUTE-11, ADR-026 §6, T03]', () => {
  it('starts a new DIRECT application at NEW and keeps the old one', async () => {
    await fixture.run(async (args) => {
      const w = await returnWorld(args);
      const at = args.ctx.clock.now();
      const old = await closed(args, w, {
        stage: 'REJECTED',
        handoverOffer: 'PICK',
        handoverDueAt: at,
        handoverAt: at,
        tlRejectedAt: at,
        submittedAt: at,
        maxStageReached: 3,
      });
      const api = reactivateRoute(args, args.identity);
      const response = await api(old.id, toVacancy(w.second.vacancyId));
      expect(response.status).toBe(201);
      const created = (await response.json()) as { id: string };
      expect(created).toMatchObject({
        vacancyId: w.second.vacancyId,
        stage: 'NEW',
        sourceType: 'DIRECT',
        ownerId: args.user.id,
        version: 1,
      });
      const rows = await applicationsOf(args, w.candidateId);
      const before = rows.find((row) => row.id === old.id)!;
      const after = rows.find((row) => row.id === created.id)!;
      expect(rows).toHaveLength(2);
      expect(before).toEqual({ ...old, handoverOffer: null });
      expect(after).toMatchObject({
        reactivatedFromApplicationId: old.id,
        routedFromApplicationId: null,
        teamLeadId: w.second.id,
        maxStageReached: 1,
        createdBy: args.user.id,
      });
      expect(await counts(args, w.second.vacancyId)).toEqual({ NEW: 1 });
      expect(await eventsFor(args, old.id)).toEqual([
        ['application.reactivated', expect.objectContaining({ side: 'FROM' })],
      ]);
      expect(await eventsFor(args, created.id)).toEqual([
        ['application.created', expect.anything()],
        ['application.reactivated', expect.objectContaining({ side: 'TO' })],
      ]);
      const audit = await args.ctx.db
        .select()
        .from(schema.auditLog)
        .where(eq(schema.auditLog.candidateId, w.candidateId))
        .orderBy(asc(schema.auditLog.action));
      expect(audit.map((row) => [row.action, row.entityId])).toEqual([
        ['application.created', created.id],
        ['application.reactivated', old.id],
      ]);
      const read = await getApplication(
        {
          ...args.ctx,
          identity: args.identity,
          auth: buildAuthContext({
            userId: args.user.id as UserId,
            roles: [{ role: 'RECRUITER', verticalId: w.verticalId as never }],
            aal: 'aal1',
            timezone: 'Europe/Kyiv',
          }),
        },
        created.id,
      );
      expect(read.reactivatedFromApplicationId).toBe(old.id);
    });
  });

  it('returns through a position, never to the source vacancy', async () => {
    await fixture.run(async (args) => {
      const w = await returnWorld(args);
      const old = await closed(args, w);
      const api = reactivateRoute(args, args.identity);
      const changed = await api(old.id, toPosition(w, w.first.vacancyId));
      expect(changed.status).toBe(409);
      const body = await problem(changed);
      expect(body.code).toBe('ROUTING_CHOICE_CHANGED');
      expect(body.details).toMatchObject({
        vacancyId: w.second.vacancyId,
        teamLeadName: 'Користувач TEAM_LEAD',
      });
      const response = await api(old.id, toPosition(w, w.second.vacancyId));
      expect(response.status).toBe(201);
      expect(await response.json()).toMatchObject({
        vacancyId: w.second.vacancyId,
        sourceType: 'POSITION',
        stage: 'NEW',
      });
    });
  });

  it('previews the vacancy the command chooses, without the source that ranks first', async () => {
    await fixture.run(async (args) => {
      const w = await returnWorld(args);
      const old = await closed(args, w);
      const { preview } = submitRoutes(args, args.identity);
      const choiceOf = async (source?: string) =>
        (
          (await (
            await preview(w.candidateId, w.positionId, source)
          ).json()) as { choice: { vacancyId: string } }
        ).choice.vacancyId;
      expect(await choiceOf()).toBe(w.first.vacancyId);
      const shown = await choiceOf(old.id);
      expect(shown).toBe(w.second.vacancyId);
      const api = reactivateRoute(args, args.identity);
      const response = await api(old.id, toPosition(w, shown));
      expect(response.status).toBe(201);
    });
  });

  it('previews a return only for a closed application of this candidate that the caller may return', async () => {
    await fixture.run(async (args) => {
      const w = await returnWorld(args);
      const old = await closed(args, w);
      const otherCandidate = await addCandidate(args, {
        verticalId: w.verticalId,
        sourcerId: args.user.id,
      });
      const { preview } = submitRoutes(args, args.identity);
      expect((await preview(otherCandidate, w.positionId, old.id)).status).toBe(
        404,
      );
      expect(
        (await preview(w.candidateId, w.positionId, randomUUID())).status,
      ).toBe(404);
      for (const role of ['RECRUITER', 'TEAM_LEAD', 'HR'] as const) {
        const actor = await addUser(args, role, w.verticalId);
        const denied = submitRoutes(args, actor.identity).preview;
        expect(
          (await denied(w.candidateId, w.positionId, old.id)).status,
          role,
        ).toBe(404);
      }
      const otherPosition = await addPosition(args, w.verticalId, w.head.id);
      const open = await addApplication(args, {
        candidateId: w.candidateId,
        vacancyId: await addVacancy(args, {
          verticalId: w.verticalId,
          positionId: otherPosition,
          createdBy: w.head.id,
        }),
        verticalId: w.verticalId,
        positionId: otherPosition,
        ownerId: args.user.id,
        sourcerId: args.user.id,
      });
      expect(
        await code(await preview(w.candidateId, w.positionId, open.id)),
      ).toEqual([409, 'INVALID_TRANSITION']);
    });
  });

  it('lets the owner of the application who is neither sourcer nor owner of the candidate return it', async () => {
    await fixture.run(async (args) => {
      const w = await returnWorld(args);
      const owner = await addUser(args, 'RECRUITER', w.verticalId);
      const old = await closed(args, w, { ownerId: owner.id });
      const card = await getApplication(
        {
          ...args.ctx,
          identity: args.identity,
          auth: buildAuthContext({
            userId: owner.id as UserId,
            roles: [{ role: 'RECRUITER', verticalId: w.verticalId as never }],
            aal: 'aal1',
            timezone: 'Europe/Kyiv',
          }),
        },
        old.id,
      );
      expect(card.canReactivate).toBe(true);
      const preview = await submitRoutes(args, owner.identity).preview(
        w.candidateId,
        w.positionId,
        old.id,
      );
      expect(preview.status).toBe(200);
      const api = reactivateRoute(args, owner.identity);
      const response = await api(old.id, toPosition(w, w.second.vacancyId));
      expect(response.status).toBe(201);
    });
  });

  it('returns by a position of the vertical the candidate was transferred to', async () => {
    await fixture.run(async (args) => {
      const w = await returnWorld(args);
      const old = await closed(args, w);
      const verticalId = await addVertical(args);
      const positionId = await addPosition(args, verticalId, w.head.id);
      const lead = await addUser(args, 'TEAM_LEAD', verticalId);
      const vacancyId = await addVacancy(args, {
        verticalId,
        positionId,
        createdBy: w.head.id,
        teamLeadId: lead.id,
      });
      const recruiter = await addUser(args, 'RECRUITER', verticalId);
      await args.ctx.db
        .update(schema.candidate)
        .set({ verticalId })
        .where(eq(schema.candidate.id, w.candidateId));
      const admin = await addUser(args, 'ADMIN', null, { aal: 'aal2' });
      const preview = await submitRoutes(args, admin.identity).preview(
        w.candidateId,
        positionId,
        old.id,
      );
      expect(await preview.json()).toMatchObject({ choice: { vacancyId } });
      const api = reactivateRoute(args, admin.identity);
      const response = await api(old.id, {
        expectedVersion: 1,
        positionId,
        expectedVacancyId: vacancyId,
        ownerId: recruiter.id,
      });
      expect(response.status).toBe(201);
      expect(await response.json()).toMatchObject({ vacancyId });
    });
  });

  it('shows one history line for a return, never to a Team Lead who reads only the old application', async () => {
    await fixture.run(async (args) => {
      const w = await returnWorld(args);
      const at = args.ctx.clock.now();
      const old = await closed(args, w, {
        stage: 'REJECTED',
        maxStageReached: 3,
        submittedAt: at,
        tlRejectedAt: at,
      });
      const api = reactivateRoute(args, args.identity);
      const created = (await (
        await api(old.id, toVacancy(w.second.vacancyId))
      ).json()) as { id: string };
      const lines = async (userId: string, role: Role) =>
        (
          await getCandidateHistory(
            {
              ...args.ctx,
              identity: args.identity,
              auth: buildAuthContext({
                userId: userId as UserId,
                roles: [{ role, verticalId: w.verticalId as never }],
                aal: 'aal1',
                timezone: 'Europe/Kyiv',
              }),
            },
            w.candidateId,
            { filter: 'stages' },
          )
        ).items.filter((item) => item.type === 'application.reactivated');
      for (const [userId, role] of [
        [args.user.id, 'RECRUITER'],
        [w.head.id, 'HEAD_RECRUITER'],
      ] as const)
        expect(await lines(userId, role)).toMatchObject([
          { applicationId: created.id },
        ]);
      expect(await lines(w.first.id, 'TEAM_LEAD')).toEqual([]);
    });
  });

  it('answers ROUTING_NO_VACANCY when only the source vacancy can take the candidate', async () => {
    await fixture.run(async (args) => {
      const w = await returnWorld(args);
      const old = await closed(args, w);
      await args.ctx.db
        .update(schema.vacancy)
        .set({ status: 'ON_HOLD' })
        .where(eq(schema.vacancy.id, w.second.vacancyId));
      const api = reactivateRoute(args, args.identity);
      expect(
        await code(await api(old.id, toPosition(w, w.first.vacancyId))),
      ).toEqual([409, 'ROUTING_NO_VACANCY']);
      expect(await applicationsOf(args, w.candidateId)).toHaveLength(1);
    });
  });

  it.each(['REJECTED', 'WITHDRAWN', 'PROBATION_FAILED'] as const)(
    'returns an application from %s',
    async (stage) => {
      await fixture.run(async (args) => {
        const w = await returnWorld(args);
        const old = await closed(args, w, {
          stage,
          ...(stage === 'PROBATION_FAILED'
            ? { closedAt: args.ctx.clock.now(), maxStageReached: 7 }
            : {}),
        });
        const api = reactivateRoute(args, args.identity);
        const response = await api(old.id, toVacancy(w.second.vacancyId));
        expect(response.status).toBe(201);
      });
    },
  );

  it.each(['NEW', 'IN_WORK', 'PROBATION_PASSED'] as StageValue[])(
    'refuses a source at %s',
    async (stage) => {
      await fixture.run(async (args) => {
        const w = await returnWorld(args);
        const old = await closed(args, w, {
          stage,
          ...(stage === 'PROBATION_PASSED'
            ? { closedAt: args.ctx.clock.now(), maxStageReached: 8 }
            : {}),
        });
        const api = reactivateRoute(args, args.identity);
        expect(
          await code(await api(old.id, toVacancy(w.second.vacancyId))),
        ).toEqual([409, 'INVALID_TRANSITION']);
        expect(await applicationsOf(args, w.candidateId)).toHaveLength(1);
      });
    },
  );

  it.each([
    ['ADMIN', true],
    ['HEAD_RECRUITER', true],
    ['RECRUITER', false],
    ['HR', false],
  ] as [Role, boolean][])(
    'tells %s on the card whether it may return the application: %s',
    async (role, allowed) => {
      await fixture.run(async (args) => {
        const w = await returnWorld(args);
        const old = await closed(args, w, {
          stage: 'REJECTED',
          maxStageReached: 5,
        });
        const actor = await addUser(
          args,
          role,
          role === 'ADMIN' ? null : w.verticalId,
          { aal: 'aal2' },
        );
        const flag = async (userId: string, as: Role) =>
          (
            await getApplication(
              {
                ...args.ctx,
                identity: args.identity,
                auth: buildAuthContext({
                  userId: userId as UserId,
                  roles: [
                    {
                      role: as,
                      verticalId:
                        as === 'ADMIN' ? null : (w.verticalId as never),
                    },
                  ],
                  aal: 'aal2',
                  timezone: 'Europe/Kyiv',
                }),
              },
              old.id,
            )
          ).canReactivate;
        if (role === 'RECRUITER')
          await expect(flag(actor.id, role)).rejects.toMatchObject({
            code: 'NOT_FOUND',
          });
        else expect(await flag(actor.id, role)).toBe(allowed);
        expect(await flag(args.user.id, 'RECRUITER')).toBe(true);
        await addApplication(args, {
          candidateId: w.candidateId,
          vacancyId: w.second.vacancyId,
          verticalId: w.verticalId,
          positionId: w.positionId,
          ownerId: args.user.id,
          sourcerId: args.user.id,
        });
        expect(await flag(args.user.id, 'RECRUITER')).toBe(false);
      });
    },
  );

  it('is refused while the group of the source or of the target has an active application', async () => {
    await fixture.run(async (args) => {
      const w = await returnWorld(args);
      const old = await closed(args, w);
      await addApplication(args, {
        candidateId: w.candidateId,
        vacancyId: w.second.vacancyId,
        verticalId: w.verticalId,
        positionId: w.positionId,
        ownerId: args.user.id,
        sourcerId: args.user.id,
      });
      const otherPosition = await addPosition(args, w.verticalId, w.head.id);
      const elsewhere = await addVacancy(args, {
        verticalId: w.verticalId,
        positionId: otherPosition,
        createdBy: w.head.id,
      });
      await args.ctx.db.insert(schema.vacancyRecruiter).values({
        vacancyId: elsewhere,
        userId: args.user.id,
        assignedBy: w.head.id,
      });
      const api = reactivateRoute(args, args.identity);
      for (const body of [
        toVacancy(w.second.vacancyId),
        toVacancy(elsewhere, { acknowledged: ['ACTIVE_IN_OTHER_GROUP'] }),
        toPosition(w, w.second.vacancyId),
      ])
        expect(await code(await api(old.id, body))).toEqual([
          409,
          'ACTIVE_APPLICATION_IN_GROUP',
        ]);
    });
  });

  it('warns about a recent rejection by the Team Lead and work in another group until confirmed', async () => {
    await fixture.run(async (args) => {
      const w = await returnWorld(args);
      const at = args.ctx.clock.now();
      const old = await closed(args, w, {
        stage: 'REJECTED',
        maxStageReached: 3,
        tlRejectedAt: at,
        submittedAt: at,
      });
      const otherPosition = await addPosition(args, w.verticalId, w.head.id);
      const otherVacancy = await addVacancy(args, {
        verticalId: w.verticalId,
        positionId: otherPosition,
        createdBy: w.head.id,
      });
      await addApplication(args, {
        candidateId: w.candidateId,
        vacancyId: otherVacancy,
        verticalId: w.verticalId,
        positionId: otherPosition,
        ownerId: args.user.id,
        sourcerId: args.user.id,
      });
      const api = reactivateRoute(args, args.identity);
      const first = await api(old.id, toVacancy(w.first.vacancyId));
      expect(first.status).toBe(409);
      const rejected = await problem(first);
      expect(rejected.code).toBe('TL_REJECTED_RECENTLY');
      expect(rejected.details?.rejectedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(
        await code(
          await api(
            old.id,
            toVacancy(w.first.vacancyId, {
              acknowledged: ['TL_REJECTED_RECENTLY'],
            }),
          ),
        ),
      ).toEqual([409, 'ACTIVE_IN_OTHER_GROUP']);
      const response = await api(
        old.id,
        toVacancy(w.first.vacancyId, {
          acknowledged: ['TL_REJECTED_RECENTLY', 'ACTIVE_IN_OTHER_GROUP'],
        }),
      );
      expect(response.status).toBe(201);
    });
  });

  it('warns «Додати до вакансії» only when the caller declares it can confirm [D216]', async () => {
    await fixture.run(async (args) => {
      const w = await returnWorld(args);
      const other = await addPosition(args, w.verticalId, w.head.id);
      const vacancyId = await addVacancy(args, {
        verticalId: w.verticalId,
        positionId: other,
        createdBy: w.head.id,
      });
      await addApplication(args, {
        candidateId: w.candidateId,
        vacancyId,
        verticalId: w.verticalId,
        positionId: other,
        ownerId: args.user.id,
        sourcerId: args.user.id,
      });
      const add = createRoute(args, args.identity);
      const body = {
        candidateId: w.candidateId,
        vacancyId: w.second.vacancyId,
      };
      expect(await code(await add({ ...body, acknowledged: [] }))).toEqual([
        409,
        'ACTIVE_IN_OTHER_GROUP',
      ]);
      expect((await add(body)).status).toBe(201);
    });
  });

  it.each([
    ['ADMIN', 201],
    ['HEAD_RECRUITER', 201],
    ['RECRUITER', 404],
    ['TEAM_LEAD', 404],
    ['HR', 404],
    ['HEAD_HR', 404],
    ['FINANCE', 404],
  ] as [Role, number][])(
    'answers %s of the vertical with %i for an application of another recruiter',
    async (role, status) => {
      await fixture.run(async (args) => {
        const w = await returnWorld(args);
        const old = await closed(args, w);
        const actor = await addUser(
          args,
          role,
          role === 'ADMIN' || role === 'FINANCE' ? null : w.verticalId,
          { aal: 'aal2' },
        );
        const api = reactivateRoute(args, actor.identity);
        const response = await api(old.id, toVacancy(w.second.vacancyId));
        expect(response.status).toBe(status);
        expect(await applicationsOf(args, w.candidateId)).toHaveLength(
          status === 201 ? 2 : 1,
        );
      });
    },
  );

  it.each(['HEAD_RECRUITER', 'RECRUITER', 'TEAM_LEAD', 'HR'] as Role[])(
    'hides the application from %s of another vertical',
    async (role) => {
      await fixture.run(async (args) => {
        const w = await returnWorld(args);
        const old = await closed(args, w);
        const actor = await addUser(args, role, await addVertical(args));
        const api = reactivateRoute(args, actor.identity);
        const response = await api(old.id, toVacancy(w.second.vacancyId));
        expect(response.status).toBe(404);
      });
    },
  );

  it('hides it from a sourcer who is not the owner, and answers 404 for what cannot be read', async () => {
    await fixture.run(async (args) => {
      const w = await returnWorld(args);
      const other = await addUser(args, 'RECRUITER', w.verticalId);
      const sourced = await closed(args, w, { ownerId: other.id });
      const api = reactivateRoute(args, args.identity);
      const body = toVacancy(w.second.vacancyId);
      expect((await api(sourced.id, body)).status).toBe(404);
      expect((await api(randomUUID(), body)).status).toBe(404);
      expect((await api('not-a-uuid', body)).status).toBe(404);

      const owner = reactivateRoute(args, other.identity);
      expect((await owner(sourced.id, toVacancy(randomUUID()))).status).toBe(
        404,
      );
      const deleted = await closed(args, w, {
        ownerId: other.id,
        deletedAt: args.ctx.clock.now(),
        deletedBy: other.id,
        deleteReason: 'Помилковий запис',
      });
      expect((await owner(deleted.id, body)).status).toBe(404);
    });
  });

  it('answers 403 for a readable vacancy the owner may not add to and 404 for a hidden one', async () => {
    await fixture.run(async (args) => {
      const w = await returnWorld(args);
      const old = await closed(args, w);
      const colleague = await addUser(args, 'RECRUITER', w.verticalId);
      const assignAway = async (vacancyId: string) => {
        await args.ctx.db
          .delete(schema.vacancyRecruiter)
          .where(eq(schema.vacancyRecruiter.vacancyId, vacancyId));
        await args.ctx.db.insert(schema.vacancyRecruiter).values({
          vacancyId,
          userId: colleague.id,
          assignedBy: w.head.id,
        });
      };
      await assignAway(w.first.vacancyId);
      await assignAway(w.second.vacancyId);
      const api = reactivateRoute(args, args.identity);
      expect((await api(old.id, toVacancy(w.first.vacancyId))).status).toBe(
        403,
      );
      expect((await api(old.id, toVacancy(w.second.vacancyId))).status).toBe(
        404,
      );
    });
  });

  it('refuses a stale version, a closed vacancy and another vertical', async () => {
    await fixture.run(async (args) => {
      const w = await returnWorld(args);
      const old = await closed(args, w);
      const admin = await addUser(args, 'ADMIN', null, { aal: 'aal2' });
      const api = reactivateRoute(args, admin.identity);
      expect(
        await code(
          await api(old.id, {
            expectedVersion: 2,
            vacancyId: w.second.vacancyId,
          }),
        ),
      ).toEqual([409, 'STALE_STATE']);
      expect(await code(await api(old.id, toVacancy(w.vacancyId)))).toEqual([
        409,
        'VACANCY_NOT_OPEN',
      ]);
      const elsewhere = await addVertical(args);
      const foreign = await addVacancy(args, {
        verticalId: elsewhere,
        positionId: await addPosition(args, elsewhere, w.head.id),
        createdBy: w.head.id,
      });
      expect(await code(await api(old.id, toVacancy(foreign)))).toEqual([
        409,
        'CANDIDATE_VERTICAL_MISMATCH',
      ]);
      expect((await api(old.id, {})).status).toBe(400);
      expect(
        (
          await api(old.id, {
            ...toVacancy(w.second.vacancyId),
            positionId: w.positionId,
          })
        ).status,
      ).toBe(400);
      expect(await applicationsOf(args, w.candidateId)).toHaveLength(1);
    });
  });

  it('returns an application of a deleted vacancy to another vacancy', async () => {
    await fixture.run(async (args) => {
      const w = await returnWorld(args);
      const old = await closed(args, w);
      await args.ctx.db
        .update(schema.vacancy)
        .set({
          deletedAt: args.ctx.clock.now(),
          deletedBy: w.head.id,
          deleteReason: 'Помилковий запис',
        })
        .where(eq(schema.vacancy.id, w.first.vacancyId));
      const admin = await addUser(args, 'ADMIN', null, { aal: 'aal2' });
      const api = reactivateRoute(args, admin.identity);
      const response = await api(old.id, toVacancy(w.second.vacancyId));
      expect(response.status).toBe(201);
    });
  });

  it('counts the return, the add and the submit against one limit of 30 candidate writes a minute', async () => {
    await fixture.run(async (args) => {
      const w = await returnWorld(args);
      const back = reactivateRoute(args, args.identity);
      const add = createRoute(args, args.identity);
      const submit = submitRoutes(args, args.identity).submit;
      const unknown = () => back(randomUUID(), toVacancy(randomUUID()));
      for (let call = 0; call < 30; call += 1)
        expect((await unknown()).status).toBe(404);
      for (const response of [
        await unknown(),
        await add({
          candidateId: w.candidateId,
          vacancyId: w.second.vacancyId,
        }),
        await submit({
          candidateId: w.candidateId,
          positionId: w.positionId,
          expectedVacancyId: w.first.vacancyId,
        }),
      ])
        expect(await code(response)).toEqual([429, 'RATE_LIMITED']);
      expect(await applicationsOf(args, w.candidateId)).toHaveLength(0);
    });
  });

  it('replays an idempotency key and refuses its reuse', async () => {
    await fixture.run(async (args) => {
      const w = await returnWorld(args);
      const old = await closed(args, w);
      const api = reactivateRoute(args, args.identity);
      const key = randomUUID();
      const body = toVacancy(w.second.vacancyId);
      const first = (await (await api(old.id, body, key)).json()) as object;
      const again = await api(old.id, body, key);
      expect(again.status).toBe(201);
      expect(await again.json()).toEqual(first);
      expect(
        await code(await api(old.id, toVacancy(w.first.vacancyId), key)),
      ).toEqual([409, 'IDEMPOTENCY_KEY_REUSED']);
      expect(await applicationsOf(args, w.candidateId)).toHaveLength(2);
    });
  });

  it('requires an owner when neither the sourcer nor the candidate owner is eligible', async () => {
    await fixture.run(async (args) => {
      const w = await returnWorld(args);
      const gone = await addUser(args, 'RECRUITER', w.verticalId, {
        active: false,
      });
      const candidateId = await addCandidate(args, {
        verticalId: w.verticalId,
        sourcerId: gone.id,
      });
      const old = await closed(args, w, {
        candidateId,
        ownerId: gone.id,
        sourcerId: gone.id,
      });
      const admin = await addUser(args, 'ADMIN', null, { aal: 'aal2' });
      const api = reactivateRoute(args, admin.identity);
      expect((await api(old.id, toVacancy(w.second.vacancyId))).status).toBe(
        400,
      );
      const response = await api(
        old.id,
        toVacancy(w.second.vacancyId, { ownerId: args.user.id }),
      );
      expect(response.status).toBe(201);
      expect(await response.json()).toMatchObject({
        ownerId: args.user.id,
        sourcerId: gone.id,
      });
    });
  });
});
