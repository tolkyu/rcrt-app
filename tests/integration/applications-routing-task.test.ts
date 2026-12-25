import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { routeToNextTeamLead } from '../../server/services/application-route-offer';
import { listMyTasks } from '../../server/services/tasks';
import {
  adminDb,
  closeCommitted,
  contextFor,
} from '../support/committed-world';
import {
  DUE,
  addUser,
  declined,
  handOver,
  routingWorld,
  rowOf,
  teamLeadContext,
  type RoutingWorld,
} from '../support/routing-world';

afterAll(closeCommitted);

type Role = 'ADMIN' | 'HEAD_RECRUITER' | 'RECRUITER' | 'HR' | 'FINANCE';
type Offer = 'SUGGEST' | 'PICK' | 'PICK_HEAD';

const roleContext = (
  world: RoutingWorld,
  userId: string,
  role: Role,
): RequestContext => ({
  ...contextFor(userId, world.verticalId),
  auth: buildAuthContext({
    userId: userId as UserId,
    roles: [{ role, verticalId: role === 'ADMIN' ? null : world.verticalId }],
    aal: 'aal2',
    timezone: 'Europe/Kyiv',
  }),
  clock: { now: () => DUE },
});

async function offered(offer: Offer) {
  const world = await routingWorld();
  const source = await world.teamLeadVacancy(0);
  const target = await world.teamLeadVacancy(1);
  const old = await declined(world, source, {
    sourceType: offer === 'SUGGEST' ? 'DIRECT' : 'POSITION',
  });
  if (offer === 'PICK')
    await adminDb
      .update(schema.vertical)
      .set({ autoRoutingEnabled: false })
      .where(eq(schema.vertical.id, world.verticalId));
  if (offer === 'PICK_HEAD')
    await adminDb
      .delete(schema.userRole)
      .where(eq(schema.userRole.userId, world.recruiterId));
  await handOver(world, old.id);
  expect((await rowOf(old.id)).handoverOffer).toBe(offer);
  return { world, source, target, old };
}

const picksFor = async (ctx: RequestContext, applicationId: string) => {
  const { items, total } = await listMyTasks(ctx);
  const found = items.filter(
    (item) =>
      item.kind === 'CHOOSE_NEXT_TL' && item.applicationId === applicationId,
  );
  expect(total).toBeGreaterThanOrEqual(found.length);
  return found;
};

const readers = async (world: RoutingWorld) => ({
  owner: roleContext(world, world.recruiterId, 'RECRUITER'),
  head: roleContext(world, world.headId, 'HEAD_RECRUITER'),
  admin: roleContext(
    world,
    await addUser('RECRUITER', world.verticalId),
    'ADMIN',
  ),
  colleague: roleContext(
    world,
    await addUser('RECRUITER', world.verticalId),
    'RECRUITER',
  ),
});

describe('task «Оберіть наступного тімліда» [ROUTE-08, ROUTE-09, D217, D219]', () => {
  it.each(['SUGGEST', 'PICK'] as const)(
    'goes to the owner only for a %s offer',
    async (offer) => {
      const { world, source, old } = await offered(offer);
      const { owner, head, admin, colleague } = await readers(world);
      const [task] = await picksFor(owner, old.id);
      expect(task).toMatchObject({
        kind: 'CHOOSE_NEXT_TL',
        candidateId: old.candidateId,
        candidateName: 'Катерина Бойко',
        vacancyId: source.vacancyId,
      });
      for (const ctx of [
        head,
        admin,
        colleague,
        teamLeadContext(world, source.teamLeadId, DUE),
      ])
        expect(await picksFor(ctx, old.id)).toEqual([]);
    },
  );

  it('goes to the Head Recruiter and Admin for a PICK_HEAD offer, not to the old owner', async () => {
    const { world, old } = await offered('PICK_HEAD');
    const { owner, head, admin, colleague } = await readers(world);
    expect(await picksFor(head, old.id)).toHaveLength(1);
    expect(await picksFor(admin, old.id)).toHaveLength(1);
    expect(await picksFor(owner, old.id)).toEqual([]);
    expect(await picksFor(colleague, old.id)).toEqual([]);
  });

  it.each([
    ['SUGGEST', 'deactivated'],
    ['PICK', 'without the role'],
  ] as const)(
    'passes a %s offer to the heads while its owner is %s [ROUTE-08, D217]',
    async (offer, state) => {
      const { world, old } = await offered(offer);
      const { owner, head, admin, colleague } = await readers(world);
      const setActive = (isActive: boolean) =>
        adminDb
          .update(schema.appUser)
          .set({ isActive, deactivatedAt: isActive ? null : DUE })
          .where(eq(schema.appUser.id, world.recruiterId));
      if (state === 'deactivated') await setActive(false);
      else
        await adminDb
          .delete(schema.userRole)
          .where(eq(schema.userRole.userId, world.recruiterId));
      expect((await rowOf(old.id)).handoverOffer).toBe(offer);
      expect(await picksFor(head, old.id)).toHaveLength(1);
      expect(await picksFor(admin, old.id)).toHaveLength(1);
      expect(await picksFor(owner, old.id)).toEqual([]);
      expect(await picksFor(colleague, old.id)).toEqual([]);

      if (state === 'deactivated') await setActive(true);
      else
        await adminDb.insert(schema.userRole).values({
          userId: world.recruiterId,
          role: 'RECRUITER',
          verticalId: world.verticalId,
        });
      expect(await picksFor(owner, old.id)).toHaveLength(1);
      expect(await picksFor(head, old.id)).toEqual([]);
      expect(await picksFor(admin, old.id)).toEqual([]);
    },
  );

  it('does not list or count a task for a Head Recruiter in another vertical', async () => {
    const { world, old } = await offered('PICK_HEAD');
    const { head } = await readers(world);
    const other = await routingWorld();
    expect(await picksFor(head, old.id)).toHaveLength(1);
    await expect(
      listMyTasks(roleContext(other, other.headId, 'HEAD_RECRUITER')),
    ).resolves.toEqual({ items: [], total: 0 });
  });

  it('is never given to HR, and Finance gets no task list', async () => {
    const { world, old } = await offered('PICK');
    const reader = await addUser('RECRUITER', world.verticalId);
    await adminDb
      .update(schema.application)
      .set({ maxStageReached: 8 })
      .where(eq(schema.application.id, old.id));
    expect(await picksFor(roleContext(world, reader, 'HR'), old.id)).toEqual(
      [],
    );
    await expect(
      listMyTasks(roleContext(world, reader, 'FINANCE')),
    ).rejects.toMatchObject({ status: 404 });
  });

  it.each(['the group is occupied', 'the candidate is deleted'])(
    'disappears when %s',
    async (name) => {
      const { world, target, old } = await offered('PICK');
      const { owner } = await readers(world);
      expect(await picksFor(owner, old.id)).toHaveLength(1);
      if (name === 'the group is occupied')
        await world.addApplication(old.candidateId, target.vacancyId);
      else
        await adminDb
          .update(schema.candidate)
          .set({
            deletedAt: DUE,
            deletedBy: world.headId,
            deleteReason: 'тест',
          })
          .where(eq(schema.candidate.id, old.candidateId));
      expect(await picksFor(owner, old.id)).toEqual([]);
    },
  );

  it('disappears once the candidate is passed on', async () => {
    const { world, target, old } = await offered('SUGGEST');
    const { owner } = await readers(world);
    await routeToNextTeamLead(
      owner,
      old.id,
      {
        expectedVersion: (await rowOf(old.id)).version,
        vacancyId: target.vacancyId,
      },
      crypto.randomUUID(),
    );
    expect(await picksFor(owner, old.id)).toEqual([]);
  });
});
