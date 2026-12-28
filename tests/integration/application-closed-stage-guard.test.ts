import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import {
  ACTIVE_APPLICATION_STAGES,
  APPLICATION_STAGES,
} from '../../lib/candidate-options';
import * as schema from '../../server/db/schema';
import { isStageMove } from '../../server/domain/pipeline/stage-moves';
import {
  adminDb,
  closeCommitted,
  committedWorld,
  now,
  runtimeDb,
} from '../support/committed-world';

afterAll(closeCommitted);

type Stage = (typeof APPLICATION_STAGES)[number];
type ActiveStage = (typeof ACTIVE_APPLICATION_STAGES)[number];

const terminal = APPLICATION_STAGES.filter(
  (stage) => !ACTIVE_APPLICATION_STAGES.some((active) => active === stage),
);
const closedFrom = (stage: Stage): ActiveStage | null =>
  stage === 'PROBATION_FAILED'
    ? 'PROBATION'
    : stage === 'PROBATION_PASSED'
      ? null
      : 'IN_WORK';

async function closedApplication(
  stage: Stage,
  from: ActiveStage | null = closedFrom(stage),
) {
  const world = await committedWorld();
  const vacancyId = await world.addVacancy();
  const app = await world.addApplication(await world.addCandidate(), vacancyId);
  await adminDb
    .update(schema.application)
    .set({
      stage,
      maxStageReached: 8,
      closedFromStage: from,
      closedAt: now,
      closedReasonCode: stage === 'REJECTED' ? 'TL_DECLINED_PROFILE' : null,
    })
    .where(eq(schema.application.id, app.id));
  return { world, id: app.id };
}

const move = (
  id: string,
  to: Stage,
  columns: Partial<typeof schema.application.$inferInsert> = {
    closedFromStage: null,
    closedAt: null,
  },
) =>
  runtimeDb
    .update(schema.application)
    .set({ stage: to, ...columns })
    .where(eq(schema.application.id, id));

const refusal = { cause: { message: 'APPLICATION_STAGE_CLOSED' } };

const stored = async (id: string) =>
  (
    await adminDb
      .select({ stage: schema.application.stage })
      .from(schema.application)
      .where(eq(schema.application.id, id))
  )[0]!.stage;

describe('closed application stage guard', () => {
  it.each(terminal)(
    'refuses every move the machine lacks from %s',
    async (from) => {
      const { id } = await closedApplication(from);
      const undone = closedFrom(from);
      for (const to of APPLICATION_STAGES) {
        if (to === from) continue;
        const allowed =
          isStageMove(from, to) && (from !== 'REJECTED' || to === undone);
        if (allowed) continue;
        await expect(move(id, to)).rejects.toMatchObject(refusal);
      }
      expect(await stored(id)).toBe(from);
    },
  );

  it.each(ACTIVE_APPLICATION_STAGES.filter((s) => s !== 'PROBATION'))(
    'lets the undo of a rejection return to %s',
    async (to) => {
      const { id } = await closedApplication('REJECTED', to);
      await move(id, to);
      expect(await stored(id)).toBe(to);
    },
  );

  it.each(['PROBATION_PASSED', 'PROBATION_FAILED'] as const)(
    'lets the undo of %s return to probation',
    async (from) => {
      const { id } = await closedApplication(from);
      await move(id, 'PROBATION');
      expect(await stored(id)).toBe('PROBATION');
    },
  );

  it.each([
    ['REJECTED', 'IN_WORK'],
    ['PROBATION_FAILED', 'PROBATION'],
  ] as const)(
    'refuses to leave %s with the closing columns kept',
    async (from, to) => {
      const { id } = await closedApplication(from);
      await expect(move(id, to, {})).rejects.toMatchObject(refusal);
    },
  );

  it('refuses a rewrite of the undo target of a closed row', async () => {
    const { id } = await closedApplication('REJECTED');
    await expect(
      runtimeDb
        .update(schema.application)
        .set({ closedFromStage: 'OFFER' })
        .where(eq(schema.application.id, id)),
    ).rejects.toMatchObject(refusal);
  });

  it('keeps the other writes on a closed row', async () => {
    const { world, id } = await closedApplication('WITHDRAWN');
    await runtimeDb
      .update(schema.application)
      .set({
        stage: 'WITHDRAWN',
        ownerId: world.headId,
        vacancyId: await world.addVacancy(),
        candidateId: await world.addCandidate(),
        version: sql`${schema.application.version} + 1`,
        updatedAt: now,
      })
      .where(eq(schema.application.id, id));
    await adminDb
      .update(schema.application)
      .set({
        deletedAt: now,
        deletedBy: world.headId,
        deleteReason: randomUUID(),
      })
      .where(eq(schema.application.id, id));
    expect(await stored(id)).toBe('WITHDRAWN');
  });

  it('judges a waiting write by the stage a concurrent close committed', async () => {
    const world = await committedWorld();
    const app = await world.addApplication(
      await world.addCandidate(),
      await world.addVacancy(),
    );
    let waiting: Promise<unknown> = Promise.resolve();
    await adminDb.transaction(async (tx) => {
      await tx
        .update(schema.application)
        .set({ stage: 'WITHDRAWN', closedFromStage: 'NEW', closedAt: now })
        .where(eq(schema.application.id, app.id));
      waiting = expect(move(app.id, 'IN_WORK', {})).rejects.toMatchObject(
        refusal,
      );
      await expect
        .poll(async () => {
          const [row] = await tx.execute(
            sql`select count(*)::int as blocked from pg_stat_activity where wait_event_type = 'Lock' and pg_backend_pid() = any(pg_blocking_pids(pid))`,
          );
          return row?.blocked;
        })
        .toBe(1);
    });
    await waiting;
    expect(await stored(app.id)).toBe('WITHDRAWN');
  });
});
