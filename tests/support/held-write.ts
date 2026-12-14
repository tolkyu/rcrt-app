import { sql } from 'drizzle-orm';
import type postgres from 'postgres';
import type { DbExecutor } from '../../server/db';
import { admin, runtimeDb } from './committed-world';

async function queuedBehind(probe: postgres.Sql, holder: number) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const waiting = await probe`
      select 1 from pg_stat_activity
      where ${holder} = any(pg_blocking_pids(pid))
        and query ilike '%for no key update%'
    `;
    if (waiting.length > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('The second write never queued behind the first');
}

export async function whileHeld(
  first: (db: DbExecutor) => Promise<unknown>,
  second: () => Promise<unknown>,
) {
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let ready: (pid: number) => void = () => undefined;
  const holding = new Promise<number>((resolve) => {
    ready = resolve;
  });
  const held = Promise.allSettled([
    runtimeDb.transaction(async (tx) => {
      await first(tx);
      const [row] = await tx.execute(sql`select pg_backend_pid() as pid`);
      ready(Number(row?.pid));
      await released;
    }),
  ]);
  let waiting: Promise<PromiseSettledResult<unknown>[]> | undefined;
  try {
    const pid = await Promise.race([
      holding,
      held.then(([result]) => {
        throw new Error(`The first write ended early: ${result.status}`);
      }),
    ]);
    waiting = Promise.allSettled([second()]);
    await queuedBehind(admin, pid);
  } finally {
    release();
  }
  return { first: (await held)[0]!, second: (await waiting)[0]! };
}
