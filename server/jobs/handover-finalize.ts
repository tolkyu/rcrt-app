import { getDb, type DbExecutor } from '../db';
import { systemClock, type Clock } from '../domain/clock';
import {
  listDueHandovers,
  type DueHandoverCursor,
} from '../repositories/application-handover';
import { finalizeDueHandover } from '../services/application-handover';
import { drainDue, jobContext } from './drain-due';
import { cronSlotKey, runJob, type JobResult } from './run-job';

export const HANDOVER_FINALIZE_JOB = 'handover-finalize';
const BATCH = 500;

export function runHandoverFinalize(
  db: DbExecutor,
  clock: Clock,
  batchSize: number = BATCH,
): Promise<JobResult> {
  return runJob(
    db,
    clock,
    HANDOVER_FINALIZE_JOB,
    cronSlotKey(clock.now()),
    () => {
      const system = jobContext(db, clock);
      return drainDue(clock, batchSize, {
        jobName: HANDOVER_FINALIZE_JOB,
        doneStat: 'finalized',
        list: (after: DueHandoverCursor | null) =>
          listDueHandovers(db, clock.now(), after, batchSize),
        cursorOf: ({ dueAt, id }) => (dueAt ? { dueAt, id } : null),
        process: ({ id }) => finalizeDueHandover(system, id),
        logFields: ({ id }) => ({ applicationId: id }),
        failureMessage: 'handover finalize failed',
      });
    },
  );
}

export const runHandoverFinalizeNow = () =>
  runHandoverFinalize(getDb(), systemClock);
