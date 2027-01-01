import { kyivDate } from '../../lib/kyiv-date';
import { getDb, type DbExecutor } from '../db';
import { systemClock, type Clock } from '../domain/clock';
import { listBonusDue } from '../repositories/bonus-earn';
import { earnDueBonus } from '../services/bonus-earn';
import { drainDue, jobContext } from './drain-due';
import { cronSlotKey, runJob, type JobResult } from './run-job';

export const BONUS_EARN_JOB = 'bonus-earn';
const BATCH = 500;

export function runBonusEarn(
  db: DbExecutor,
  clock: Clock,
  { batchSize = BATCH, runKey = cronSlotKey(clock.now()) } = {},
): Promise<JobResult> {
  return runJob(db, clock, BONUS_EARN_JOB, runKey, () => {
    const system = jobContext(db, clock);
    return drainDue(clock, batchSize, {
      jobName: BONUS_EARN_JOB,
      doneStat: 'synced',
      list: (after: string | null) =>
        listBonusDue(db, kyivDate(clock.now()), after, batchSize),
      cursorOf: ({ id }) => id,
      process: ({ id }) => earnDueBonus(system, id),
      logFields: ({ id }) => ({ applicationId: id }),
      failureMessage: 'bonus sync failed',
    });
  });
}

export const runBonusEarnNow = () => runBonusEarn(getDb(), systemClock);
