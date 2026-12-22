import { randomUUID } from 'node:crypto';
import { getDb, type DbExecutor } from '../db';
import { systemClock, type Clock } from '../domain/clock';
import { describeError, logger } from '../observability/logger';
import {
  listDueHandovers,
  type DueHandoverCursor,
} from '../repositories/application-handover';
import { finalizeDueHandover } from '../services/application-handover';
import { runJob, type JobOutcome, type JobResult } from './run-job';

export const HANDOVER_FINALIZE_JOB = 'handover-finalize';
export const HANDOVER_SLOT_MS = 5 * 60 * 1000;
const BATCH = 500;
const TIME_BUDGET_MS = 45_000;

export const handoverSlotKey = (now: Date): string =>
  new Date(
    Math.floor(now.getTime() / HANDOVER_SLOT_MS) * HANDOVER_SLOT_MS,
  ).toISOString();

async function finalizeDue(
  db: DbExecutor,
  clock: Clock,
  batchSize: number,
): Promise<JobOutcome> {
  const deadline = clock.now().getTime() + TIME_BUDGET_MS;
  const system = {
    auth: null,
    db,
    clock,
    requestId: randomUUID(),
    ip: null,
    userAgent: null,
    mutationId: null,
  };
  let finalized = 0;
  let skipped = 0;
  let failed = 0;
  let cursor: DueHandoverCursor | null = null;
  for (;;) {
    const batch = await listDueHandovers(db, clock.now(), cursor, batchSize);
    for (const item of batch) {
      if (clock.now().getTime() >= deadline)
        return {
          complete: false,
          stats: { finalized, skipped, failed },
          errorCode: 'TIME_BUDGET',
        };
      try {
        if (await finalizeDueHandover(system, item.id)) finalized += 1;
        else skipped += 1;
      } catch (error) {
        failed += 1;
        logger.warn(
          {
            jobName: HANDOVER_FINALIZE_JOB,
            applicationId: item.id,
            err: describeError(error),
          },
          'handover finalize failed',
        );
      }
    }
    const last = batch.at(-1);
    if (!last?.dueAt || batch.length < batchSize) break;
    cursor = { dueAt: last.dueAt, id: last.id };
  }
  const stats = { finalized, skipped, failed };
  return failed > 0
    ? { complete: false, stats, errorCode: 'ROW_FAILURES' }
    : { complete: true, stats };
}

export function runHandoverFinalize(
  db: DbExecutor,
  clock: Clock,
  batchSize: number = BATCH,
): Promise<JobResult> {
  return runJob(
    db,
    clock,
    HANDOVER_FINALIZE_JOB,
    handoverSlotKey(clock.now()),
    () => finalizeDue(db, clock, batchSize),
  );
}

export const runHandoverFinalizeNow = () =>
  runHandoverFinalize(getDb(), systemClock);
