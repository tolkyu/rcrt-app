import {
  and,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import {
  ACTIVE_APPLICATION_STAGES,
  APPLICATION_STAGES,
  CANDIDATE_OPTIONS_MAX,
  CANDIDATE_SOURCE_CHANNELS,
} from '../../lib/candidate-options';
import type {
  CandidateCursor,
  CandidateFilters,
} from '../../lib/schemas/candidate';
import type {
  CandidateCardScopes,
  CandidateListScopes,
} from '../authz/candidate-scope';
import type { DbExecutor } from '../db';
import { pgErrorInfo } from '../db/errors';
import { appUser, application, candidate, vacancy } from '../db/schema';
import { trigramSchemaOf } from './trigram-schema';

const participantSchema = z.object({
  id: z.uuid(),
  fullName: z.string(),
  isActive: z.boolean(),
});
const rowSchema = z.object({
  id: z.uuid(),
  publicNo: z.string().regex(/^[1-9]\d{0,18}$/),
  fullName: z.string(),
  currentTitle: z.string().nullable(),
  currentCompany: z.string().nullable(),
  tags: z.array(z.string()),
  sourceChannel: z.enum(CANDIDATE_SOURCE_CHANNELS).nullable(),
  sortAt: z.coerce.date(),
  lastActivityAt: z.coerce.date(),
  status: z.enum(['ACTIVE', 'POOL']).nullable(),
  owner: participantSchema,
  applications: z.array(
    z.object({
      id: z.uuid(),
      stage: z.enum(APPLICATION_STAGES),
      stageEnteredAt: z.coerce.date(),
      probationDays: z.number().int(),
      vacancy: z.object({
        id: z.uuid(),
        publicNo: z.string().regex(/^[1-9]\d{0,18}$/),
        title: z.string(),
      }),
    }),
  ),
});
export type CandidateListRow = z.infer<typeof rowSchema>;

const newer = sql.raw('newer_application');
export const inTalentPool = sql`(not exists (select 1 from ${application} where ${application.candidateId} = ${candidate.id} and ${isNull(application.deletedAt)} and ${inArray(application.stage, [...ACTIVE_APPLICATION_STAGES])}) and not exists (select 1 from ${application} where ${application.candidateId} = ${candidate.id} and ${isNull(application.deletedAt)} and ${application.stage} = 'PROBATION_PASSED' and not exists (select 1 from ${application} as ${newer} where ${newer}.candidate_id = ${application.candidateId} and ${newer}.deleted_at is null and (${newer}.created_at, ${newer}.id) > (${application.createdAt}, ${application.id}))))`;

function filtersWhere(
  filters: CandidateFilters,
  scopes: CandidateListScopes,
): SQL[] {
  const clauses: SQL[] = [];
  const onApplication = (extra: SQL) =>
    sql`exists (select 1 from ${application} where ${application.candidateId} = ${candidate.id} and ${scopes.application} and ${extra})`;
  const onOneApplication = [
    filters.stage && inArray(application.stage, filters.stage),
    filters.vacancyId && eq(application.vacancyId, filters.vacancyId),
  ].filter((clause): clause is SQL => !!clause);
  if (onOneApplication.length)
    clauses.push(onApplication(sql.join(onOneApplication, sql` and `)));
  if (filters.vacancyId)
    clauses.push(
      sql`exists (select 1 from ${vacancy} where ${vacancy.id} = ${filters.vacancyId} and ${isNull(vacancy.deletedAt)} and ${scopes.vacancy})`,
    );
  if (filters.verticalId)
    clauses.push(eq(candidate.verticalId, filters.verticalId));
  if (filters.ownerId) clauses.push(eq(candidate.ownerId, filters.ownerId));
  if (filters.source)
    clauses.push(inArray(candidate.sourceChannel, filters.source));
  if (filters.tags)
    clauses.push(
      sql`${candidate.tags} && array[${sql.join(
        filters.tags.map((tag) => sql`${tag}`),
        sql`, `,
      )}]::text[]`,
    );
  if (filters.poolOnly) clauses.push(scopes.pool, inTalentPool);
  return clauses;
}

export interface CandidateListInput {
  readonly scopes: CandidateListScopes;
  readonly filters: CandidateFilters;
  readonly search: SQL | null;
  readonly cursor: CandidateCursor | null;
  readonly limit: number;
}

export function candidateListQuery(input: CandidateListInput): SQL {
  const { scopes, filters, search, cursor, limit } = input;
  const where = and(
    scopes.candidate,
    ...filtersWhere(filters, scopes),
    search ?? undefined,
    cursor
      ? sql`(${candidate.lastActivityAt}, ${candidate.id}) < (${cursor.lastActivityAt.toISOString()}::timestamptz, ${cursor.id}::uuid)`
      : undefined,
  );
  return sql`
    with page as materialized (
      select ${candidate.id} as id from ${candidate}
      where ${where}
      order by ${candidate.lastActivityAt} desc, ${candidate.id} desc
      limit ${limit}
    )
    select ${candidate.id} as id, ${candidate.publicNo}::text as "publicNo", ${candidate.fullName} as "fullName",
      ${candidate.currentTitle} as "currentTitle", ${candidate.currentCompany} as "currentCompany", ${candidate.tags} as tags,
      ${candidate.sourceChannel} as "sourceChannel",
      to_jsonb(${candidate.lastActivityAt}) as "sortAt",
      to_jsonb(case when ${scopes.pool} then ${candidate.lastActivityAt} else visible.activity end) as "lastActivityAt",
      case when ${scopes.pool} then case when ${inTalentPool} then 'POOL' else 'ACTIVE' end end as status,
      jsonb_build_object('id', ${appUser.id}, 'fullName', ${appUser.fullName}, 'isActive', ${appUser.isActive}) as owner,
      visible.chips as applications
    from page
    join ${candidate} on ${candidate.id} = page.id
    join ${appUser} on ${appUser.id} = ${candidate.ownerId}
    left join lateral (
      select max(${application.lastActivityAt}) as activity,
        coalesce(to_jsonb((array_agg(
          jsonb_build_object('id', ${application.id}, 'stage', ${application.stage}, 'stageEnteredAt', ${application.stageEnteredAt}, 'probationDays', ${vacancy.probationDays},
            'vacancy', jsonb_build_object('id', ${vacancy.id}, 'publicNo', ${vacancy.publicNo}::text, 'title', ${vacancy.title}))
          order by ${application.stageEnteredAt} desc, ${application.id} desc
        ) filter (where ${inArray(application.stage, [...ACTIVE_APPLICATION_STAGES])}))[1:5]), '[]'::jsonb) as chips
      from ${application} join ${vacancy} on ${vacancy.id} = ${application.vacancyId}
      where ${application.candidateId} = ${candidate.id} and ${scopes.application}
    ) visible on true
    order by ${candidate.lastActivityAt} desc, ${candidate.id} desc
  `;
}

export async function listCandidates(
  db: DbExecutor,
  input: CandidateListInput,
): Promise<CandidateListRow[]> {
  const rows = await db.execute(candidateListQuery(input));
  return z.array(rowSchema).parse([...rows]);
}

const optionOwnerSchema = z.object({
  id: z.uuid(),
  fullName: z.string(),
  isActive: z.boolean(),
});
const optionVacancySchema = z.object({
  id: z.uuid(),
  publicNo: z.string().regex(/^[1-9]\d{0,18}$/),
  title: z.string(),
});

export const candidateOwnersQuery = (scopes: CandidateListScopes) => sql`
    select ${appUser.id} as id, ${appUser.fullName} as "fullName", ${appUser.isActive} as "isActive"
    from ${appUser}
    where exists (select 1 from ${candidate} where ${candidate.ownerId} = ${appUser.id} and ${scopes.candidate})
    order by ${appUser.fullName} collate "uk-UA-x-icu", ${appUser.id}
    limit ${CANDIDATE_OPTIONS_MAX}
  `;

export async function listCandidateOwners(
  db: DbExecutor,
  scopes: CandidateListScopes,
) {
  const rows = await db.execute(candidateOwnersQuery(scopes));
  return z.array(optionOwnerSchema).parse([...rows]);
}

export const candidateVacanciesQuery = (scopes: CandidateListScopes) => sql`
    with visible_candidate_vacancies as materialized (
      select distinct ${application.vacancyId} as vacancy_id
      from ${application} join ${candidate} on ${candidate.id} = ${application.candidateId}
      where ${scopes.application} and ${scopes.candidate}
    )
    select ${vacancy.id} as id, ${vacancy.publicNo}::text as "publicNo", ${vacancy.title} as title
    from ${vacancy}
    join visible_candidate_vacancies on visible_candidate_vacancies.vacancy_id = ${vacancy.id}
    where ${isNull(vacancy.deletedAt)} and ${scopes.vacancy}
    order by ${vacancy.publicNo} desc
    limit ${CANDIDATE_OPTIONS_MAX}
  `;

export async function listCandidateVacancies(
  db: DbExecutor,
  scopes: CandidateListScopes,
) {
  const rows = await db.execute(candidateVacanciesQuery(scopes));
  return z.array(optionVacancySchema).parse([...rows]);
}

export const CARD_APPLICATIONS_MAX = 100;

export function candidateCardRowQuery(
  db: DbExecutor,
  candidateId: string,
  scopes: CandidateCardScopes,
) {
  const contacts = scopes.contacts ?? sql`false`;
  return db
    .select({
      id: candidate.id,
      publicNo: candidate.publicNo,
      fullName: candidate.fullName,
      currentTitle: candidate.currentTitle,
      currentCompany: candidate.currentCompany,
      location: candidate.location,
      linkedinUrl: candidate.linkedinUrl,
      portfolioUrls: candidate.portfolioUrls,
      tags: candidate.tags,
      sourceChannel: candidate.sourceChannel,
      salaryMinor: candidate.expectedSalaryMinor,
      salaryCurrency: candidate.expectedSalaryCurrency,
      lastActivityAt: candidate.lastActivityAt,
      version: candidate.version,
      photoFileId: candidate.photoFileId,
      owner: {
        id: appUser.id,
        fullName: appUser.fullName,
        isActive: appUser.isActive,
      },
      sourcerId: candidate.sourcerId,
      status: sql<
        'ACTIVE' | 'POOL' | null
      >`case when ${scopes.pool} then case when ${inTalentPool} then 'POOL' else 'ACTIVE' end end`,
      formerEmployee: sql<
        boolean | null
      >`case when ${scopes.pool} then ${candidate.formerEmployee} end`,
      formerEmployeeLeftOn: sql<
        string | null
      >`case when ${scopes.pool} then to_char(${candidate.formerEmployeeLeftOn}, 'YYYY-MM-DD') end`,
      createdAt: candidate.createdAt,
      seesContacts: sql<boolean>`${contacts}`,
      verticalId: candidate.verticalId,
      canEdit: sql<boolean>`coalesce(${scopes.edit}, false)`,
      canDelete: sql<boolean>`coalesce(${scopes.delete}, false)`,
      canTransfer: sql<boolean>`coalesce(${scopes.transfer}, false)`,
      canSetFormerEmployee: sql<boolean>`coalesce(${scopes.flagSet}, false)`,
      canMerge: sql<boolean>`coalesce(${scopes.merge}, false)`,
      email: sql<
        string | null
      >`case when ${contacts} then ${candidate.email} end`,
      phone: sql<
        string | null
      >`case when ${contacts} then ${candidate.phone} end`,
      telegram: sql<
        string | null
      >`case when ${contacts} then ${candidate.telegram} end`,
    })
    .from(candidate)
    .innerJoin(appUser, eq(appUser.id, candidate.ownerId))
    .where(and(eq(candidate.id, candidateId), scopes.candidate));
}

export async function findCandidateCardRow(
  db: DbExecutor,
  candidateId: string,
  scopes: CandidateCardScopes,
) {
  const [row] = await candidateCardRowQuery(db, candidateId, scopes);
  return row ?? null;
}

export type CandidateCardRow = NonNullable<
  Awaited<ReturnType<typeof findCandidateCardRow>>
>;

export function candidateCardApplicationsQuery(
  db: DbExecutor,
  candidateId: string,
  scopes: CandidateCardScopes,
) {
  const owner = alias(appUser, 'application_owner');
  return db
    .select({
      id: application.id,
      version: application.version,
      canReject: sql<boolean>`coalesce(${scopes.reject}, false)`,
      canWithdraw: sql<boolean>`coalesce(${scopes.withdraw}, false)`,
      stage: application.stage,
      maxStageReached: application.maxStageReached,
      stageEnteredAt: application.stageEnteredAt,
      closedAt: application.closedAt,
      lastActivityAt: application.lastActivityAt,
      routedFromApplicationId: application.routedFromApplicationId,
      probationDays: vacancy.probationDays,
      vacancy: {
        id: vacancy.id,
        publicNo: vacancy.publicNo,
        title: vacancy.title,
      },
      owner: {
        id: owner.id,
        fullName: owner.fullName,
        isActive: owner.isActive,
      },
    })
    .from(application)
    .innerJoin(vacancy, eq(vacancy.id, application.vacancyId))
    .innerJoin(owner, eq(owner.id, application.ownerId))
    .where(and(eq(application.candidateId, candidateId), scopes.application))
    .orderBy(
      sql`${application.closedAt} is null desc`,
      desc(application.stageEnteredAt),
      desc(application.id),
    )
    .limit(CARD_APPLICATIONS_MAX);
}

export type NewCandidate = typeof candidate.$inferInsert;
export type CandidateKeyKind = 'EMAIL' | 'PHONE' | 'TELEGRAM' | 'LINKEDIN';

export class CandidateKeyTakenError extends Error {
  constructor(readonly kind: CandidateKeyKind) {
    super('CANDIDATE_KEY_TAKEN');
  }
}

const KEY_INDEXES: Readonly<Record<string, CandidateKeyKind>> = {
  candidate_email_uq: 'EMAIL',
  candidate_phone_uq: 'PHONE',
  candidate_telegram_uq: 'TELEGRAM',
  candidate_linkedin_uq: 'LINKEDIN',
};

export function mapCandidateKeyViolation(error: unknown): unknown {
  const info = pgErrorInfo(error);
  const kind =
    info?.sqlState === '23505' && info.constraint
      ? KEY_INDEXES[info.constraint]
      : undefined;
  return kind ? new CandidateKeyTakenError(kind) : error;
}

export async function insertCandidate(db: DbExecutor, values: NewCandidate) {
  try {
    const [row] = await db
      .insert(candidate)
      .values(values)
      .returning({ id: candidate.id });
    return row!;
  } catch (error) {
    throw mapCandidateKeyViolation(error);
  }
}

export interface CandidateKeys {
  readonly emailNormalized: string | null;
  readonly phoneE164: string | null;
  readonly telegramNormalized: string | null;
  readonly linkedinNormalized: string | null;
}

export async function findCandidateByKeys(
  db: DbExecutor,
  keys: CandidateKeys,
  readable: SQL,
): Promise<{ id: string; readable: boolean } | null> {
  const matches: SQL[] = [];
  if (keys.emailNormalized)
    matches.push(eq(candidate.emailNormalized, keys.emailNormalized));
  if (keys.phoneE164) matches.push(eq(candidate.phoneE164, keys.phoneE164));
  if (keys.telegramNormalized)
    matches.push(eq(candidate.telegramNormalized, keys.telegramNormalized));
  if (keys.linkedinNormalized)
    matches.push(eq(candidate.linkedinNormalized, keys.linkedinNormalized));
  if (matches.length === 0) return null;
  const isReadable = sql<boolean>`coalesce(${readable}, false)`;
  const [row] = await db
    .select({ id: candidate.id, readable: isReadable })
    .from(candidate)
    .where(
      and(
        isNull(candidate.deletedAt),
        isNull(candidate.purgedAt),
        or(...matches),
      ),
    )
    .orderBy(desc(isReadable), candidate.createdAt, candidate.id)
    .limit(1);
  return row ?? null;
}

export interface PaletteCandidateRow {
  readonly id: string;
  readonly fullName: string;
  readonly currentTitle: string | null;
  readonly currentCompany: string | null;
}

export interface PaletteCandidateInput {
  readonly scope: SQL;
  readonly search: SQL;
  readonly nameText: string | null;
  readonly limit: number;
}

export function paletteCandidatesQuery(
  db: DbExecutor,
  input: PaletteCandidateInput,
  trigramSchemaName: string | null,
) {
  const similarity =
    trigramSchemaName === null || input.nameText === null
      ? []
      : [
          desc(
            sql`${sql.identifier(trigramSchemaName)}.similarity(${candidate.searchName}, ${input.nameText}::text)`,
          ),
        ];
  return db
    .select({
      id: candidate.id,
      fullName: sql<string>`${candidate.fullName}`,
      currentTitle: candidate.currentTitle,
      currentCompany: candidate.currentCompany,
    })
    .from(candidate)
    .where(and(input.scope, input.search, isNotNull(candidate.fullName)))
    .orderBy(...similarity, desc(candidate.lastActivityAt), desc(candidate.id))
    .limit(input.limit);
}

export async function listPaletteCandidates(
  db: DbExecutor,
  input: PaletteCandidateInput,
): Promise<PaletteCandidateRow[]> {
  const schemaName = input.nameText === null ? null : await trigramSchemaOf(db);
  return paletteCandidatesQuery(db, input, schemaName);
}
