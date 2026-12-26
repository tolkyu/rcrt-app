import { sql } from 'drizzle-orm';
import type { drizzle } from 'drizzle-orm/postgres-js';
import type * as schema from '../schema';

type Tx = Parameters<
  Parameters<ReturnType<typeof drizzle<typeof schema>>['transaction']>[0]
>[0];

export async function seedOpenAttempts(tx: Tx): Promise<void> {
  await tx.execute(sql`
    insert into app.polygraph (id, application_id, attempt_no, created_at, updated_at)
    select overlay(overlay(md5('seed:polygraph:' || a.id) placing '4' from 13) placing 'a' from 17)::uuid, a.id, 1, a.stage_entered_at, a.stage_entered_at
    from app.application a
    where a.stage = 'POLYGRAPH' and a.deleted_at is null
      and not exists (select from app.polygraph p where p.application_id = a.id)`);
}
