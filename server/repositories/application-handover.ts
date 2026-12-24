import {
  and,
  asc,
  eq,
  isNotNull,
  isNull,
  lte,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { DbExecutor } from '../db';
import { application } from '../db/schema';
import { applicationColumns } from './application';

export interface DueHandoverCursor {
  readonly dueAt: Date;
  readonly id: string;
}

export function dueHandoversQuery(
  db: DbExecutor,
  now: Date,
  after: DueHandoverCursor | null,
  limit: number,
) {
  return db
    .select({ id: application.id, dueAt: application.handoverDueAt })
    .from(application)
    .where(
      and(
        isNull(application.handoverAt),
        isNotNull(application.handoverDueAt),
        lte(application.handoverDueAt, now),
        eq(application.stage, 'REJECTED'),
        isNull(application.deletedAt),
        after
          ? sql`(${application.handoverDueAt}, ${application.id}) > (${after.dueAt.toISOString()}::timestamptz, ${after.id}::uuid)`
          : undefined,
      ),
    )
    .orderBy(asc(application.handoverDueAt), asc(application.id))
    .limit(limit);
}

export async function findHandoverRefs(
  db: DbExecutor,
  applicationId: string,
  scope: SQL | null,
) {
  const [row] = await db
    .select({
      candidateId: application.candidateId,
      vacancyId: application.vacancyId,
    })
    .from(application)
    .where(and(eq(application.id, applicationId), scope ?? undefined))
    .limit(1);
  return row ?? null;
}

export async function lockApplicationForHandover(
  db: DbExecutor,
  applicationId: string,
  options: { readonly scope: SQL | null; readonly skipLocked: boolean },
) {
  const query = db
    .select({
      ...applicationColumns,
      handoverDueAt: application.handoverDueAt,
      handoverAt: application.handoverAt,
      closedBy: application.closedBy,
      deletedAt: application.deletedAt,
    })
    .from(application)
    .where(and(eq(application.id, applicationId), options.scope ?? undefined));
  const [row] = await (options.skipLocked
    ? query.for('update', { skipLocked: true })
    : query.for('update'));
  return row ?? null;
}

export async function markHandedOver(
  db: DbExecutor,
  applicationId: string,
  now: Date,
) {
  const [row] = await db
    .update(application)
    .set({ handoverAt: now })
    .where(
      and(
        eq(application.id, applicationId),
        isNull(application.handoverAt),
        eq(application.stage, 'REJECTED'),
      ),
    )
    .returning({ id: application.id });
  return row !== undefined;
}

export async function listDueHandovers(
  db: DbExecutor,
  now: Date,
  after: DueHandoverCursor | null,
  limit: number,
) {
  return dueHandoversQuery(db, now, after, limit);
}
