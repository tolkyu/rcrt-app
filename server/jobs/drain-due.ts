import { randomUUID } from 'node:crypto';
import type { SystemContext } from '../context/request-context';
import type { DbExecutor } from '../db';
import type { Clock } from '../domain/clock';
import { describeError, logger } from '../observability/logger';
import type { JobOutcome } from './run-job';

const TIME_BUDGET_MS = 45_000;

export const jobContext = (db: DbExecutor, clock: Clock): SystemContext => ({
  auth: null,
  db,
  clock,
  requestId: randomUUID(),
  ip: null,
  userAgent: null,
  mutationId: null,
});

export async function drainDue<T, C>(
  clock: Clock,
  batchSize: number,
  source: {
    readonly jobName: string;
    readonly doneStat: string;
    readonly list: (after: C | null) => Promise<readonly T[]>;
    readonly cursorOf: (item: T) => C | null;
    readonly process: (item: T) => Promise<boolean>;
    readonly logFields: (item: T) => Readonly<Record<string, string>>;
    readonly failureMessage: string;
  },
): Promise<JobOutcome> {
  const deadline = clock.now().getTime() + TIME_BUDGET_MS;
  let done = 0;
  let skipped = 0;
  let failed = 0;
  const stats = () => ({ [source.doneStat]: done, skipped, failed });
  let cursor: C | null = null;
  for (;;) {
    const batch = await source.list(cursor);
    for (const item of batch) {
      if (clock.now().getTime() >= deadline)
        return { complete: false, stats: stats(), errorCode: 'TIME_BUDGET' };
      try {
        if (await source.process(item)) done += 1;
        else skipped += 1;
      } catch (error) {
        failed += 1;
        logger.warn(
          {
            jobName: source.jobName,
            ...source.logFields(item),
            err: describeError(error),
          },
          source.failureMessage,
        );
      }
    }
    const last = batch.at(-1);
    cursor = last ? source.cursorOf(last) : null;
    if (!cursor || batch.length < batchSize) break;
  }
  return failed > 0
    ? { complete: false, stats: stats(), errorCode: 'ROW_FAILURES' }
    : { complete: true, stats: stats() };
}
