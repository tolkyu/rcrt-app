import { and, desc, eq, exists, inArray, sql } from 'drizzle-orm';
import type { DbExecutor } from '../db';
import {
  application,
  bonusPart,
  candidate,
  entityEvent,
  offer,
  probation,
  userRole,
} from '../db/schema';
import type { StoredPart } from '../domain/bonus/part-events';
import type { PartKind, PartRow, Reassignment } from '../domain/bonus/types';

export async function findBonusFacts(db: DbExecutor, applicationId: string) {
  const [row] = await db
    .select({
      stage: application.stage,
      amountMinor: application.bonusAmountMinor,
      scheme: application.bonusScheme,
      fixedAt: application.bonusFixedAt,
      addedAt: application.createdAt,
      ownerId: application.ownerId,
      verticalId: application.verticalId,
      vacancyId: application.vacancyId,
      candidateId: application.candidateId,
      ownerIsAdmin: sql<boolean>`${exists(
        db
          .select({ one: sql`1` })
          .from(userRole)
          .where(
            and(
              eq(userRole.userId, application.ownerId),
              eq(userRole.role, 'ADMIN'),
            ),
          ),
      )}`,
      reassignments: sql<Reassignment[]>`(
        select coalesce(json_agg(json_build_object(
          'on', (e.occurred_at at time zone 'Europe/Kyiv')::date,
          'from', e.payload->>'from',
          'fromIsAdmin', exists (
            select 1 from ${userRole} r
            where r.user_id = (e.payload->>'from')::uuid and r.role = 'ADMIN')
        ) order by e.occurred_at, e.id), '[]'::json)
        from ${entityEvent} e
        where e.application_id = ${application.id}
          and e.type = 'application.owner_reassigned')`,
      hasParts: sql<boolean>`${exists(
        db
          .select({ one: sql`1` })
          .from(bonusPart)
          .where(eq(bonusPart.applicationId, application.id)),
      )}`,
      priorProbationEndedOn: sql<string | null>`(
        select max(prior.actual_end_date)::text
        from ${application} earlier
        join ${probation} prior on prior.application_id = earlier.id
        where earlier.candidate_id = ${application.candidateId}
          and earlier.created_at < ${application.createdAt}
          and prior.status in ('PASSED', 'FAILED')
          and prior.actual_end_date
            <= (${application.createdAt} at time zone 'Europe/Kyiv')::date)`,
      formerEmployee: candidate.formerEmployee,
      formerEmployeeLeftOn: candidate.formerEmployeeLeftOn,
      offerStartOn: offer.confirmedStartDate,
      offerDays: offer.probationDays,
      probationStatus: probation.status,
      probationStartDate: probation.startDate,
      probationPlannedEndDate: probation.plannedEndDate,
      probationActualEndDate: probation.actualEndDate,
      probationClosedAt: probation.closedAt,
    })
    .from(application)
    .innerJoin(candidate, eq(candidate.id, application.candidateId))
    .leftJoin(
      offer,
      and(
        eq(offer.applicationId, application.id),
        eq(offer.status, 'ACCEPTED'),
      ),
    )
    .leftJoin(probation, eq(probation.applicationId, application.id))
    .where(eq(application.id, applicationId))
    .orderBy(desc(offer.versionNo))
    .limit(1);
  return row ?? null;
}

const partColumns = {
  id: bonusPart.id,
  kind: bonusPart.kind,
  state: bonusPart.state,
  amountMinor: bonusPart.amountMinor,
  expectedOn: bonusPart.expectedOn,
  earnedOn: bonusPart.earnedOn,
  recipientId: bonusPart.recipientId,
  recipientIsAdmin: bonusPart.recipientIsAdmin,
  cancelledAt: bonusPart.cancelledAt,
};

export async function lockBonusParts(
  db: DbExecutor,
  applicationId: string,
): Promise<StoredPart[]> {
  return db
    .select(partColumns)
    .from(bonusPart)
    .where(eq(bonusPart.applicationId, applicationId))
    .orderBy(bonusPart.kind)
    .for('update');
}

export async function insertBonusPart(
  db: DbExecutor,
  owner: { readonly applicationId: string; readonly verticalId: string },
  part: PartRow,
  now: Date,
): Promise<string> {
  const [row] = await db
    .insert(bonusPart)
    .values({ ...part, ...owner, createdAt: now, updatedAt: now })
    .returning({ id: bonusPart.id });
  return row!.id;
}

export async function updateBonusPart(
  db: DbExecutor,
  applicationId: string,
  part: PartRow,
  now: Date,
): Promise<void> {
  await db
    .update(bonusPart)
    .set({
      state: part.state,
      amountMinor: part.amountMinor,
      expectedOn: part.expectedOn,
      earnedOn: part.earnedOn,
      recipientId: part.recipientId,
      recipientIsAdmin: part.recipientIsAdmin,
      cancelledAt: part.cancelledAt,
      updatedAt: now,
    })
    .where(
      and(
        eq(bonusPart.applicationId, applicationId),
        eq(bonusPart.kind, part.kind),
      ),
    );
}

export async function deleteBonusPart(
  db: DbExecutor,
  applicationId: string,
  kind: PartKind,
): Promise<void> {
  await db
    .delete(bonusPart)
    .where(
      and(eq(bonusPart.applicationId, applicationId), eq(bonusPart.kind, kind)),
    );
}

export async function listPartStates(
  db: DbExecutor,
  applicationIds: readonly string[],
) {
  if (!applicationIds.length) return [];
  return db
    .select({
      applicationId: bonusPart.applicationId,
      state: bonusPart.state,
    })
    .from(bonusPart)
    .where(inArray(bonusPart.applicationId, [...applicationIds]));
}
