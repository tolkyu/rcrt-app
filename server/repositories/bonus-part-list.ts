import { and, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { PartState } from '../domain/bonus/types';
import type { DbExecutor } from '../db';
import {
  application,
  appUser,
  bonusPart,
  candidate,
  position,
  vacancy,
} from '../db/schema';
import type { TimeUuidCursor } from '../../lib/schemas/cursor';

export interface BonusPartFilters {
  readonly recipientId?: string | undefined;
  readonly verticalId?: string | undefined;
  readonly positionId?: string | undefined;
  readonly payoutMonth?: string | undefined;
}

const holder = sql<string>`coalesce(${bonusPart.recipientId}, ${application.ownerId})`;
const sortDay = sql<string>`coalesce(${bonusPart.earnedOn}, ${bonusPart.expectedOn})`;

const partColumns = {
  id: bonusPart.id,
  kind: bonusPart.kind,
  state: bonusPart.state,
  amountMinor: bonusPart.amountMinor,
  expectedOn: bonusPart.expectedOn,
  earnedOn: bonusPart.earnedOn,
  payoutMonth: bonusPart.payoutMonth,
  recruiter: {
    id: appUser.id,
    fullName: appUser.fullName,
    isActive: appUser.isActive,
  },
};

const filtered = (scope: SQL, filters: BonusPartFilters) =>
  and(
    scope,
    filters.recipientId ? sql`${holder} = ${filters.recipientId}` : undefined,
    filters.verticalId
      ? eq(bonusPart.verticalId, filters.verticalId)
      : undefined,
    filters.positionId ? eq(vacancy.positionId, filters.positionId) : undefined,
    filters.payoutMonth
      ? eq(bonusPart.payoutMonth, `${filters.payoutMonth}-01`)
      : undefined,
  );

export async function listBonusParts(
  db: DbExecutor,
  args: {
    readonly scope: SQL;
    readonly applicationReadable: SQL;
    readonly vacancyReadable: SQL;
    readonly filters: BonusPartFilters;
    readonly states: readonly PartState[] | null;
    readonly cursor: TimeUuidCursor | null;
    readonly limit: number;
  },
) {
  const { scope, filters, states, cursor, limit } = args;
  const hidden = sql`${candidate.deletedAt} is not null or ${candidate.purgedAt} is not null or ${candidate.mergedIntoId} is not null`;
  return db
    .select({
      ...partColumns,
      sortDay,
      verticalId: bonusPart.verticalId,
      applicationId: bonusPart.applicationId,
      candidateId: application.candidateId,
      vacancyId: application.vacancyId,
      candidateNumber: sql<string>`${candidate.publicNo}::text`,
      candidateName: sql<
        string | null
      >`case when ${hidden} then null else ${candidate.fullName} end`,
      vacancyTitle: vacancy.title,
      positionName: position.name,
      linked: sql<boolean>`coalesce((${args.applicationReadable}) and not (${hidden}), false)`,
      vacancyLinked: sql<boolean>`coalesce(${args.vacancyReadable}, false)`,
    })
    .from(bonusPart)
    .innerJoin(application, eq(application.id, bonusPart.applicationId))
    .innerJoin(candidate, eq(candidate.id, application.candidateId))
    .innerJoin(vacancy, eq(vacancy.id, application.vacancyId))
    .leftJoin(position, eq(position.id, vacancy.positionId))
    .innerJoin(appUser, eq(appUser.id, holder))
    .where(
      and(
        filtered(scope, filters),
        states ? inArray(bonusPart.state, [...states]) : undefined,
        cursor
          ? sql`(${sortDay}, ${bonusPart.id}) > (${cursor.at.toISOString().slice(0, 10)}::date, ${cursor.id}::uuid)`
          : undefined,
      ),
    )
    .orderBy(sortDay, bonusPart.id)
    .limit(limit);
}

export async function sumBonusParts(
  db: DbExecutor,
  scope: SQL,
  filters: BonusPartFilters,
) {
  return db
    .select({
      state: bonusPart.state,
      count: sql<number>`count(*)::int`,
      amountMinor: sql<string>`sum(${bonusPart.amountMinor})::text`,
    })
    .from(bonusPart)
    .innerJoin(application, eq(application.id, bonusPart.applicationId))
    .innerJoin(vacancy, eq(vacancy.id, application.vacancyId))
    .where(filtered(scope, filters))
    .groupBy(bonusPart.state);
}

export async function findBonusApplication(
  db: DbExecutor,
  applicationId: string,
  readable: SQL,
  candidateReadable: SQL,
) {
  const [row] = await db
    .select({
      verticalId: application.verticalId,
      ownerId: application.ownerId,
      amountMinor: application.bonusAmountMinor,
      scheme: application.bonusScheme,
    })
    .from(application)
    .innerJoin(candidate, eq(candidate.id, application.candidateId))
    .where(and(eq(application.id, applicationId), readable, candidateReadable));
  return row ?? null;
}

export async function listApplicationBonusParts(
  db: DbExecutor,
  applicationId: string,
  scope: SQL,
) {
  return db
    .select(partColumns)
    .from(bonusPart)
    .innerJoin(application, eq(application.id, bonusPart.applicationId))
    .innerJoin(appUser, eq(appUser.id, holder))
    .where(and(eq(bonusPart.applicationId, applicationId), scope))
    .orderBy(bonusPart.kind);
}
