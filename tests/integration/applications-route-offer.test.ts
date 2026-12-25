import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { buildAuthContext } from '../../server/authz/context';
import type { UserId } from '../../server/authz/types';
import type { RequestContext } from '../../server/context/request-context';
import * as schema from '../../server/db/schema';
import { createApplication } from '../../server/services/application-create';
import { getCandidateCard } from '../../server/services/candidate-card';
import {
  listRoutingOptions,
  routeToNextTeamLead,
} from '../../server/services/application-route-offer';
import { undoApplicationClose } from '../../server/services/application-undo';
import {
  adminDb,
  closeCommitted,
  contextFor,
  now,
} from '../support/committed-world';
import {
  DUE,
  NOTES,
  SUMMARY,
  addUser,
  at,
  declined,
  eventsOf,
  handOver,
  ownerContext,
  reconciled,
  routingWorld,
  rowOf,
  successorsOf,
  type RoutingWorld,
} from '../support/routing-world';

afterAll(closeCommitted);

type Role = Parameters<typeof buildAuthContext>[0]['roles'][number]['role'];

async function actor(
  world: RoutingWorld,
  role: Role,
  verticalId: string | null = world.verticalId,
  userId?: string,
): Promise<RequestContext> {
  const id = userId ?? randomUUID();
  if (!userId) {
    await adminDb.insert(schema.appUser).values({
      id,
      authUserId: randomUUID(),
      email: `${id}@fixture.test`,
      fullName: `Вибір ${role}`,
      activatedAt: now,
    });
    await adminDb
      .insert(schema.userRole)
      .values({ userId: id, role, verticalId });
  }
  return {
    ...contextFor(world.recruiterId, world.verticalId),
    auth: buildAuthContext({
      userId: id as UserId,
      roles: [{ role, verticalId: verticalId as never }],
      aal: 'aal2',
      timezone: 'Europe/Kyiv',
    }),
    clock: { now: () => DUE },
  };
}

const head = (world: RoutingWorld) =>
  actor(world, 'HEAD_RECRUITER', world.verticalId, world.headId);

async function offered(offer: 'SUGGEST' | 'PICK' = 'SUGGEST') {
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
  await handOver(world, old.id);
  expect((await rowOf(old.id)).handoverOffer).toBe(offer);
  return { world, source, target, old };
}

const pick = (
  ctx: RequestContext,
  id: string,
  vacancyId: string,
  extra: { ownerId?: string; expectedVersion?: number; key?: string } = {},
) =>
  routeToNextTeamLead(
    ctx,
    id,
    {
      expectedVersion: extra.expectedVersion ?? 2,
      vacancyId,
      ...(extra.ownerId ? { ownerId: extra.ownerId } : {}),
    },
    extra.key ?? randomUUID(),
  );

const code = (value: string) => ({ code: value });

const cardOffer = async (
  ctx: RequestContext,
  candidateId: string,
  id: string,
) =>
  (await getCandidateCard(ctx, candidateId)).applications.find(
    (item) => item.id === id,
  )?.offer;

describe('the card offer field [ROUTE-08, D217, ADR-026 §9]', () => {
  it('shows the offer to those who may route and to nobody else, while the group is free', async () => {
    const { world, source, target, old } = await offered();
    for (const ctx of [ownerContext(world, DUE), await head(world)])
      expect(await cardOffer(ctx, old.candidateId, old.id)).toBe('SUGGEST');
    const lead = await actor(
      world,
      'TEAM_LEAD',
      world.verticalId,
      source.teamLeadId,
    );
    expect(await cardOffer(lead, old.candidateId, old.id)).toBeUndefined();
    const response = await pick(await head(world), old.id, target.vacancyId);
    const next = await actor(
      world,
      'TEAM_LEAD',
      world.verticalId,
      target.teamLeadId,
    );
    const seen = await getCandidateCard(next, old.candidateId);
    expect(seen.applications.map(({ id }) => id)).toEqual([response.id]);
    expect(JSON.stringify(seen)).not.toMatch(/"offer"|TL_DECLINED_PROFILE/);
    expect(
      await cardOffer(await head(world), old.candidateId, old.id),
    ).toBeUndefined();
  });

  it('drops the offer after the candidate moved to another vertical', async () => {
    const { world, old } = await offered();
    const admin = await actor(world, 'ADMIN', null);
    expect(await cardOffer(admin, old.candidateId, old.id)).toBe('SUGGEST');
    const elsewhere = await routingWorld();
    await adminDb
      .update(schema.candidate)
      .set({ verticalId: elsewhere.verticalId })
      .where(eq(schema.candidate.id, old.candidateId));
    expect(await cardOffer(admin, old.candidateId, old.id)).toBeUndefined();
  });

  it('drops the offer when the group is occupied', async () => {
    const { world, old } = await offered();
    const other = await world.teamLeadVacancy(2);
    await world.addApplication(old.candidateId, other.vacancyId);
    expect(
      await cardOffer(await head(world), old.candidateId, old.id),
    ).toBeUndefined();
  });
});

describe('reading the open offer [ROUTE-08, ROUTE-09, D217]', () => {
  it('lists published vacancies of the group in routing order with skip reasons', async () => {
    const { world, source, target, old } = await offered('PICK');
    const paused = await world.teamLeadVacancy(2, { status: 'ON_HOLD' });
    const draft = await world.teamLeadVacancy(3, {
      status: 'DRAFT',
      openedAt: null,
    });
    const cancelled = await world.teamLeadVacancy(4, {
      status: 'CANCELLED',
      openedAt: null,
      closedAt: now,
      cancelledAt: now,
    });
    const result = await listRoutingOptions(ownerContext(world, DUE), old.id);
    expect(result).toMatchObject({ offer: 'PICK', version: 2, owner: null });
    expect(
      result.items.map(({ vacancyId, skip }) => [vacancyId, skip]),
    ).toEqual([
      [source.vacancyId, 'SOURCE_VACANCY'],
      [target.vacancyId, null],
      [paused.vacancyId, 'NOT_OPEN'],
    ]);
    expect(result.items[1]).toMatchObject({
      title: 'Медіабаєр — Facebook',
      teamLeadName: 'Маршрут TEAM_LEAD',
      priority: 1,
    });
    expect(result.items.map(({ vacancyId }) => vacancyId)).not.toContain(
      draft.vacancyId,
    );
    expect(result.items.map(({ vacancyId }) => vacancyId)).not.toContain(
      cancelled.vacancyId,
    );
  });
});

describe('«Передати» [ROUTE-08, ADR-026 §6]', () => {
  it('creates the successor once, keeps the owner and marks the hop manual', async () => {
    const { world, source, target, old } = await offered();
    const ctx = ownerContext(world, DUE);
    const key = randomUUID();
    const response = await pick(ctx, old.id, target.vacancyId, { key });
    expect(response).toMatchObject({
      vacancyId: target.vacancyId,
      stage: 'SUBMITTED_TO_TL',
      ownerId: world.recruiterId,
      sourceType: 'ROUTED',
    });
    const [next] = await successorsOf(old.id);
    expect(next).toMatchObject({
      id: response.id,
      createdBy: world.recruiterId,
      teamLeadId: target.teamLeadId,
      tlDecision: 'PENDING',
    });
    expect(await rowOf(old.id)).toMatchObject({
      routed: true,
      handoverOffer: null,
      version: 2,
    });
    expect(await reconciled(source.vacancyId, target.vacancyId)).toEqual([
      { REJECTED: 1 },
      { SUBMITTED_TO_TL: 1 },
    ]);
    const events = await eventsOf(response.id);
    expect(events.map(({ type }) => type)).toEqual([
      'application.created',
      'application.routed',
      'application.screening_carried',
    ]);
    expect(events.every((event) => event.actorId === world.recruiterId)).toBe(
      true,
    );
    expect(events[1]!.payload).toMatchObject({
      mode: 'MANUAL',
      recipientUserIds: [target.teamLeadId],
    });
    const [pii] = await adminDb
      .select()
      .from(schema.entityEventPii)
      .where(eq(schema.entityEventPii.eventId, events[2]!.id));
    expect(pii!.data).toEqual({ screeningNotes: NOTES, tlSummary: SUMMARY });

    expect(await pick(ctx, old.id, target.vacancyId, { key })).toEqual(
      response,
    );
    await expect(
      pick(ctx, old.id, source.vacancyId, { key }),
    ).rejects.toMatchObject(code('IDEMPOTENCY_KEY_REUSED'));
    await expect(pick(ctx, old.id, target.vacancyId)).rejects.toMatchObject(
      code('ALREADY_PASSED_ON'),
    );
    await expect(listRoutingOptions(ctx, old.id)).rejects.toMatchObject(
      code('ALREADY_PASSED_ON'),
    );
    expect(await successorsOf(old.id)).toHaveLength(1);
  });

  it.each(['HEAD_RECRUITER', 'ADMIN'] as const)(
    'is allowed for %s',
    async (role) => {
      const { world, target, old } = await offered();
      const ctx =
        role === 'ADMIN'
          ? await actor(world, 'ADMIN', null)
          : await head(world);
      expect((await listRoutingOptions(ctx, old.id)).offer).toBe('SUGGEST');
      const response = await pick(ctx, old.id, target.vacancyId);
      expect(response.ownerId).toBe(world.recruiterId);
    },
  );

  it.each([
    ['another Recruiter of the vertical', 'RECRUITER', true],
    ['a Head Recruiter of another vertical', 'HEAD_RECRUITER', false],
    ['a Recruiter of another vertical', 'RECRUITER', false],
    ['a Team Lead', 'TEAM_LEAD', true],
    ['HR', 'HR', true],
    ['Head HR', 'HEAD_HR', true],
    ['Finance', 'FINANCE', true],
  ] as const)('answers 404 to %s', async (_name, role, sameVertical) => {
    const { world, target, old } = await offered();
    let verticalId: string | null = world.verticalId;
    if (!sameVertical) {
      verticalId = randomUUID();
      await adminDb
        .insert(schema.vertical)
        .values({ id: verticalId, name: `Інша ${verticalId}` });
    }
    if (role === 'FINANCE') verticalId = null;
    const ctx = await actor(world, role, verticalId);
    await expect(listRoutingOptions(ctx, old.id)).rejects.toMatchObject({
      status: 404,
    });
    await expect(pick(ctx, old.id, target.vacancyId)).rejects.toMatchObject({
      status: 404,
    });
    expect(await successorsOf(old.id)).toHaveLength(0);
  });

  it('answers 404 to the Team Lead who rejected and for an unknown application', async () => {
    const { world, source, target, old } = await offered();
    const lead = await actor(
      world,
      'TEAM_LEAD',
      world.verticalId,
      source.teamLeadId,
    );
    await expect(pick(lead, old.id, target.vacancyId)).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      pick(await head(world), randomUUID(), target.vacancyId),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('refuses every vacancy that cannot be chosen', async () => {
    const { world, source, target, old } = await offered();
    const paused = await world.teamLeadVacancy(2, { status: 'ON_HOLD' });
    const draft = await world.teamLeadVacancy(3, {
      status: 'DRAFT',
      openedAt: null,
    });
    const rejecting = await world.teamLeadVacancy(4);
    const earlier = await world.addApplication(
      old.candidateId,
      rejecting.vacancyId,
    );
    await adminDb
      .update(schema.application)
      .set({
        stage: 'REJECTED',
        teamLeadId: rejecting.teamLeadId,
        closedAt: now,
        closedReasonCode: 'TL_DECLINED_PROFILE',
        tlRejectedAt: at(-86_400_000),
        createdAt: at(-90 * 86_400_000),
      })
      .where(eq(schema.application.id, earlier.id));
    const elsewhere = await (await routingWorld()).teamLeadVacancy(0);
    const ctx = ownerContext(world, DUE);
    const { items } = await listRoutingOptions(ctx, old.id);
    expect(
      items.find(({ vacancyId }) => vacancyId === rejecting.vacancyId),
    ).toMatchObject({
      skip: 'REJECTED_RECENTLY',
      rejectedOn: '2026-11-15',
    });
    expect(items.filter(({ rejectedOn }) => rejectedOn !== null)).toHaveLength(
      1,
    );
    for (const vacancyId of [
      source.vacancyId,
      paused.vacancyId,
      draft.vacancyId,
      rejecting.vacancyId,
      elsewhere.vacancyId,
      randomUUID(),
    ])
      await expect(pick(ctx, old.id, vacancyId)).rejects.toMatchObject(
        code('VACANCY_NOT_ELIGIBLE'),
      );
    await expect(
      pick(ctx, old.id, target.vacancyId, { expectedVersion: 1 }),
    ).rejects.toMatchObject(code('STALE_STATE'));
    expect(await rowOf(old.id)).toMatchObject({
      routed: false,
      handoverOffer: 'SUGGEST',
    });
    expect(await successorsOf(old.id)).toHaveLength(0);
  });

  it.each([
    'the group is occupied',
    'a later application in the group was closed',
    'there is no offer',
  ])('ends the offer when %s', async (name) => {
    const { world, target, old } = await offered();
    const other = await world.teamLeadVacancy(2);
    if (name === 'there is no offer')
      await adminDb
        .update(schema.application)
        .set({ handoverOffer: null })
        .where(eq(schema.application.id, old.id));
    else {
      const later = await world.addApplication(
        old.candidateId,
        other.vacancyId,
      );
      await adminDb
        .update(schema.application)
        .set({
          createdAt: at(60_000),
          ...(name.includes('closed')
            ? {
                stage: 'WITHDRAWN' as const,
                closedAt: at(60_000),
                closedReasonCode: 'OTHER',
              }
            : {}),
        })
        .where(eq(schema.application.id, later.id));
    }
    const ctx = ownerContext(world, DUE);
    await expect(listRoutingOptions(ctx, old.id)).rejects.toMatchObject(
      code('ROUTING_OFFER_UNAVAILABLE'),
    );
    await expect(pick(ctx, old.id, target.vacancyId)).rejects.toMatchObject(
      code('ROUTING_OFFER_UNAVAILABLE'),
    );
  });

  it('ends the offer when the candidate is deleted', async () => {
    const { world, target, old } = await offered();
    await adminDb
      .update(schema.candidate)
      .set({ deletedAt: now, deletedBy: world.headId, deleteReason: 'тест' })
      .where(eq(schema.candidate.id, old.candidateId));
    await expect(
      pick(await head(world), old.id, target.vacancyId),
    ).rejects.toMatchObject({ status: expect.any(Number) });
    expect(await successorsOf(old.id)).toHaveLength(0);
  });
});

describe('an offer for the Head Recruiter [D219]', () => {
  async function ineligibleOwner() {
    const world = await routingWorld();
    const source = await world.teamLeadVacancy(0);
    const target = await world.teamLeadVacancy(1);
    const old = await declined(world, source);
    await adminDb
      .delete(schema.userRole)
      .where(eq(schema.userRole.userId, world.recruiterId));
    await handOver(world, old.id);
    expect((await rowOf(old.id)).handoverOffer).toBe('PICK_HEAD');
    return { world, target, old };
  }

  it('asks the Head Recruiter for a new owner when nobody can be taken by default', async () => {
    const { world, target, old } = await ineligibleOwner();
    const ctx = await head(world);
    const replacement = await addUser('RECRUITER', world.verticalId);
    const options = await listRoutingOptions(ctx, old.id);
    expect(options.owner?.defaultOwnerId).toBeNull();
    expect(options.owner?.items.map(({ id }) => id).sort()).toEqual(
      [world.headId, replacement].sort(),
    );
    await expect(pick(ctx, old.id, target.vacancyId)).rejects.toMatchObject({
      status: 400,
    });
    await expect(
      pick(ctx, old.id, target.vacancyId, { ownerId: target.teamLeadId }),
    ).rejects.toMatchObject(code('OWNER_NOT_ELIGIBLE'));
    const response = await pick(ctx, old.id, target.vacancyId, {
      ownerId: replacement,
    });
    expect(response.ownerId).toBe(replacement);
    expect((await successorsOf(old.id))[0]!.sourcerId).toBe(world.recruiterId);
  });

  it('stays closed to the owner even when eligible again', async () => {
    const { world, target, old } = await ineligibleOwner();
    await adminDb.insert(schema.userRole).values({
      userId: world.recruiterId,
      role: 'RECRUITER',
      verticalId: world.verticalId,
    });
    const owner = ownerContext(world, DUE);
    await expect(listRoutingOptions(owner, old.id)).rejects.toMatchObject({
      status: 404,
    });
    await expect(pick(owner, old.id, target.vacancyId)).rejects.toMatchObject({
      status: 404,
    });
    const ctx = await head(world);
    expect((await listRoutingOptions(ctx, old.id)).owner).toEqual({
      defaultOwnerId: world.recruiterId,
      items: [],
    });
    await expect(
      pick(ctx, old.id, target.vacancyId, { ownerId: world.headId }),
    ).rejects.toMatchObject({ status: 400 });
    expect((await pick(ctx, old.id, target.vacancyId)).ownerId).toBe(
      world.recruiterId,
    );
  });
});

describe('concurrent picks [ROUTE-06, ADR-026 §5]', () => {
  it('lets one of two picks through', async () => {
    const { world, source, target, old } = await offered();
    const results = await Promise.allSettled([
      pick(ownerContext(world, DUE), old.id, target.vacancyId),
      pick(await head(world), old.id, target.vacancyId),
    ]);
    const lost = results.filter(({ status }) => status === 'rejected');
    expect(lost).toHaveLength(1);
    expect((lost[0] as PromiseRejectedResult).reason.code).toBe(
      'ALREADY_PASSED_ON',
    );
    expect(await successorsOf(old.id)).toHaveLength(1);
    await reconciled(source.vacancyId, target.vacancyId);
  });

  it('either picks or undoes, never both', async () => {
    for (let round = 0; round < 4; round++) {
      const { world, source, target, old } = await offered();
      const ctx = await head(world);
      const [picked, undone] = await Promise.allSettled([
        pick(ctx, old.id, target.vacancyId),
        undoApplicationClose(ctx, old.id, { expectedVersion: 2 }, randomUUID()),
      ]);
      const successors = await successorsOf(old.id);
      if (picked.status === 'fulfilled') {
        expect(undone).toMatchObject({
          status: 'rejected',
          reason: { code: 'PASSED_ON_TO_NEXT_TL' },
        });
        expect(successors).toHaveLength(1);
      } else {
        expect(undone.status).toBe('fulfilled');
        expect(picked.reason.code).toBe('ROUTING_OFFER_UNAVAILABLE');
        expect(successors).toHaveLength(0);
      }
      await reconciled(source.vacancyId, target.vacancyId);
    }
  });

  it('keeps one active application when the candidate is added to the group meanwhile', async () => {
    for (let round = 0; round < 4; round++) {
      const { world, source, target, old } = await offered();
      const ctx = await head(world);
      const [picked, added] = await Promise.allSettled([
        pick(ctx, old.id, target.vacancyId),
        createApplication(
          ctx,
          { candidateId: old.candidateId, vacancyId: target.vacancyId },
          randomUUID(),
        ),
      ]);
      expect(
        [picked, added].filter(({ status }) => status === 'fulfilled'),
      ).toHaveLength(1);
      if (picked.status === 'rejected')
        expect(picked.reason.code).toBe('ROUTING_OFFER_UNAVAILABLE');
      const active = await adminDb
        .select()
        .from(schema.application)
        .where(eq(schema.application.candidateId, old.candidateId))
        .orderBy(asc(schema.application.id));
      expect(active.filter(({ stage }) => stage !== 'REJECTED')).toHaveLength(
        1,
      );
      await reconciled(source.vacancyId, target.vacancyId);
    }
  });
});
