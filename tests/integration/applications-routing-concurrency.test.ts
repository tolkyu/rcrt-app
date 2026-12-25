import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { afterAll, describe, expect, it } from 'vitest';
import { createApplication } from '../../server/services/application-create';
import { finalizeHandover } from '../../server/services/application-handover';
import { undoApplicationClose } from '../../server/services/application-undo';
import { admin, closeCommitted, urls } from '../support/committed-world';
import {
  DUE,
  addUser,
  declined,
  handOver,
  ownerContext,
  reconciled,
  routingWorld,
  rowOf,
  successorsOf,
  teamLeadContext,
} from '../support/routing-world';

const probe = postgres(urls.migration, { max: 4, prepare: false });
afterAll(async () => {
  await Promise.all([closeCommitted(), probe.end()]);
});

const two = async () => {
  const world = await routingWorld();
  const source = await world.teamLeadVacancy(0);
  const target = await world.teamLeadVacancy(1);
  return { world, source, target };
};

type Table = 'app_user' | 'candidate' | 'vacancy' | 'application';

const isLocked = (table: Table, id: string) =>
  probe
    .begin(
      (tx) =>
        tx`select 1 from ${tx(`app.${table}`)} where id = ${id} for update nowait`,
    )
    .then(
      () => false,
      (error: { code?: string }) => {
        if (error.code === '55P03') return true;
        throw error;
      },
    );

async function waitingBehind(pid: number) {
  const deadline = Date.now() + 10_000;
  for (;;) {
    const waiting = await probe`select 1 from pg_stat_activity
      where ${pid} = any(pg_blocking_pids(pid))`;
    if (waiting.length > 0) return;
    if (Date.now() > deadline)
      throw new Error('Nothing queued behind the lock');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

async function whileLocked<T>(
  change: (tx: postgres.TransactionSql) => Promise<unknown>,
  write: () => Promise<T>,
  inspect: () => Promise<void> = async () => undefined,
) {
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let ready: (pid: number) => void = () => undefined;
  const holding = new Promise<number>((resolve) => {
    ready = resolve;
  });
  const session = admin.begin(async (tx) => {
    await change(tx);
    const [row] = await tx`select pg_backend_pid() as pid`;
    ready(row!.pid as number);
    await released;
  });
  let writing: Promise<PromiseSettledResult<Awaited<T>>[]> | undefined;
  try {
    const pid = await holding;
    writing = Promise.allSettled([write()]);
    await waitingBehind(pid);
    await inspect();
  } finally {
    release();
  }
  await session;
  return (await writing!)[0]!;
}

describe('hand-over lock order [ADR-026 §5]', () => {
  it.each([
    ['app_user', { owner: true, candidate: false, vacancy: false, app: false }],
    ['candidate', { owner: true, candidate: true, vacancy: false, app: false }],
    ['vacancy', { owner: true, candidate: true, vacancy: true, app: false }],
    ['application', { owner: true, candidate: true, vacancy: true, app: true }],
  ] as const)(
    'holds only the earlier locks while it waits on the %s row',
    async (held, expected) => {
      const { world, source, target } = await two();
      const old = await declined(world, source);
      const heldId = {
        app_user: target.teamLeadId,
        candidate: old.candidateId,
        vacancy: target.vacancyId,
        application: old.id,
      }[held];
      const result = await whileLocked(
        (tx) =>
          tx`select 1 from ${tx(`app.${held}`)} where id = ${heldId} for update`,
        () => finalizeHandover(ownerContext(world, DUE), old.id),
        async () => {
          if (held !== 'app_user')
            expect(await isLocked('app_user', world.recruiterId)).toBe(
              expected.owner,
            );
          if (held !== 'candidate')
            expect(await isLocked('candidate', old.candidateId)).toBe(
              expected.candidate,
            );
          if (held !== 'vacancy') {
            expect(await isLocked('vacancy', source.vacancyId)).toBe(
              expected.vacancy,
            );
            expect(await isLocked('vacancy', target.vacancyId)).toBe(
              expected.vacancy,
            );
          }
          if (held !== 'application')
            expect(await isLocked('application', old.id)).toBe(expected.app);
        },
      );
      expect(result.status).toBe('fulfilled');
      expect(await successorsOf(old.id)).toHaveLength(1);
    },
  );
});

describe('concurrent hand-overs [ROUTE-03, ROUTE-06, ADR-026 §5]', () => {
  it('creates one successor for the screen call against the job and two screen calls', async () => {
    const { world, source, target } = await two();
    for (let round = 0; round < 4; round++) {
      const old = await declined(world, source);
      const results = await Promise.allSettled([
        finalizeHandover(ownerContext(world, DUE), old.id),
        handOver(world, old.id),
        finalizeHandover(ownerContext(world, DUE), old.id),
      ]);
      expect(results.map(({ status }) => status)).toEqual([
        'fulfilled',
        'fulfilled',
        'fulfilled',
      ]);
      expect(await successorsOf(old.id)).toHaveLength(1);
    }
    expect(await reconciled(source.vacancyId, target.vacancyId)).toEqual([
      { REJECTED: 4 },
      { SUBMITTED_TO_TL: 4 },
    ]);
  });

  it('either undoes or routes, never both', async () => {
    const { world, source, target } = await two();
    for (let round = 0; round < 6; round++) {
      const old = await declined(world, source);
      const [undone, routed] = await Promise.allSettled([
        undoApplicationClose(
          teamLeadContext(world, source.teamLeadId, DUE),
          old.id,
          { expectedVersion: 2 },
          randomUUID(),
        ),
        finalizeHandover(ownerContext(world, DUE), old.id),
      ]);
      expect(routed.status).toBe('fulfilled');
      const successors = await successorsOf(old.id);
      if (undone.status === 'fulfilled') {
        expect(successors).toHaveLength(0);
        expect(await rowOf(old.id)).toMatchObject({
          stage: 'SUBMITTED_TO_TL',
          handoverAt: null,
          routed: false,
        });
      } else {
        expect(undone.reason).toMatchObject({ code: 'PASSED_ON_TO_NEXT_TL' });
        expect(successors).toHaveLength(1);
      }
    }
    await reconciled(source.vacancyId, target.vacancyId);
  });

  it.each(['ON_HOLD', 'FILLED'] as const)(
    'waits for a target that is becoming %s and skips it',
    async (status) => {
      const { world, source, target } = await two();
      const old = await declined(world, source);
      const result = await whileLocked(
        (tx) =>
          tx`update app.vacancy set status = ${status}, closed_at = ${status === 'FILLED' ? DUE.toISOString() : null} where id = ${target.vacancyId}`,
        () => handOver(world, old.id),
      );
      expect(result).toMatchObject({ status: 'fulfilled', value: true });
      expect(await successorsOf(old.id)).toHaveLength(0);
      expect(await rowOf(old.id)).toMatchObject({
        routed: false,
        handoverOffer: null,
      });
    },
  );

  it('ignores a vacancy that joins the group after the locks', async () => {
    const { world, source, target } = await two();
    const { vacancyId: late } = await world.teamLeadVacancy(0, {
      deletedAt: DUE,
      deletedBy: world.headId,
      deleteReason: 'тест',
    });
    const old = await declined(world, source);
    const result = await whileLocked(
      (tx) => tx`select 1 from app.application where id = ${old.id} for update`,
      () => finalizeHandover(ownerContext(world, DUE), old.id),
      async () => {
        await probe`update app.vacancy set deleted_at = null, deleted_by = null, delete_reason = null where id = ${late}`;
      },
    );
    expect(result.status).toBe('fulfilled');
    expect((await successorsOf(old.id))[0]!.vacancyId).toBe(target.vacancyId);
    expect(await reconciled(late)).toEqual([{}]);
  });

  it('answers STALE_STATE when the target Team Lead changes under it and routes on the retry', async () => {
    const { world, source, target } = await two();
    const old = await declined(world, source);
    const replacement = await addUser('TEAM_LEAD', world.verticalId);
    const result = await whileLocked(
      (tx) =>
        tx`update app.vacancy set team_lead_id = ${replacement} where id = ${target.vacancyId}`,
      () => handOver(world, old.id),
    );
    expect(result).toMatchObject({
      status: 'rejected',
      reason: { code: 'STALE_STATE' },
    });
    expect((await rowOf(old.id)).handoverAt).toBeNull();
    expect(await handOver(world, old.id)).toBe(true);
    expect((await successorsOf(old.id))[0]!.teamLeadId).toBe(replacement);
  });

  it('routes two candidates to the last place because a place is taken only at probation', async () => {
    const { world, source, target } = await two();
    const olds = [await declined(world, source), await declined(world, source)];
    await Promise.all(olds.map(({ id }) => handOver(world, id)));
    for (const { id } of olds) expect(await successorsOf(id)).toHaveLength(1);
    expect(await reconciled(target.vacancyId)).toEqual([
      { SUBMITTED_TO_TL: 2 },
    ]);
  });

  it('keeps one active application for two rejected applications of one candidate', async () => {
    const { world, source, target } = await two();
    const second = await world.teamLeadVacancy(2);
    const first = await declined(world, source);
    const other = await declined(world, second, {
      candidateId: first.candidateId,
    });
    const results = await Promise.all([
      handOver(world, first.id),
      handOver(world, other.id),
    ]);
    expect(results).toEqual([true, true]);
    expect(
      (await successorsOf(first.id)).length +
        (await successorsOf(other.id)).length,
    ).toBe(1);
    await reconciled(source.vacancyId, target.vacancyId, second.vacancyId);
  });

  it('does not deadlock against adding the same candidate to a vacancy of the group', async () => {
    const { world, source, target } = await two();
    for (let round = 0; round < 5; round++) {
      const old = await declined(world, source);
      const [added, routed] = await Promise.allSettled([
        createApplication(
          ownerContext(world, DUE),
          { candidateId: old.candidateId, vacancyId: target.vacancyId },
          randomUUID(),
        ),
        handOver(world, old.id),
      ]);
      expect(routed).toMatchObject({ status: 'fulfilled', value: true });
      const successors = await successorsOf(old.id);
      if (added.status === 'fulfilled') expect(successors).toHaveLength(0);
      else {
        expect(added.reason).toMatchObject({
          code: 'ACTIVE_APPLICATION_IN_GROUP',
        });
        expect(successors).toHaveLength(1);
      }
    }
    await reconciled(source.vacancyId, target.vacancyId);
  });
});
