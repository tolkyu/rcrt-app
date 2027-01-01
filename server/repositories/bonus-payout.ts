import { and, eq, getTableColumns, inArray, sql, type SQL } from 'drizzle-orm';
import type { DbExecutor } from '../db';
import { application, auditLog, bonusPart } from '../db/schema';

export async function lockPayoutParts(
  db: DbExecutor,
  ids: readonly string[],
  scope: SQL,
) {
  const parents = await db
    .select({ id: application.id })
    .from(application)
    .where(
      inArray(
        application.id,
        db
          .select({ id: bonusPart.applicationId })
          .from(bonusPart)
          .where(and(inArray(bonusPart.id, [...ids]), scope)),
      ),
    )
    .orderBy(application.id)
    .for('key share');
  return db
    .select({
      ...getTableColumns(bonusPart),
      candidateId: sql<string>`(select ${application.candidateId} from ${application} where ${application.id} = ${bonusPart.applicationId})`,
      vacancyId: sql<string>`(select ${application.vacancyId} from ${application} where ${application.id} = ${bonusPart.applicationId})`,
    })
    .from(bonusPart)
    .where(
      and(
        inArray(bonusPart.id, [...ids]),
        inArray(
          bonusPart.applicationId,
          parents.map(({ id }) => id),
        ),
        scope,
      ),
    )
    .orderBy(bonusPart.applicationId, bonusPart.kind)
    .for('update');
}

export async function updatePayoutParts(
  db: DbExecutor,
  ids: readonly string[],
  payment: { readonly month: string; readonly actorId: string } | null,
  now: Date,
) {
  await db
    .update(bonusPart)
    .set({
      state: payment ? 'PAID' : 'EARNED',
      payoutMonth: payment ? `${payment.month}-01` : null,
      paidAt: payment ? now : null,
      paidBy: payment?.actorId ?? null,
      updatedAt: now,
    })
    .where(inArray(bonusPart.id, [...ids]));
}

export async function findPayoutReceipt(
  db: DbExecutor,
  operationId: string,
  actorId: string,
) {
  const [row] = await db
    .select({ result: auditLog.after })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.entityType, 'bonus_payment'),
        eq(auditLog.entityId, operationId),
        eq(auditLog.actorId, actorId),
      ),
    )
    .limit(1);
  return row?.result;
}
