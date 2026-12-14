import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { OPEN_APPLICATIONS_LIMIT } from '../../lib/user-constants';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import type { AuthDependencies } from '../../server/services/auth/deps';
import { withdrawApplication } from '../../server/services/application-close';
import { createApplication } from '../../server/services/application-create';
import {
  listOpenApplicationsOfUser,
  reassignApplicationOwners,
} from '../../server/services/application-reassign';
import { deactivateUser } from '../../server/services/user-activation';
import { updateUserRoles } from '../../server/services/user-roles';
import {
  adminDb,
  closeCommitted,
  committedWorld,
  contextFor,
  now,
  runtimeDb,
} from '../support/committed-world';

afterAll(closeCommitted);

const deps = {
  admin: () => ({ setBanned: async () => true }),
} as unknown as AuthDependencies;

type Db = typeof runtimeDb;
type World = Awaited<ReturnType<typeof committedWorld>>;

async function addUser(
  role: string,
  verticalId: string | null,
  options: { active?: boolean } = {},
) {
  const id = randomUUID();
  const active = options.active ?? true;
  await adminDb.insert(schema.appUser).values({
    id,
    authUserId: randomUUID(),
    email: `${id}@fixture.test`,
    fullName: `Заміна ${role} ${id.slice(0, 8)}`,
    activatedAt: now,
    isActive: active,
    deactivatedAt: active ? null : now,
  });
  await adminDb
    .insert(schema.userRole)
    .values({ userId: id, role, verticalId });
  return id;
}

function actor(
  userId: string,
  role: string,
  verticalId: string | null,
  db: Db = runtimeDb,
): RequestContext {
  return {
    ...contextFor(userId, verticalId ?? randomUUID(), db),
    auth: buildAuthContext({
      userId: userId as UserId,
      roles: [{ role, verticalId }],
      aal: 'aal2',
      timezone: 'Europe/Kyiv',
    }),
  };
}

async function scenario() {
  const world = await committedWorld();
  const adminId = await addUser('ADMIN', null);
  const replacementId = await addUser('RECRUITER', world.verticalId);
  const sourcerId = await addUser('RECRUITER', world.verticalId);
  const vacancyId = await world.addVacancy();
  return {
    ...world,
    adminId,
    replacementId,
    sourcerId,
    vacancyId,
    admin: actor(adminId, 'ADMIN', null),
  };
}

type Scenario = Awaited<ReturnType<typeof scenario>>;

async function owned(
  s: Pick<World, 'addCandidate' | 'addApplication'> & {
    vacancyId: string;
    recruiterId: string;
  },
  count = 1,
) {
  const rows = [];
  for (let index = 0; index < count; index++)
    rows.push(
      await s.addApplication(
        await s.addCandidate(),
        s.vacancyId,
        s.recruiterId,
      ),
    );
  return rows;
}

const body = (
  rows: readonly { id: string; version: number }[],
  ownerId: string,
  reason = 'Звільнення рекрутера',
) => ({
  reason,
  items: rows.map((row) => ({
    applicationId: row.id,
    ownerId,
    expectedVersion: row.version,
  })),
});

const reassign = (
  ctx: RequestContext,
  input: ReturnType<typeof body>,
  key: string = randomUUID(),
) => reassignApplicationOwners(ctx, input, key);

const list = (
  ctx: RequestContext,
  userId: string,
  keepVerticalIds?: string[],
) => listOpenApplicationsOfUser(ctx, userId, { keepVerticalIds });

const stored = async (ids: readonly string[]) =>
  adminDb
    .select()
    .from(schema.application)
    .where(inArray(schema.application.id, [...ids]))
    .orderBy(asc(schema.application.id));

const userVersion = async (id: string) =>
  (
    await adminDb.select().from(schema.appUser).where(eq(schema.appUser.id, id))
  )[0]!;

const deactivate = async (s: Scenario, userId: string, db: Db = runtimeDb) =>
  deactivateUser(deps, actor(s.adminId, 'ADMIN', null, db), userId, {
    expectedVersion: (await userVersion(userId)).version,
    reason: '',
  });

describe('GET open applications of a user [STORY-ROLE-06-2, ROLE-06, D24, D43]', () => {
  it('lists only active, not deleted applications the user owns, with replacements of their vertical', async () => {
    const s = await scenario();
    const [open, closed, deleted] = await owned(s, 3);
    await adminDb
      .update(schema.application)
      .set({ stage: 'WITHDRAWN', closedAt: now })
      .where(eq(schema.application.id, closed!.id));
    await adminDb
      .update(schema.application)
      .set({ deletedAt: now, deletedBy: s.adminId, deleteReason: 'Дубль' })
      .where(eq(schema.application.id, deleted!.id));
    const inactive = await addUser('RECRUITER', s.verticalId, {
      active: false,
    });
    const result = await list(s.admin, s.recruiterId);
    expect(result.total).toBe(1);
    expect(result.items).toMatchObject([
      { applicationId: open!.id, version: 1, verticalId: s.verticalId },
    ]);
    const ids = result.replacements.map((row) => row.userId);
    expect(ids).toEqual(
      expect.arrayContaining([s.replacementId, s.sourcerId, s.headId]),
    );
    expect(ids).not.toContain(s.recruiterId);
    expect(ids).not.toContain(inactive);
  });

  it('keeps the row but hides the name of a candidate the caller may not read', async () => {
    const s = await scenario();
    const [open] = await owned(s);
    await adminDb
      .update(schema.candidate)
      .set({ deletedAt: now, deletedBy: s.adminId, deleteReason: 'Дубль' })
      .where(eq(schema.candidate.id, open!.candidateId));
    const result = await list(s.admin, s.recruiterId);
    expect(result.total).toBe(1);
    expect(result.items).toMatchObject([
      { applicationId: open!.id, candidateName: null },
    ]);
  });

  it('caps the list and still reports the total', async () => {
    const s = await scenario();
    await owned(s, OPEN_APPLICATIONS_LIMIT + 2);
    const result = await list(s.admin, s.recruiterId);
    expect(result.items).toHaveLength(OPEN_APPLICATIONS_LIMIT);
    expect(result.total).toBe(OPEN_APPLICATIONS_LIMIT + 2);
  });

  it('leaves out verticals the user keeps a sourcing role in', async () => {
    const s = await scenario();
    await owned(s);
    expect((await list(s.admin, s.recruiterId, [s.verticalId])).total).toBe(0);
    expect((await list(s.admin, s.recruiterId, [randomUUID()])).total).toBe(1);
  });

  it('gives a Head Recruiter only their vertical, and 403 or 404 to everyone else', async () => {
    const s = await scenario();
    await owned(s);
    const head = actor(s.headId, 'HEAD_RECRUITER', s.verticalId);
    expect((await list(head, s.recruiterId)).total).toBe(1);
    const other = await scenario();
    expect(
      (
        await list(
          actor(other.headId, 'HEAD_RECRUITER', other.verticalId),
          s.recruiterId,
        )
      ).total,
    ).toBe(0);
    for (const role of ['RECRUITER', 'TEAM_LEAD', 'HR']) {
      const userId = await addUser(role, s.verticalId);
      await expect(
        list(actor(userId, role, s.verticalId), s.recruiterId),
      ).rejects.toMatchObject({ status: 403 });
    }
    const financeId = await addUser('FINANCE', null);
    await expect(
      list(actor(financeId, 'FINANCE', null), s.recruiterId),
    ).rejects.toMatchObject({ status: 404 });
    await expect(list(s.admin, randomUUID())).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe('POST reassign owner [STORY-ROLE-06-2, ROLE-06, D24, D43, BONUS-05]', () => {
  it('changes the owner only, bumps the version, and writes an event without the reason and an audit row', async () => {
    const s = await scenario();
    const rows = await owned(s, 2);
    const result = await reassign(s.admin, body(rows, s.replacementId));
    expect(result.items.map((item) => item.version)).toEqual([2, 2]);
    const after = await stored(rows.map((row) => row.id));
    for (const row of after)
      expect(row).toMatchObject({
        ownerId: s.replacementId,
        sourcerId: s.recruiterId,
        version: 2,
        stage: 'NEW',
      });
    const events = await adminDb
      .select()
      .from(schema.entityEvent)
      .where(eq(schema.entityEvent.applicationId, rows[0]!.id))
      .orderBy(asc(schema.entityEvent.id));
    expect(events).toMatchObject([
      {
        type: 'application.owner_reassigned',
        payload: { from: s.recruiterId, to: s.replacementId },
      },
    ]);
    expect(JSON.stringify(events[0]!.payload)).not.toContain('Звільнення');
    const [pii] = await adminDb
      .select()
      .from(schema.entityEventPii)
      .where(eq(schema.entityEventPii.eventId, events[0]!.id));
    expect(pii!.data).toMatchObject({ reason: 'Звільнення рекрутера' });
    const audits = await adminDb
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.entityId, rows[0]!.id),
          eq(schema.auditLog.action, 'application.owner_reassigned'),
        ),
      );
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      before: { ownerId: s.recruiterId, version: 1 },
      after: { ownerId: s.replacementId, version: 2 },
    });
  });

  it('replays one Idempotency-Key and refuses it with another body', async () => {
    const s = await scenario();
    const rows = await owned(s);
    const key = randomUUID();
    const first = await reassign(s.admin, body(rows, s.replacementId), key);
    await expect(
      reassign(s.admin, body(rows, s.replacementId), key),
    ).resolves.toEqual(first);
    await expect(
      reassign(s.admin, body(rows, s.sourcerId), key),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
    expect((await stored([rows[0]!.id]))[0]!.version).toBe(2);
  });

  it('lets the Head Recruiter of the vertical reassign in advance and refuses every self-benefit', async () => {
    const s = await scenario();
    const rows = await owned(s);
    const head = actor(s.headId, 'HEAD_RECRUITER', s.verticalId);
    await expect(reassign(head, body(rows, s.headId))).rejects.toMatchObject({
      status: 403,
      code: 'SELF_BENEFIT_FORBIDDEN',
    });
    await expect(
      reassign(head, body(rows, s.replacementId)),
    ).resolves.toMatchObject({ items: [{ ownerId: s.replacementId }] });
    const own = await owned({ ...s, recruiterId: s.headId });
    await expect(
      reassign(head, body(own, s.replacementId)),
    ).rejects.toMatchObject({ code: 'SELF_BENEFIT_FORBIDDEN' });
  });

  it('answers 403 to Recruiter, Team Lead and HR, 404 to a foreign Head Recruiter and Finance', async () => {
    const s = await scenario();
    const rows = await owned(s);
    const input = body(rows, s.replacementId);
    for (const role of ['RECRUITER', 'TEAM_LEAD', 'HR']) {
      const userId = await addUser(role, s.verticalId);
      await expect(
        reassign(actor(userId, role, s.verticalId), input),
      ).rejects.toMatchObject({ status: 403 });
    }
    const other = await scenario();
    await expect(
      reassign(actor(other.headId, 'HEAD_RECRUITER', other.verticalId), input),
    ).rejects.toMatchObject({ status: 404 });
    const financeId = await addUser('FINANCE', null);
    await expect(
      reassign(actor(financeId, 'FINANCE', null), input),
    ).rejects.toMatchObject({ status: 404 });
    expect((await stored([rows[0]!.id]))[0]!.ownerId).toBe(s.recruiterId);
  });

  it('refuses a replacement who is not an eligible recruiter of the vertical and changes nothing', async () => {
    const s = await scenario();
    const rows = await owned(s, 2);
    const other = await scenario();
    const inactive = await addUser('RECRUITER', s.verticalId, {
      active: false,
    });
    const teamLead = await addUser('TEAM_LEAD', s.verticalId);
    for (const ownerId of [other.replacementId, inactive, teamLead]) {
      await expect(
        reassign(s.admin, body(rows, ownerId)),
      ).rejects.toMatchObject({
        status: 400,
        code: 'OWNER_NOT_ELIGIBLE',
      });
    }
    await expect(
      reassign(s.admin, body(rows, s.recruiterId)),
    ).rejects.toMatchObject({ status: 400 });
    expect(
      (await stored(rows.map((row) => row.id))).map((row) => row.version),
    ).toEqual([1, 1]);
  });

  it('writes nothing when one item of the batch is stale, closed or deleted', async () => {
    const s = await scenario();
    const [first, second, third] = await owned(s, 3);
    await expect(
      reassign(
        s.admin,
        body([first!, { ...second!, version: 9 }], s.replacementId),
      ),
    ).rejects.toMatchObject({ status: 409, code: 'STALE_STATE' });
    await adminDb
      .update(schema.application)
      .set({ stage: 'WITHDRAWN', closedAt: now })
      .where(eq(schema.application.id, second!.id));
    await expect(
      reassign(s.admin, body([first!, second!], s.replacementId)),
    ).rejects.toMatchObject({ status: 409, code: 'INVALID_TRANSITION' });
    await adminDb
      .update(schema.application)
      .set({ deletedAt: now, deletedBy: s.adminId, deleteReason: 'Дубль' })
      .where(eq(schema.application.id, third!.id));
    await expect(
      reassign(s.admin, body([first!, third!], s.replacementId)),
    ).rejects.toMatchObject({ status: 404 });
    expect((await stored([first!.id]))[0]).toMatchObject({
      ownerId: s.recruiterId,
      version: 1,
    });
  });
});

describe('deactivation and role removal [STORY-ROLE-06-2, ROLE-06]', () => {
  it('blocks both while an application is open and allows them after the reassignment', async () => {
    const s = await scenario();
    const rows = await owned(s);
    await expect(deactivate(s, s.recruiterId)).rejects.toMatchObject({
      code: 'USER_HAS_OPEN_WORK',
    });
    const removeRoles = async () =>
      updateUserRoles(actor(s.adminId, 'ADMIN', null), s.recruiterId, {
        expectedVersion: (await userVersion(s.recruiterId)).version,
        roles: [{ role: 'HR', verticalId: s.verticalId }],
      });
    await expect(removeRoles()).rejects.toMatchObject({
      code: 'USER_HAS_OPEN_WORK',
    });
    await reassign(s.admin, body(rows, s.replacementId));
    await expect(removeRoles()).resolves.toMatchObject({ version: 2 });
    await expect(deactivate(s, s.recruiterId)).resolves.toMatchObject({
      status: 'DEACTIVATED',
    });
  });

  it('allows removing a role while the user keeps another sourcing role in the vertical', async () => {
    const s = await scenario();
    await owned(s);
    await expect(
      updateUserRoles(actor(s.adminId, 'ADMIN', null), s.recruiterId, {
        expectedVersion: 1,
        roles: [{ role: 'HEAD_RECRUITER', verticalId: s.verticalId }],
      }),
    ).resolves.toMatchObject({ version: 2 });
  });
});

function signal() {
  let resolve = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function paused() {
  const reached = signal();
  const release = signal();
  const db = new Proxy(runtimeDb, {
    get(target, property) {
      const value: unknown = Reflect.get(target, property, target);
      if (property !== 'transaction' || typeof value !== 'function')
        return typeof value === 'function' ? value.bind(target) : value;
      return (run: (tx: Db) => Promise<unknown>) =>
        target.transaction(async (tx) => {
          const result = await run(tx as unknown as Db);
          reached.resolve();
          await release.promise;
          return result;
        });
    },
  });
  return { db, reached: reached.promise, release: release.resolve };
}

const settledAfter = async (promise: Promise<unknown>, ms: number) => {
  let settled = false;
  promise.then(
    () => (settled = true),
    () => (settled = true),
  );
  await new Promise((resolve) => setTimeout(resolve, ms));
  return settled;
};

const activeOwnedBy = async (userId: string) =>
  (
    await adminDb
      .select()
      .from(schema.application)
      .where(eq(schema.application.ownerId, userId))
  ).filter((row) => row.stage === 'NEW');

describe('concurrent writes on separate connections [ROLE-06, STORY-ROLE-06-2]', () => {
  it('makes a deactivation wait for an add to vacancy in flight and then refuses it', async () => {
    const s = await scenario();
    const candidateId = await s.addCandidate();
    const gate = paused();
    const adding = createApplication(
      contextFor(s.recruiterId, s.verticalId, gate.db),
      { candidateId, vacancyId: s.vacancyId },
      randomUUID(),
    );
    await gate.reached;
    const deactivating = deactivate(s, s.recruiterId);
    const refused = expect(deactivating).rejects.toMatchObject({
      code: 'USER_HAS_OPEN_WORK',
    });
    expect(await settledAfter(deactivating, 300)).toBe(false);
    gate.release();
    await adding;
    await refused;
    expect((await userVersion(s.recruiterId)).isActive).toBe(true);
  });

  it('gives no application to a user whose deactivation is in flight', async () => {
    const s = await scenario();
    const candidateId = await s.addCandidate();
    const gate = paused();
    const deactivating = deactivate(s, s.recruiterId, gate.db);
    await gate.reached;
    const adding = createApplication(
      actor(s.headId, 'HEAD_RECRUITER', s.verticalId),
      { candidateId, vacancyId: s.vacancyId },
      randomUUID(),
    );
    const outcome = adding.then(
      () => 'added',
      () => 'refused',
    );
    expect(await settledAfter(adding, 300)).toBe(false);
    gate.release();
    await deactivating;
    expect(await outcome).toBe('refused');
    expect(await activeOwnedBy(s.recruiterId)).toHaveLength(0);
  });

  it('refuses a replacement whose deactivation commits while the reassignment waits', async () => {
    const s = await scenario();
    const rows = await owned(s);
    const gate = paused();
    const deactivating = deactivate(s, s.replacementId, gate.db);
    await gate.reached;
    const moving = reassign(s.admin, body(rows, s.replacementId));
    const refused = expect(moving).rejects.toMatchObject({
      code: 'OWNER_NOT_ELIGIBLE',
    });
    expect(await settledAfter(moving, 300)).toBe(false);
    gate.release();
    await deactivating;
    await refused;
    expect(await activeOwnedBy(s.replacementId)).toHaveLength(0);
  });

  it('serialises a reassignment with a withdraw of the same application without a deadlock', async () => {
    const s = await scenario();
    for (let round = 0; round < 6; round++) {
      const [row] = await owned(s);
      const actions = [
        () => reassign(s.admin, body([row!], s.replacementId)),
        () =>
          withdrawApplication(
            contextFor(s.recruiterId, s.verticalId),
            row!.id,
            { expectedVersion: 1, comment: 'Передумала' },
            randomUUID(),
          ),
      ];
      const results = await Promise.allSettled(
        (round % 2 === 0 ? actions : [...actions].reverse()).map((run) =>
          run(),
        ),
      );
      const lost = results.filter((result) => result.status === 'rejected');
      expect(lost).toHaveLength(1);
      expect(['STALE_STATE', 'FORBIDDEN']).toContain(
        (lost[0]!.reason as { code: string }).code,
      );
    }
  });
});
