import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { positionNameKey } from '../../lib/position-name';
import {
  VACANCY_DRAFT_LIMIT,
  VACANCY_WRITE_RATE_LIMIT,
  vacancyDetailSchema,
  vacancyIdParamsSchema,
  type VacancyDetail,
} from '../../lib/schemas/vacancy';
import * as schema from '../../server/db/schema';
import { createRouteFactory } from '../../server/http/define-route';
import { createApiRegistry } from '../../server/http/openapi';
import { cloneVacancy } from '../../server/services/vacancy-clone';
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

const doc = (text: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

function routes(args: Args, identity: Identity) {
  const defineRoute = createRouteFactory({
    db: () => args.ctx.db,
    clock: args.ctx.clock,
    appUrl: () => TEST_APP_URL,
    registry: createApiRegistry(),
    verifyIdentity: async () => identity,
  });
  const clone = defineRoute(
    {
      method: 'POST',
      path: '/vacancies/{vacancyId}/clone',
      operationId: 'cloneVacancy',
      permission: 'vacancy.read',
      requireGrant: 'vacancy.create',
      idempotent: true,
      summary: 'Clone',
      tags: ['Vacancies'],
      params: vacancyIdParamsSchema,
      response: vacancyDetailSchema,
      successStatus: 201,
      errors: [403, 404, 409, 429],
    },
    (ctx, { params, idempotencyKey }) =>
      cloneVacancy(ctx, params.vacancyId, idempotencyKey),
  );
  return {
    clone: (id: string, key: string | null = randomUUID()) =>
      clone(
        new Request(`${TEST_APP_URL}/api/v1/vacancies/${id}/clone`, {
          method: 'POST',
          headers: {
            origin: TEST_APP_URL,
            'x-csrf-protection': '1',
            'content-type': 'application/json',
            ...(key ? { 'idempotency-key': key } : {}),
          },
          body: '{}',
        }),
        { params: Promise.resolve({ vacancyId: id }) },
      ),
  };
}

async function addUser(
  args: Args,
  role: string,
  verticalId: string | null = args.user.verticalId,
  aal2 = false,
) {
  const id = randomUUID();
  const authUserId = randomUUID();
  const session = await args.provider.issueSession(authUserId);
  const now = args.ctx.clock.now();
  await args.ctx.db.insert(schema.appUser).values({
    id,
    authUserId,
    email: `${id}@fixture.test`,
    fullName: `Користувач ${role}`,
    activatedAt: now,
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
    mfaVerifiedAt: aal2 ? now : null,
  });
  return {
    id,
    identity: {
      authUserId,
      sessionId: session.sessionId,
      aal: aal2 ? ('aal2' as const) : ('aal1' as const),
    },
  };
}

async function position(
  args: Args,
  verticalId = args.user.verticalId,
  active = true,
) {
  const name = `Позиція ${randomUUID()}`;
  const [row] = await args.ctx.db
    .insert(schema.position)
    .values({
      verticalId,
      name,
      nameKey: positionNameKey(name),
      createdBy: args.user.id,
      isActive: active,
    })
    .returning({ id: schema.position.id });
  return row!.id;
}

async function source(
  args: Args,
  over: Partial<typeof schema.vacancy.$inferInsert> = {},
) {
  const lead = await addUser(args, 'TEAM_LEAD');
  const positionId = await position(args);
  const opened = new Date('2026-10-01T09:00:00.000Z');
  const [row] = await args.ctx.db
    .insert(schema.vacancy)
    .values({
      verticalId: args.user.verticalId,
      positionId,
      title: 'Медіабаєр — Facebook',
      teamLeadId: lead.id,
      recruiterInitiated: false,
      status: 'OPEN',
      headcount: 3,
      seniority: 'Мідл',
      workFormat: 'HYBRID',
      employmentType: 'Повна зайнятість',
      location: 'Київ',
      salaryMinMinor: 300000n,
      salaryMaxMinor: 500000n,
      salaryCurrency: 'USD',
      priorityFlag: 'URGENT',
      probationDays: 60,
      descriptionDoc: doc('Опис вакансії'),
      requirementsDoc: doc('Вимоги'),
      openedAt: opened,
      createdBy: args.user.id,
      ...over,
    })
    .returning({ id: schema.vacancy.id });
  await args.ctx.db.insert(schema.vacancyRecruiter).values({
    vacancyId: row!.id,
    userId: args.user.id,
    assignedBy: args.user.id,
  });
  return { id: row!.id, leadId: lead.id, lead: lead.identity, positionId };
}

const problemOf = async (response: Response) =>
  (await response.json()) as { code: string };

describe('Clone a vacancy over HTTP [STORY-VAC-05-1, VAC-05, D154, D92]', () => {
  it('copies exactly the D154 field set into a private DRAFT of the caller and leaves the source unchanged', async () => {
    await fixture.run(async (args) => {
      const original = await source(args);
      const [before] = await args.ctx.db
        .select()
        .from(schema.vacancy)
        .where(eq(schema.vacancy.id, original.id));
      const response = await routes(args, args.identity).clone(original.id);
      expect(response.status).toBe(201);
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      const copy = (await response.json()) as VacancyDetail;
      expect(copy.id).not.toBe(original.id);
      expect(copy.number).not.toBe(before!.publicNo.toString());

      const [row] = await args.ctx.db
        .select()
        .from(schema.vacancy)
        .where(eq(schema.vacancy.id, copy.id));
      expect(row).toMatchObject({
        verticalId: before!.verticalId,
        positionId: original.positionId,
        title: 'Медіабаєр — Facebook',
        headcount: 3,
        seniority: 'Мідл',
        workFormat: 'HYBRID',
        employmentType: 'Повна зайнятість',
        location: 'Київ',
        salaryMinMinor: 300000n,
        salaryMaxMinor: 500000n,
        salaryCurrency: 'USD',
        probationDays: 90,
        descriptionDoc: doc('Опис вакансії'),
        requirementsDoc: doc('Вимоги'),
        status: 'DRAFT',
        priorityFlag: 'NORMAL',
        teamLeadId: null,
        recruiterInitiated: true,
        source: 'APP',
        openedAt: null,
        closedAt: null,
        cancelledAt: null,
        deletedAt: null,
        createdBy: args.user.id,
        clonedFromVacancyId: original.id,
        version: 1,
      });
      expect(copy).toMatchObject({
        status: 'DRAFT',
        priority: 'NORMAL',
        teamLead: null,
        openedAt: null,
      });

      const [after] = await args.ctx.db
        .select()
        .from(schema.vacancy)
        .where(eq(schema.vacancy.id, original.id));
      expect(after).toEqual(before);
    });
  });

  it('copies no assignment, application or history from the source; only the author is assigned, like on creation', async () => {
    await fixture.run(async (args) => {
      const original = await source(args);
      const other = await addUser(args, 'RECRUITER');
      await args.ctx.db.insert(schema.vacancyRecruiter).values({
        vacancyId: original.id,
        userId: other.id,
        assignedBy: args.user.id,
      });
      const [candidate] = await args.ctx.db
        .insert(schema.candidate)
        .values({
          verticalId: args.user.verticalId,
          fullName: 'Алла Тестова',
          searchName: 'алла тестова',
          sourcerId: args.user.id,
          ownerId: args.user.id,
          sourcerSince: new Date(),
          lastActivityAt: new Date(),
          sourceChannel: 'OTHER',
        })
        .returning({ id: schema.candidate.id });
      await args.ctx.db.insert(schema.application).values({
        candidateId: candidate!.id,
        vacancyId: original.id,
        verticalId: args.user.verticalId,
        positionId: original.positionId,
        teamLeadId: original.leadId,
        stage: 'NEW',
        maxStageReached: 1,
        ownerId: args.user.id,
        sourcerId: args.user.id,
        sourceType: 'DIRECT',
        stageEnteredAt: new Date(),
        lastActivityAt: new Date(),
      });
      const copy = (await (
        await routes(args, args.identity).clone(original.id)
      ).json()) as VacancyDetail;

      expect(copy.recruiters.map((r) => r.id)).toEqual([args.user.id]);
      const assigned = await args.ctx.db
        .select()
        .from(schema.vacancyRecruiter)
        .where(eq(schema.vacancyRecruiter.vacancyId, copy.id));
      expect(assigned.map((r) => r.userId)).toEqual([args.user.id]);
      expect(
        await args.ctx.db
          .select()
          .from(schema.application)
          .where(eq(schema.application.vacancyId, copy.id)),
      ).toEqual([]);
      const events = await args.ctx.db
        .select()
        .from(schema.entityEvent)
        .where(eq(schema.entityEvent.vacancyId, copy.id));
      expect(events.map((e) => e.type).sort()).toEqual([
        'vacancy.cloned',
        'vacancy.created',
        'vacancy.recruiter_assigned',
      ]);
      expect(events.every((e) => e.verticalId === null)).toBe(true);
      const cloned = events.find((e) => e.type === 'vacancy.cloned');
      expect(cloned?.payload).toEqual({ v: 1, sourceVacancyId: original.id });
      expect(
        await args.ctx.db
          .select()
          .from(schema.auditLog)
          .where(
            and(
              eq(schema.auditLog.entityType, 'vacancy'),
              eq(schema.auditLog.entityId, copy.id),
            ),
          ),
      ).toEqual([]);
    });
  });

  it.each(['ON_HOLD', 'FILLED', 'CANCELLED'] as const)(
    'clones a %s vacancy',
    async (status) => {
      await fixture.run(async (args) => {
        const closed = new Date('2026-11-01T09:00:00.000Z');
        const original = await source(args, {
          status,
          ...(status === 'ON_HOLD'
            ? {}
            : {
                closedAt: closed,
                ...(status === 'CANCELLED' ? { cancelledAt: closed } : {}),
              }),
        });
        const response = await routes(args, args.identity).clone(original.id);
        expect(response.status).toBe(201);
        expect(((await response.json()) as VacancyDetail).status).toBe('DRAFT');
      });
    },
  );

  it('keeps an inactive position for the form to replace and clones a source that has no position or content', async () => {
    await fixture.run(async (args) => {
      const inactive = await position(args, args.user.verticalId, false);
      const original = await source(args, { positionId: inactive });
      const copy = (await (
        await routes(args, args.identity).clone(original.id)
      ).json()) as VacancyDetail;
      expect(copy.position?.id).toBe(inactive);

      const bare = await source(args, {
        status: 'CANCELLED',
        positionId: null,
        seniority: null,
        workFormat: null,
        employmentType: null,
        location: null,
        salaryMinMinor: null,
        salaryMaxMinor: null,
        salaryCurrency: null,
        descriptionDoc: null,
        requirementsDoc: null,
        closedAt: new Date('2026-11-01T09:00:00.000Z'),
        cancelledAt: new Date('2026-11-01T09:00:00.000Z'),
      });
      const empty = await routes(args, args.identity).clone(bare.id);
      expect(empty.status).toBe(201);
      expect((await empty.json()) as VacancyDetail).toMatchObject({
        position: null,
        salaryMinMinor: null,
        location: null,
      });
    });
  });

  it('copies the probation length for Admin, who may set it, and resets it for a Recruiter', async () => {
    await fixture.run(async (args) => {
      const original = await source(args);
      const admin = await addUser(args, 'ADMIN', null, true);
      const byAdmin = await routes(args, admin.identity).clone(original.id);
      expect(byAdmin.status).toBe(201);
      expect(((await byAdmin.json()) as VacancyDetail).probationDays).toBe(60);
      const byRecruiter = await routes(args, args.identity).clone(original.id);
      expect(((await byRecruiter.json()) as VacancyDetail).probationDays).toBe(
        90,
      );
    });
  });

  it('replays an idempotent key as the same draft and refuses the key for another source', async () => {
    await fixture.run(async (args) => {
      const first = await source(args);
      const second = await source(args);
      const mine = routes(args, args.identity);
      const key = randomUUID();
      const created = (await (
        await mine.clone(first.id, key)
      ).json()) as VacancyDetail;
      const replay = await mine.clone(first.id, key);
      expect(replay.status).toBe(201);
      expect(((await replay.json()) as VacancyDetail).id).toBe(created.id);
      const drafts = await args.ctx.db
        .select({ id: schema.vacancy.id })
        .from(schema.vacancy)
        .where(
          and(
            eq(schema.vacancy.createdBy, args.user.id),
            eq(schema.vacancy.status, 'DRAFT'),
          ),
        );
      expect(drafts).toHaveLength(1);
      const reused = await mine.clone(second.id, key);
      expect(reused.status).toBe(409);
      expect(await problemOf(reused)).toMatchObject({
        code: 'IDEMPOTENCY_KEY_REUSED',
      });
      const missing = await mine.clone(first.id, null);
      expect(missing.status).toBe(400);
    });
  });

  it('refuses at the draft limit without a vacancy row, an idempotency row or an event', async () => {
    await fixture.run(async (args) => {
      const original = await source(args);
      const mine = routes(args, args.identity);
      await args.ctx.db.insert(schema.vacancy).values(
        Array.from({ length: VACANCY_DRAFT_LIMIT }, (_, n) => ({
          verticalId: args.user.verticalId,
          title: `Чернетка ${n}`,
          recruiterInitiated: true,
          status: 'DRAFT' as const,
          createdBy: args.user.id,
        })),
      );
      const counts = async () => {
        const [row] = await args.ctx.db.execute(sql`select
          (select count(*)::int from app.vacancy where created_by = ${args.user.id}) as vacancies,
          (select count(*)::int from app.idempotency_key where user_id = ${args.user.id}) as keys,
          (select count(*)::int from app.entity_event where actor_id = ${args.user.id}) as events`);
        return row;
      };
      const before = await counts();
      const refused = await mine.clone(original.id);
      expect(refused.status).toBe(409);
      expect(await problemOf(refused)).toMatchObject({
        code: 'DRAFT_LIMIT_REACHED',
      });
      expect(await counts()).toEqual(before);
    });
  });

  it(`counts every call: the ${VACANCY_WRITE_RATE_LIMIT.perUser + 1}th clone inside a minute is 429 and writes nothing`, async () => {
    await fixture.run(async (args) => {
      const original = await source(args);
      const mine = routes(args, args.identity);
      for (let n = 0; n < VACANCY_WRITE_RATE_LIMIT.perUser; n += 1)
        expect((await mine.clone(original.id)).status).toBe(201);
      const drafts = async () =>
        (
          await args.ctx.db
            .select({ id: schema.vacancy.id })
            .from(schema.vacancy)
            .where(eq(schema.vacancy.clonedFromVacancyId, original.id))
        ).length;
      expect(await drafts()).toBe(VACANCY_WRITE_RATE_LIMIT.perUser);
      const limited = await mine.clone(original.id);
      expect(limited.status).toBe(429);
      expect(await problemOf(limited)).toMatchObject({ code: 'RATE_LIMITED' });
      expect(await drafts()).toBe(VACANCY_WRITE_RATE_LIMIT.perUser);
    });
  });

  it.each(['ON_HOLD', 'FILLED', 'CANCELLED'] as const)(
    'gives 404 to a Recruiter who is not assigned to a %s source of another recruiter',
    async (status) => {
      await fixture.run(async (args) => {
        const owner = await addUser(args, 'RECRUITER');
        const [foreign] = await args.ctx.db
          .insert(schema.vacancy)
          .values({
            verticalId: args.user.verticalId,
            title: `Чужа ${status}`,
            recruiterInitiated: true,
            status,
            openedAt: new Date('2026-10-01T09:00:00.000Z'),
            positionId: await position(args),
            ...(status === 'FILLED'
              ? { closedAt: new Date('2026-10-20T09:00:00.000Z') }
              : {}),
            ...(status === 'CANCELLED'
              ? {
                  closedAt: new Date('2026-10-20T09:00:00.000Z'),
                  cancelledAt: new Date('2026-10-20T09:00:00.000Z'),
                }
              : {}),
            createdBy: owner.id,
          })
          .returning({ id: schema.vacancy.id });
        await args.ctx.db.insert(schema.vacancyRecruiter).values({
          vacancyId: foreign!.id,
          userId: owner.id,
          assignedBy: owner.id,
        });
        const response = await routes(args, args.identity).clone(foreign!.id);
        expect(response.status).toBe(404);
        expect(await problemOf(response)).toMatchObject({ code: 'NOT_FOUND' });
        const copies = await args.ctx.db
          .select({ id: schema.vacancy.id })
          .from(schema.vacancy)
          .where(eq(schema.vacancy.clonedFromVacancyId, foreign!.id));
        expect(copies).toHaveLength(0);
      });
    },
  );

  it('allows Admin and the Head Recruiter of the vertical; refuses Team Lead, HR and Head HR with 403, Finance and an outsider with 404', async () => {
    await fixture.run(async (args) => {
      const original = await source(args);
      const head = await addUser(args, 'HEAD_RECRUITER');
      const admin = await addUser(args, 'ADMIN', null, true);
      for (const user of [head, admin])
        expect(
          (await routes(args, user.identity).clone(original.id)).status,
        ).toBe(201);
      const refused = [
        ['TEAM_LEAD', original.lead],
        ['HR', (await addUser(args, 'HR')).identity],
        ['HEAD_HR', (await addUser(args, 'HEAD_HR')).identity],
      ] as const;
      for (const [role, identity] of refused) {
        const response = await routes(args, identity).clone(original.id);
        expect(response.status, role).toBe(403);
        expect(await problemOf(response)).toMatchObject({ code: 'FORBIDDEN' });
      }
      const strangerLead = await addUser(args, 'TEAM_LEAD');
      expect(
        (await routes(args, strangerLead.identity).clone(original.id)).status,
      ).toBe(404);
      const finance = await addUser(args, 'FINANCE', null);
      expect(
        (await routes(args, finance.identity).clone(original.id)).status,
      ).toBe(404);
      const otherVertical = randomUUID();
      await args.ctx.db
        .insert(schema.vertical)
        .values({ id: otherVertical, name: `Вертикаль ${otherVertical}` });
      const foreignHead = await addUser(args, 'HEAD_RECRUITER', otherVertical);
      const foreign = await routes(args, foreignHead.identity).clone(
        original.id,
      );
      expect(foreign.status).toBe(404);
      expect(await problemOf(foreign)).toMatchObject({ code: 'NOT_FOUND' });
    });
  });

  it('answers 401 without a session and MFA_REQUIRED to Admin on aal1', async () => {
    await fixture.run(async (args) => {
      const original = await source(args);
      const anonymous = await routes(args, null).clone(original.id);
      expect(anonymous.status).toBe(401);
      const admin = await addUser(args, 'ADMIN', null, false);
      const stepUp = await routes(args, admin.identity).clone(original.id);
      expect(stepUp.status).toBe(401);
      expect(await problemOf(stepUp)).toMatchObject({ code: 'MFA_REQUIRED' });
    });
  });

  it('gives one 404 for a malformed id, an unknown id, a deleted source and another author’s draft', async () => {
    await fixture.run(async (args) => {
      const head = await addUser(args, 'HEAD_RECRUITER');
      const deleted = await source(args, {
        deletedAt: new Date(),
        deletedBy: args.user.id,
        deleteReason: 'Видалено',
      });
      const foreignDraft = await source(args, {
        status: 'DRAFT',
        openedAt: null,
        createdBy: head.id,
      });
      const mine = routes(args, args.identity);
      const bodies: unknown[] = [];
      for (const id of [
        'not-a-uuid',
        randomUUID(),
        deleted.id,
        foreignDraft.id,
      ]) {
        const response = await mine.clone(id);
        expect(response.status, id).toBe(404);
        const body = (await response.json()) as Record<string, unknown>;
        delete body.requestId;
        bodies.push(body);
      }
      for (const body of bodies) expect(body).toEqual(bodies[0]);
    });
  });
});
