import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../../server/db/schema';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { listRoutingGroup } from '../../server/repositories/routing-group';
import {
  admin,
  adminDb,
  closeCommitted,
  now,
  runtimeDb,
} from '../support/committed-world';
import {
  declined,
  handOver,
  reconciled,
  routingWorld,
  successorsOf,
  type RoutingWorld,
} from '../support/routing-world';
import { offerFixtures, terms } from './offer-fixtures';

let fix: Awaited<ReturnType<typeof offerFixtures>>;

beforeAll(async () => {
  await routingWorld();
  fix = await offerFixtures(admin);
});
afterAll(() => closeCommitted());

type Stage = (typeof schema.application.$inferSelect)['stage'];
type OfferStatus = (typeof schema.offer.$inferSelect)['status'];

const outcome = (status: OfferStatus) =>
  ({
    DRAFT: {},
    SENT: fix.sent,
    ACCEPTED: {
      ...fix.sent,
      accepted_at: now.toISOString(),
      confirmed_start_date: '2026-12-01',
      answered_on: '2026-11-21',
    },
    DECLINED: {
      ...fix.sent,
      declined_at: now.toISOString(),
      decline_reason_code: 'OTHER',
    },
    EXPIRED: { ...fix.sent, expired_at: now.toISOString() },
    SUPERSEDED: {
      ...fix.sent,
      accepted_at: now.toISOString(),
      confirmed_start_date: '2026-12-01',
      answered_on: '2026-11-21',
      superseded_at: now.toISOString(),
      superseded_cause: 'NEW_VERSION',
    },
  })[status];

async function offered(
  world: RoutingWorld,
  vacancyId: string,
  status: OfferStatus = 'ACCEPTED',
  stage: Stage = 'OFFER',
) {
  const candidateId = await world.addCandidate();
  const { id } = await world.addApplication(candidateId, vacancyId);
  await adminDb
    .update(schema.application)
    .set({
      stage,
      maxStageReached: stage === 'PROBATION' ? 7 : 6,
      ...(stage === 'REJECTED'
        ? { closedAt: now, closedReasonCode: 'DUPLICATE' }
        : {}),
    })
    .where(eq(schema.application.id, id));
  const offerId = randomUUID();
  await admin`insert into app.offer ${admin({
    id: offerId,
    application_id: id,
    version_no: 1,
    status,
    created_by: fix.userId,
    ...terms,
    ...outcome(status),
  })}`;
  await recountStageCounts(adminDb);
  return { candidateId, applicationId: id, offerId };
}

const supersede = (offerId: string) =>
  admin`update app.offer set status = 'SUPERSEDED', superseded_at = now(),
    superseded_cause = 'NEW_VERSION' where id = ${offerId}`;

const deletion = {
  deletedAt: now,
  deleteReason: 'Дублікат',
};

async function placesOf(world: RoutingWorld, vacancyId: string) {
  const rows = await listRoutingGroup(runtimeDb, {
    positionId: world.positionId,
    verticalId: world.verticalId,
  });
  return rows.find(({ id }) => id === vacancyId)?.committedCount;
}

async function single() {
  const world = await routingWorld();
  const { vacancyId } = await world.teamLeadVacancy(0, { headcount: 5 });
  return { world, vacancyId };
}

describe('taken places of a vacancy [ROUTE-11, D182]', () => {
  it('adds each accepted offer at «Офер» to the probation counters', async () => {
    const { world, vacancyId } = await single();
    await offered(world, vacancyId);
    await offered(world, vacancyId);
    await adminDb.insert(schema.vacancyStageCount).values([
      { vacancyId, stage: 'PROBATION', count: 2 },
      { vacancyId, stage: 'PROBATION_PASSED', count: 1 },
    ]);
    const rows = await listRoutingGroup(runtimeDb, {
      positionId: world.positionId,
      verticalId: world.verticalId,
    });
    expect(rows[0]!.committedCount).toBe(5);
  });

  it.each(['DRAFT', 'SENT', 'DECLINED', 'EXPIRED', 'SUPERSEDED'] as const)(
    'does not count a %s offer',
    async (status) => {
      const { world, vacancyId } = await single();
      await offered(world, vacancyId, status);
      expect(await placesOf(world, vacancyId)).toBe(0);
    },
  );

  it('counts an accepted application once after it moved to probation', async () => {
    const { world, vacancyId } = await single();
    await offered(world, vacancyId, 'ACCEPTED', 'PROBATION');
    expect(await placesOf(world, vacancyId)).toBe(1);
  });

  it('does not count the kept acceptance of a closed application', async () => {
    const { world, vacancyId } = await single();
    await offered(world, vacancyId, 'ACCEPTED', 'REJECTED');
    expect(await placesOf(world, vacancyId)).toBe(0);
  });

  it('does not count a deleted application or a deleted candidate', async () => {
    const { world, vacancyId } = await single();
    const gone = await offered(world, vacancyId);
    const erased = await offered(world, vacancyId);
    expect(await placesOf(world, vacancyId)).toBe(2);
    await adminDb
      .update(schema.application)
      .set({ ...deletion, deletedBy: world.headId })
      .where(eq(schema.application.id, gone.applicationId));
    expect(await placesOf(world, vacancyId)).toBe(1);
    await adminDb
      .update(schema.candidate)
      .set({ ...deletion, deletedBy: world.headId })
      .where(eq(schema.candidate.id, erased.candidateId));
    expect(await placesOf(world, vacancyId)).toBe(0);
  });

  it('leaves a deleted vacancy and its acceptance out of the group', async () => {
    const { world, vacancyId } = await single();
    await offered(world, vacancyId);
    const { vacancyId: live } = await world.teamLeadVacancy(1);
    await adminDb
      .update(schema.vacancy)
      .set({ ...deletion, deletedBy: world.headId })
      .where(eq(schema.vacancy.id, vacancyId));
    expect(await placesOf(world, vacancyId)).toBeUndefined();
    expect(await placesOf(world, live)).toBe(0);
  });
});

describe('routing and accepted offers [ROUTE-11, D182]', () => {
  it('passes over a vacancy filled by accepted offers and returns to it when the acceptance is superseded', async () => {
    const world = await routingWorld();
    const source = await world.teamLeadVacancy(0);
    const filled = await world.teamLeadVacancy(1);
    const spare = await world.teamLeadVacancy(2);
    const acceptance = await offered(world, filled.vacancyId);

    const first = await declined(world, source);
    expect(await handOver(world, first.id)).toBe(true);
    expect((await successorsOf(first.id))[0]!.vacancyId).toBe(spare.vacancyId);

    await supersede(acceptance.offerId);
    const second = await declined(world, source);
    expect(await handOver(world, second.id)).toBe(true);
    expect((await successorsOf(second.id))[0]!.vacancyId).toBe(
      filled.vacancyId,
    );
    await reconciled(source.vacancyId, filled.vacancyId, spare.vacancyId);
  });
});
