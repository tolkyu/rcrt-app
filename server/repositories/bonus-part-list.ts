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
  vertical,
} from '../db/schema';

export interface BonusPartFilters {
  readonly recipientId?: string | undefined;
  readonly verticalId?: string | undefined;
  readonly positionId?: string | undefined;
  readonly payoutMonth?: string | undefined;
}

const holder = sql<string>`coalesce(${bonusPart.recipientId}, ${application.ownerId})`;
const sortDay = sql<string>`coalesce(${bonusPart.earnedOn}, ${bonusPart.expectedOn})`;

export type BonusPartCursor =
  | { readonly sort: 'date'; readonly day: string; readonly id: string }
  | {
      readonly sort: 'recipient';
      readonly day: string;
      readonly holderId: string;
      readonly id: string;
    };

const share = sql<30 | 70 | 100>`case
  when ${bonusPart.kind} = 'DAY_30' then 30
  when exists (select 1 from app.bonus_part sibling
    where sibling.application_id = ${bonusPart.applicationId} and sibling.kind = 'DAY_30') then 70
  else 100 end`;

const after = (cursor: BonusPartCursor) =>
  cursor.sort === 'date'
    ? sql`(${sortDay}, ${bonusPart.id}) > (${cursor.day}::date, ${cursor.id}::uuid)`
    : sql`(${appUser.fullName}, ${holder}, ${sortDay}, ${bonusPart.id}) > ((select cursor_user.full_name from app.app_user cursor_user where cursor_user.id = ${cursor.holderId}::uuid), ${cursor.holderId}::uuid, ${cursor.day}::date, ${cursor.id}::uuid)`;

const partColumns = {
  id: bonusPart.id,
  kind: bonusPart.kind,
  share,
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
    readonly sort: BonusPartCursor['sort'];
    readonly cursor: BonusPartCursor | null;
    readonly limit: number;
  },
) {
  const { scope, filters, states, sort, cursor, limit } = args;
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
      vacancyNumber: sql<string>`${vacancy.publicNo}::text`,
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
        cursor ? after(cursor) : undefined,
      ),
    )
    .orderBy(
      ...(sort === 'recipient' ? [appUser.fullName, holder] : []),
      sortDay,
      bonusPart.id,
    )
    .limit(limit);
}

export async function listBonusExportRows(
  db: DbExecutor,
  args: Pick<
    Parameters<typeof listBonusParts>[1],
    'scope' | 'filters' | 'states' | 'sort' | 'limit'
  >,
) {
  const hidden = sql`${candidate.deletedAt} is not null or ${candidate.purgedAt} is not null or ${candidate.mergedIntoId} is not null`;
  return db
    .select({
      share,
      state: bonusPart.state,
      amountMinor: bonusPart.amountMinor,
      earnedOn: bonusPart.earnedOn,
      payoutMonth: bonusPart.payoutMonth,
      recruiter: { fullName: appUser.fullName },
      candidateNumber: sql<string>`${candidate.publicNo}::text`,
      candidateName: sql<
        string | null
      >`case when ${hidden} then null else ${candidate.fullName} end`,
      vacancyTitle: vacancy.title,
      vacancyNumber: sql<string>`${vacancy.publicNo}::text`,
      positionName: position.name,
    })
    .from(bonusPart)
    .innerJoin(application, eq(application.id, bonusPart.applicationId))
    .innerJoin(candidate, eq(candidate.id, application.candidateId))
    .innerJoin(vacancy, eq(vacancy.id, application.vacancyId))
    .leftJoin(position, eq(position.id, vacancy.positionId))
    .innerJoin(appUser, eq(appUser.id, holder))
    .where(
      and(
        filtered(args.scope, args.filters),
        args.states ? inArray(bonusPart.state, [...args.states]) : undefined,
      ),
    )
    .orderBy(
      ...(args.sort === 'recipient' ? [appUser.fullName, holder] : []),
      sortDay,
      bonusPart.id,
    )
    .limit(args.limit);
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

export async function listBonusPartValues(db: DbExecutor, scope: SQL) {
  return db
    .selectDistinct({
      positionId: position.id,
      positionName: position.name,
      recruiterId: appUser.id,
      recruiterName: appUser.fullName,
      recruiterActive: appUser.isActive,
      verticalId: vertical.id,
      verticalName: vertical.name,
    })
    .from(bonusPart)
    .innerJoin(application, eq(application.id, bonusPart.applicationId))
    .innerJoin(vacancy, eq(vacancy.id, application.vacancyId))
    .innerJoin(vertical, eq(vertical.id, bonusPart.verticalId))
    .leftJoin(position, eq(position.id, vacancy.positionId))
    .innerJoin(appUser, eq(appUser.id, holder))
    .where(scope);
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
