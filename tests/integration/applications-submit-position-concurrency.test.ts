import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it, vi } from 'vitest';
import * as schema from '../../server/db/schema';
import { submitToPosition } from '../../server/services/application-submit-position';
import {
  admin,
  adminDb,
  applicationsOf,
  clock,
  closeCommitted,
  committedWorld,
  contextFor,
  now,
  runtime,
} from '../support/committed-world';
import { createLockRace } from '../support/lock-race';

const probe = runtime;
afterAll(closeCommitted);

async function groupWorld() {
  const world = await committedWorld();
  const leadOf = async (priority: number) => {
    const id = randomUUID();
    await adminDb.insert(schema.appUser).values({
      id,
      authUserId: randomUUID(),
      email: `${id}@fixture.test`,
      fullName: 'Гонка TEAM_LEAD',
      activatedAt: now,
    });
    await adminDb
      .insert(schema.userRole)
      .values({ userId: id, role: 'TEAM_LEAD', verticalId: world.verticalId });
    await adminDb.insert(schema.teamLeadPriority).values({
      verticalId: world.verticalId,
      userId: id,
      priority,
      updatedBy: world.headId,
    });
    const vacancyId = await world.addVacancy();
    await adminDb
      .update(schema.vacancy)
      .set({ teamLeadId: id })
      .where(eq(schema.vacancy.id, vacancyId));
    return { id, vacancyId };
  };
  const first = await leadOf(0);
  const second = await leadOf(1);
  const submit = (candidateId: string, expectedVacancyId = first.vacancyId) =>
    submitToPosition(
      contextFor(world.recruiterId, world.verticalId),
      { candidateId, positionId: world.positionId, expectedVacancyId },
      randomUUID(),
    );
  return { ...world, first, second, submit };
}

const newCount = async (vacancyIds: string[]) =>
  (
    await adminDb
      .select()
      .from(schema.vacancyStageCount)
      .where(inArray(schema.vacancyStageCount.vacancyId, vacancyIds))
  ).reduce((sum, row) => sum + row.count, 0);

describe('submit to position on separate connections [ROUTE-02, ROUTE-06, ADR-026 §5]', () => {
  it('lets one of two parallel submits win and leaves one application and one counter', async () => {
    expect(clock.now()).toEqual(now);
    const w = await groupWorld();
    for (let round = 0; round < 6; round++) {
      const candidateId = await w.addCandidate();
      const results = await Promise.allSettled([
        w.submit(candidateId),
        w.submit(candidateId),
      ]);
      expect(
        results.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      expect(
        results.find((result) => result.status === 'rejected')?.reason,
      ).toMatchObject({ code: 'ACTIVE_APPLICATION_IN_GROUP' });
      expect(await applicationsOf(candidateId)).toHaveLength(1);
    }
    expect(await newCount([w.first.vacancyId, w.second.vacancyId])).toBe(6);
  });

  it('waits for a priority save that holds the Team Lead and then answers with the new choice', async () => {
    const w = await groupWorld();
    const candidateId = await w.addCandidate();
    const race = createLockRace(admin, probe);
    await expect(
      race(
        (tx) =>
          tx`select id from app.app_user where id = ${w.first.id} for update`,
        async (tx) => {
          await tx`update app.team_lead_priority set priority = 9 where user_id = ${w.first.id}`;
        },
        () => w.submit(candidateId),
      ),
    ).rejects.toMatchObject({ code: 'ROUTING_CHOICE_CHANGED' });
    expect(await applicationsOf(candidateId)).toHaveLength(0);
  });

  it.each(['ON_HOLD', 'FILLED'] as const)(
    'waits for the chosen vacancy going %s and does not submit to it',
    async (status) => {
      const w = await groupWorld();
      const candidateId = await w.addCandidate();
      const race = createLockRace(admin, probe);
      await expect(
        race(
          (tx) =>
            tx`select id from app.vacancy where id = ${w.first.vacancyId} for no key update`,
          async (tx) => {
            await tx`update app.vacancy set status = ${status}, closed_at = ${status === 'FILLED' ? now.toISOString() : null} where id = ${w.first.vacancyId}`;
          },
          () => w.submit(candidateId),
        ),
      ).rejects.toMatchObject({ code: 'ROUTING_CHOICE_CHANGED' });
      expect(await applicationsOf(candidateId)).toHaveLength(0);
      expect(await newCount([w.first.vacancyId, w.second.vacancyId])).toBe(0);
    },
  );

  it('takes users and the candidate before it queues for the vacancies', async () => {
    const w = await groupWorld();
    const candidateId = await w.addCandidate();
    const lowest = [w.first.vacancyId, w.second.vacancyId].sort()[0]!;
    let writing: Promise<unknown> | undefined;
    await admin.begin(async (tx) => {
      await tx`select id from app.vacancy where id = ${lowest} for update`;
      writing = w.submit(candidateId);
      await vi.waitFor(async () => {
        const waiting = await runtime`select 1 from pg_stat_activity
          where datname = current_database() and wait_event_type = 'Lock'
            and query ilike '%for share%'`;
        expect(waiting).toHaveLength(1);
      }, 10_000);
      for (const free of [
        runtime`select id from app.candidate where id = ${candidateId} for no key update skip locked`,
        runtime`select id from app.app_user where id = ${w.first.id} for update skip locked`,
      ])
        expect(await runtime.begin(() => free)).toHaveLength(0);
    });
    await writing;
    expect(await applicationsOf(candidateId)).toHaveLength(1);
  });
});
