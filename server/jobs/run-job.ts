import type { DbExecutor } from '../db';
import type { Clock } from '../domain/clock';
import { describeError, logger } from '../observability/logger';
import { claimJobRun, finishJobRun } from '../repositories/job-run';

const LEASE_MS = 10 * 60 * 1000;
export const CRON_SLOT_MS = 5 * 60 * 1000;

export const cronSlotKey = (now: Date): string =>
  new Date(
    Math.floor(now.getTime() / CRON_SLOT_MS) * CRON_SLOT_MS,
  ).toISOString();

export type JobOutcome =
  | {
      readonly complete: true;
      readonly stats: Readonly<Record<string, number>>;
    }
  | {
      readonly complete: false;
      readonly stats: Readonly<Record<string, number>>;
      readonly errorCode: string;
    };

export type JobResult =
  | { readonly status: 'SKIPPED' }
  | {
      readonly status: 'SUCCEEDED' | 'FAILED';
      readonly stats: Readonly<Record<string, number>>;
    };

export async function runJob(
  db: DbExecutor,
  clock: Clock,
  jobName: string,
  runKey: string,
  work: () => Promise<JobOutcome>,
): Promise<JobResult> {
  const startedAt = clock.now();
  const id = await claimJobRun(db, {
    jobName,
    runKey,
    now: startedAt,
    leaseUntil: new Date(startedAt.getTime() + LEASE_MS),
  });
  if (id === null) return { status: 'SKIPPED' };
  try {
    const outcome = await work();
    const status = outcome.complete ? 'SUCCEEDED' : 'FAILED';
    await finishJobRun(db, id, {
      status,
      now: clock.now(),
      stats: outcome.stats,
      errorCode: outcome.complete ? null : outcome.errorCode,
    });
    return { status, stats: outcome.stats };
  } catch (error) {
    logger.error({ jobName, runKey, err: describeError(error) }, 'job failed');
    await finishJobRun(db, id, {
      status: 'FAILED',
      now: clock.now(),
      stats: {},
      errorCode: 'UNEXPECTED',
    });
    throw error;
  }
}
