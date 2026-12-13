import { and, eq, sql } from 'drizzle-orm';
import type { DbExecutor } from '../db';
import { jobRun } from '../db/schema';

export async function claimJobRun(
  db: DbExecutor,
  row: {
    readonly jobName: string;
    readonly runKey: string;
    readonly now: Date;
    readonly leaseUntil: Date;
  },
): Promise<bigint | null> {
  const rows = await db
    .insert(jobRun)
    .values({
      jobName: row.jobName,
      runKey: row.runKey,
      status: 'RUNNING',
      leaseUntil: row.leaseUntil,
      startedAt: row.now,
    })
    .onConflictDoUpdate({
      target: [jobRun.jobName, jobRun.runKey],
      set: {
        status: 'RUNNING',
        leaseUntil: row.leaseUntil,
        attempt: sql`${jobRun.attempt} + 1`,
        startedAt: row.now,
        finishedAt: null,
        errorCode: null,
      },
      setWhere: sql`${jobRun.status} = 'FAILED' OR (${jobRun.status} = 'RUNNING' AND ${jobRun.leaseUntil} < ${row.now.toISOString()}::timestamptz)`,
    })
    .returning({ id: jobRun.id });
  return rows[0]?.id ?? null;
}

export async function finishJobRun(
  db: DbExecutor,
  id: bigint,
  outcome: {
    readonly status: 'SUCCEEDED' | 'FAILED';
    readonly now: Date;
    readonly stats: Readonly<Record<string, number>>;
    readonly errorCode: string | null;
  },
): Promise<void> {
  await db
    .update(jobRun)
    .set({
      status: outcome.status,
      finishedAt: outcome.now,
      stats: outcome.stats,
      errorCode: outcome.errorCode,
    })
    .where(and(eq(jobRun.id, id), eq(jobRun.status, 'RUNNING')));
}
