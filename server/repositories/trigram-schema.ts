import { sql } from 'drizzle-orm';
import type { DbExecutor } from '../db';

let trigramSchema: Promise<string> | null = null;

export function trigramSchemaOf(db: DbExecutor): Promise<string> {
  trigramSchema ??= db
    .execute<{ name: string }>(
      sql`select n.nspname as name from pg_catalog.pg_extension e join pg_catalog.pg_namespace n on n.oid = e.extnamespace where e.extname = 'pg_trgm'`,
    )
    .then((rows) => {
      const name = rows[0]?.name;
      if (!name) throw new Error('pg_trgm is not installed');
      return name;
    })
    .catch((error: unknown) => {
      trigramSchema = null;
      throw error;
    });
  return trigramSchema;
}
