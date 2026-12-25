import { and, asc, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import type { DbExecutor } from '../db';
import {
  appSetting,
  candidate,
  entityEvent,
  entityEventPii,
  vacancy,
  vertical,
} from '../db/schema';
import { SCREENING_DATA_EVENT_TYPES } from '../events';
import type { RoutingGroupKey } from './routing-group';

const inGroup = (group: RoutingGroupKey) =>
  and(
    eq(vacancy.positionId, group.positionId),
    eq(vacancy.verticalId, group.verticalId),
    isNull(vacancy.deletedAt),
  );

export async function listGroupTeamLeadIds(
  db: DbExecutor,
  group: RoutingGroupKey,
) {
  const rows = await db
    .select({ teamLeadId: vacancy.teamLeadId })
    .from(vacancy)
    .where(inGroup(group));
  return rows.flatMap(({ teamLeadId }) => teamLeadId ?? []);
}

export async function lockRoutingVacancies(
  db: DbExecutor,
  sourceVacancyId: string,
  group: RoutingGroupKey | null,
  targetVacancyId?: string,
) {
  return db
    .select({ id: vacancy.id, teamLeadId: vacancy.teamLeadId })
    .from(vacancy)
    .where(
      or(
        inArray(
          vacancy.id,
          [sourceVacancyId, targetVacancyId].filter((id) => id !== undefined),
        ),
        group ? inGroup(group) : undefined,
      ),
    )
    .orderBy(asc(vacancy.id))
    .for('share');
}

export async function lockRoutingCandidate(
  db: DbExecutor,
  candidateId: string,
) {
  const [row] = await db
    .select({
      verticalId: candidate.verticalId,
      deletedAt: candidate.deletedAt,
      mergedIntoId: candidate.mergedIntoId,
    })
    .from(candidate)
    .where(eq(candidate.id, candidateId))
    .for('no key update');
  return row ?? null;
}

export async function findRoutingSettings(db: DbExecutor, verticalId: string) {
  const [row] = await db
    .select({
      autoRouting: vertical.autoRoutingEnabled,
      cooldownDays: appSetting.routingRejectionCooldownDays,
    })
    .from(vertical)
    .innerJoin(appSetting, eq(appSetting.id, 1))
    .where(eq(vertical.id, verticalId));
  return row!;
}

export async function findScreeningData(db: DbExecutor, applicationId: string) {
  const [row] = await db
    .select({ data: entityEventPii.data })
    .from(entityEvent)
    .innerJoin(entityEventPii, eq(entityEventPii.eventId, entityEvent.id))
    .where(
      and(
        eq(entityEvent.applicationId, applicationId),
        inArray(entityEvent.type, [...SCREENING_DATA_EVENT_TYPES]),
      ),
    )
    .orderBy(desc(entityEvent.occurredAt), desc(entityEvent.id))
    .limit(1);
  return row?.data ?? null;
}
