import { sql } from 'drizzle-orm';
import { VACANCY_DRAFT_LIMIT } from '../../../lib/schemas/vacancy';
import type { DbExecutor } from '../../db';
import { ConflictError } from '../../http/errors';
import { countLiveDrafts } from '../../repositories/vacancy';

export async function assertDraftCapacity(
  tx: DbExecutor,
  authorId: string,
): Promise<void> {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`vacancy:draft-cap:${authorId}`}, 0))`,
  );
  if ((await countLiveDrafts(tx, authorId)) >= VACANCY_DRAFT_LIMIT)
    throw new ConflictError('DRAFT_LIMIT_REACHED');
}
