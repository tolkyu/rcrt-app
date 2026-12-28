import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import * as schema from '../../server/db/schema';
import {
  acceptOffer,
  lockOfferVersions,
} from '../../server/repositories/offer';
import { recountStageCounts } from '../../server/repositories/vacancy-stage-count';
import { withdrawApplication } from '../../server/services/application-close';
import { writeApplicationRecord } from '../../server/services/shared/application-record-write';
import {
  admin,
  adminDb,
  closeCommitted,
  committedWorld,
  contextFor,
  now,
  runtime,
  runtimeDb,
} from '../support/committed-world';
import { createLockRace } from '../support/lock-race';
import { addOffer, offerEventsOf, offersOf } from '../support/offer-exit-world';

afterAll(closeCommitted);

const raceWithLock = createLockRace(admin, runtime);

async function sentOffer() {
  const world = await committedWorld();
  const vacancyId = await world.addVacancy();
  const app = await world.addApplication(await world.addCandidate(), vacancyId);
  const headHrId = randomUUID();
  await adminDb.insert(schema.appUser).values({
    id: headHrId,
    authUserId: randomUUID(),
    email: `${headHrId}@fixture.test`,
    fullName: 'Гонка HEAD_HR',
    activatedAt: now,
  });
  await adminDb.insert(schema.userRole).values({
    userId: headHrId,
    role: 'HEAD_HR',
    verticalId: world.verticalId,
  });
  await adminDb
    .update(schema.application)
    .set({ stage: 'OFFER', maxStageReached: 6 })
    .where(eq(schema.application.id, app.id));
  await recountStageCounts(adminDb);
  const offerId = await addOffer(
    adminDb,
    {
      applicationId: app.id,
      verticalId: world.verticalId,
      userId: headHrId,
      now,
    },
    'SENT',
  );
  const withdraw = () =>
    withdrawApplication(
      contextFor(world.headId, world.verticalId, runtimeDb, 'HEAD_RECRUITER'),
      app.id,
      { expectedVersion: 1 },
      randomUUID(),
    );
  const accept = () =>
    writeApplicationRecord(
      contextFor(headHrId, world.verticalId, runtimeDb, 'HEAD_HR'),
      app.id,
      randomUUID(),
      {
        operation: 'offer.accept',
        permissions: ['application.reject.hr'],
        body: { expectedVersion: 1 },
        write: async ({ tx, locked }) => {
          await lockOfferVersions(tx, locked.id);
          await acceptOffer(
            tx,
            offerId,
            {
              answeredOn: '2026-11-16',
              confirmedStartDate: '2026-12-01',
              outcomeRecordedBy: headHrId,
            },
            now,
          );
          return {
            to: locked.stage,
            columns: {},
            changeKind: 'stage_changed',
            record: async () => undefined,
          };
        },
      },
    );
  return { id: app.id, offerId, headHrId, withdraw, accept };
}

const applicationRow = async (id: string) =>
  (
    await adminDb
      .select()
      .from(schema.application)
      .where(eq(schema.application.id, id))
  )[0]!;

describe('leaving «Офер» against another offer write [ADR-029 §7]', () => {
  it('lets one of a withdrawal and an acceptance win', async () => {
    for (let round = 0; round < 5; round++) {
      const s = await sentOffer();
      const results = await Promise.allSettled([s.withdraw(), s.accept()]);
      const lost = results.filter((result) => result.status === 'rejected');
      expect(lost).toHaveLength(1);
      expect(lost[0]!.reason).toMatchObject({
        status: 409,
        code: 'STALE_STATE',
      });
      const withdrawn = results[0]!.status === 'fulfilled';
      expect(await applicationRow(s.id)).toMatchObject({
        stage: withdrawn ? 'WITHDRAWN' : 'OFFER',
        version: 2,
      });
      expect((await offersOf(adminDb, s.id))[0]!.status).toBe(
        withdrawn ? 'SUPERSEDED' : 'ACCEPTED',
      );
      expect(await offerEventsOf(adminDb, s.id)).toHaveLength(
        withdrawn ? 1 : 0,
      );
    }
  });

  it('refuses a withdrawal that waited behind a committed acceptance', async () => {
    const s = await sentOffer();
    const closing = raceWithLock(
      (tx) => tx`select id from app.application where id = ${s.id} for update`,
      async (tx) => {
        await tx`update app.application set version = version + 1 where id = ${s.id}`;
        await tx`update app.offer set status = 'ACCEPTED', accepted_at = ${now.toISOString()},
          answered_on = '2026-11-16', confirmed_start_date = '2026-12-01'
          where id = ${s.offerId}`;
      },
      () =>
        s.withdraw().then(
          () => 'closed',
          (error: unknown) => error,
        ),
      'select "id"',
    );
    expect(await closing).toMatchObject({ status: 409, code: 'STALE_STATE' });
    expect((await offersOf(adminDb, s.id))[0]!.status).toBe('ACCEPTED');
    expect(await offerEventsOf(adminDb, s.id)).toEqual([]);
  });
});
