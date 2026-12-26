import { and, eq, isNull, sql, type SQL } from 'drizzle-orm';
import type { Stage } from '../authz/types';
import type { DbExecutor } from '../db';
import { application } from '../db/schema';
import { applicationColumns } from './application';

export type ApplicationTransitionColumns = Partial<
  Pick<
    typeof application.$inferInsert,
    | 'teamLeadId'
    | 'tlDecision'
    | 'tlDecidedAt'
    | 'tlDecidedBy'
    | 'tlDecidedFor'
    | 'tlRejectedAt'
    | 'tlRemindOn'
    | 'tlEscalateOn'
    | 'submittedAt'
    | 'closedFromStage'
    | 'closedAt'
    | 'closedBy'
    | 'closedReasonCode'
    | 'handoverDueAt'
    | 'handoverAt'
    | 'handoverOffer'
  >
>;

export type LockedApplication = NonNullable<
  Awaited<ReturnType<typeof lockApplicationForTransition>>
>;

export async function findApplicationRefs(
  db: DbExecutor,
  scope: SQL,
  applicationId: string,
) {
  const [row] = await db
    .select({
      candidateId: application.candidateId,
      vacancyId: application.vacancyId,
    })
    .from(application)
    .where(and(eq(application.id, applicationId), scope))
    .limit(1);
  return row ?? null;
}

export async function findApplicationVersion(
  db: DbExecutor,
  applicationId: string,
): Promise<number | null> {
  const [row] = await db
    .select({ version: application.version })
    .from(application)
    .where(eq(application.id, applicationId))
    .limit(1);
  return row?.version ?? null;
}

export async function lockApplicationForTransition(
  db: DbExecutor,
  applicationId: string,
  scopes: { readonly read: SQL; readonly write: SQL },
) {
  const [row] = await db
    .select({
      ...applicationColumns,
      maxStageReached: application.maxStageReached,
      teamLeadId: application.teamLeadId,
      tlDecision: application.tlDecision,
      closedAt: application.closedAt,
      closedBy: application.closedBy,
      closedFromStage: application.closedFromStage,
      closedReasonCode: application.closedReasonCode,
      tlRejectedAt: application.tlRejectedAt,
      handoverDueAt: application.handoverDueAt,
      handoverAt: application.handoverAt,
      routed: application.routed,
      canWrite: sql<boolean>`coalesce(${scopes.write}, false)`,
    })
    .from(application)
    .where(and(eq(application.id, applicationId), scopes.read))
    .for('update');
  return row ?? null;
}

export async function transitionApplicationRow(
  db: DbExecutor,
  change: {
    readonly id: string;
    readonly expectedVersion: number;
    readonly from: Stage;
    readonly to: Stage;
    readonly maxStageReached: number;
    readonly columns: ApplicationTransitionColumns;
    readonly now: Date;
  },
) {
  const [row] = await db
    .update(application)
    .set({
      ...change.columns,
      stage: change.to,
      maxStageReached: change.maxStageReached,
      ...(change.from === change.to ? {} : { stageEnteredAt: change.now }),
      lastActivityAt: change.now,
      updatedAt: change.now,
      version: sql`${application.version} + 1`,
    })
    .where(
      and(
        eq(application.id, change.id),
        eq(application.version, change.expectedVersion),
        eq(application.stage, change.from),
        isNull(application.deletedAt),
      ),
    )
    .returning(applicationColumns);
  return row ?? null;
}
