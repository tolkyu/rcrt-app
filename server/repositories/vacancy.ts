import {
  and,
  desc,
  eq,
  getTableColumns,
  inArray,
  isNull,
  notInArray,
  sql,
  type SQL,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import {
  ACTIVE_APPLICATION_STAGES,
  TEAM_LEAD_MOVABLE_STAGES,
} from '../../lib/candidate-options';
import type { ResolvedVacancyListQuery } from '../../lib/schemas/vacancy';
import { vacancyContentSchema } from '../../lib/schemas/vacancy-content';
import { VACANCY_STATUSES } from '../../lib/vacancy-filters';
import type { UserId, VacancyStatus, VerticalId } from '../authz/types';
import type { DbExecutor } from '../db';
import {
  appUser,
  application,
  position,
  teamLeadPriority,
  vacancy,
  vacancyRecruiter,
  vertical,
} from '../db/schema';

type VacancyInsert = typeof vacancy.$inferInsert;

export async function findVacancyHead(db: DbExecutor, scope: SQL, id: string) {
  const [row] = await db
    .select({ id: vacancy.id, verticalId: vacancy.verticalId })
    .from(vacancy)
    .where(and(eq(vacancy.id, id), isNull(vacancy.deletedAt), scope));
  return row ?? null;
}

const lead = alias(appUser, 'vacancy_lead');
const participantSchema = z.object({
  id: z.uuid(),
  fullName: z.string(),
  isActive: z.boolean(),
});
const summaryRowSchema = z.object({
  id: z.uuid(),
  publicNo: z.string().regex(/^[1-9]\d{0,18}$/),
  title: z.string(),
  vertical: z.object({ id: z.uuid(), name: z.string() }),
  position: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  teamLead: participantSchema.nullable(),
  recruiters: z.array(participantSchema),
  status: z.enum(['DRAFT', 'OPEN', 'ON_HOLD', 'FILLED', 'CANCELLED']),
  priority: z.enum(['NORMAL', 'URGENT']),
  source: z.enum(['APP', 'TELEGRAM_BOT']),
  openedAt: z.coerce.date().nullable(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});
export type VacancySummaryRow = z.infer<typeof summaryRowSchema>;
const detailRowSchema = summaryRowSchema.extend({
  headcount: z.number().int(),
  seniority: z.string().nullable(),
  workFormat: z.enum(['REMOTE', 'OFFICE', 'HYBRID']).nullable(),
  employmentType: z.string().nullable(),
  location: z.string().nullable(),
  salaryMinMinor: z.string().nullable(),
  salaryMaxMinor: z.string().nullable(),
  salaryCurrency: z.string().nullable(),
  probationDays: z.number().int(),
  recruiterInitiated: z.boolean(),
  version: z.number().int(),
  tlPriorityOverride: z.number().int().nullable(),
  leadPriority: z.number().int().nullable(),
  clonedFromVacancyId: z.uuid().nullable(),
  teamLeadApplications: z.object({
    movable: z.number().int(),
    passed: z.number().int(),
    probation: z.number().int(),
  }),
});
export type VacancyDetailRow = z.infer<typeof detailRowSchema>;

const summaryColumns = sql`
  ${vacancy.id} as id, ${vacancy.publicNo} as "sortNo", ${vacancy.publicNo}::text as "publicNo", ${vacancy.title} as title,
  jsonb_build_object('id', ${vertical.id}, 'name', ${vertical.name}) as vertical,
  case when ${position.id} is null then null else jsonb_build_object('id', ${position.id}, 'name', ${position.name}) end as position,
  case when ${lead.id} is null then null else jsonb_build_object('id', ${lead.id}, 'fullName', ${lead.fullName}, 'isActive', ${lead.isActive}) end as "teamLead",
  ${vacancy.status} as status, ${vacancy.priorityFlag} as priority, ${vacancy.source} as source,
  ${vacancy.openedAt} as "openedAt", ${vacancy.createdAt} as "createdAt", ${vacancy.updatedAt} as "updatedAt"
`;
const teamLeadApplications = sql`(
  select jsonb_build_object(
    'movable', count(*) filter (where ${inArray(application.stage, ['NEW', 'IN_WORK'])}),
    'passed', count(*) filter (where ${notInArray(application.stage, [...TEAM_LEAD_MOVABLE_STAGES])}),
    'probation', count(*) filter (where ${eq(application.stage, 'PROBATION')}))
  from ${application}
  where ${application.vacancyId} = ${vacancy.id} and ${application.deletedAt} is null
    and ${inArray(application.stage, [...ACTIVE_APPLICATION_STAGES])}
)`;
const fromVacancies = sql`from ${vacancy}
  join ${vertical} on ${vertical.id} = ${vacancy.verticalId}
  left join ${position} on ${position.id} = ${vacancy.positionId} and ${position.verticalId} = ${vacancy.verticalId}
  left join ${appUser} as ${sql.identifier('vacancy_lead')} on ${lead.id} = ${vacancy.teamLeadId}`;

const recruitersFor = (vacancyId: SQL) => sql`coalesce((
  select jsonb_agg(jsonb_build_object('id', ${appUser.id}, 'fullName', ${appUser.fullName}, 'isActive', ${appUser.isActive}) order by ${appUser.fullName} collate "uk-UA-x-icu", ${appUser.id})
  from ${vacancyRecruiter} join ${appUser} on ${appUser.id} = ${vacancyRecruiter.userId}
  where ${vacancyRecruiter.vacancyId} = ${vacancyId}
), '[]'::jsonb)`;

function filtersWhere(filters: ResolvedVacancyListQuery): SQL[] {
  const clauses: SQL[] = [];
  if (filters.vertical) clauses.push(eq(vacancy.verticalId, filters.vertical));
  if (filters.status) clauses.push(eq(vacancy.status, filters.status));
  if (filters.priority)
    clauses.push(eq(vacancy.priorityFlag, filters.priority));
  if (filters.q) clauses.push(vacancyQueryClause(filters.q));
  return clauses;
}

function vacancyNumberOf(q: string): bigint | null {
  const match = /^v-(\d{1,19})$/i.exec(q);
  return match && BigInt(match[1]!) <= 9223372036854775807n
    ? BigInt(match[1]!)
    : null;
}

function vacancyQueryClause(q: string): SQL {
  const escaped = q.replace(/[\\%_]/g, '\\$&');
  const publicNo = vacancyNumberOf(q);
  return sql`(${vacancy.title} ilike ${`%${escaped}%`}
      ${publicNo !== null ? sql`or ${vacancy.publicNo} = ${publicNo}` : sql``})`;
}

export interface PaletteVacancyInput {
  readonly scope: SQL;
  readonly q: string;
  readonly limit: number;
}

export function paletteVacanciesQuery(
  db: DbExecutor,
  input: PaletteVacancyInput,
) {
  const publicNo = vacancyNumberOf(input.q);
  const exactFirst =
    publicNo === null ? [] : [desc(sql`${vacancy.publicNo} = ${publicNo}`)];
  return db
    .select({
      id: vacancy.id,
      publicNo: sql<string>`${vacancy.publicNo}::text`,
      title: vacancy.title,
      status: vacancy.status,
    })
    .from(vacancy)
    .where(
      and(isNull(vacancy.deletedAt), input.scope, vacancyQueryClause(input.q)),
    )
    .orderBy(...exactFirst, desc(vacancy.publicNo))
    .limit(input.limit);
}

export async function listVacancies(
  db: DbExecutor,
  scope: SQL,
  filters: ResolvedVacancyListQuery,
) {
  const newer = filters.direction === 'newer';
  const cursor = filters.cursor ? BigInt(filters.cursor) : null;
  const direction = newer ? sql`asc` : sql`desc`;
  const rows = await db.execute(sql`
    with visible as not materialized (
      select ${summaryColumns}
      ${fromVacancies}
      where ${and(isNull(vacancy.deletedAt), scope, ...filtersWhere(filters))}
    ), probe as (
      select * from visible
      where ${cursor === null ? sql`true` : sql`"sortNo" ${newer ? sql`>` : sql`<`} ${cursor}`}
      order by "sortNo" ${direction}
      limit ${filters.limit + 1}
    ), page as (
      select * from probe order by "sortNo" ${direction} limit ${filters.limit}
    )
    select coalesce((select jsonb_agg((to_jsonb(p) - 'sortNo') || jsonb_build_object('recruiters', ${recruitersFor(sql`p.id`)}) order by p."sortNo" desc) from page p), '[]'::jsonb) as items,
      (select count(*) from probe) > ${filters.limit} as more
  `);
  const result = z
    .object({ items: z.array(summaryRowSchema), more: z.boolean() })
    .parse(rows[0]);
  return {
    items: result.items,
    hasOlder: newer ? cursor !== null : result.more,
    hasNewer: newer ? result.more : cursor !== null,
  };
}

export async function findVacancy(db: DbExecutor, scope: SQL, id: string) {
  const rows = await db.execute(sql`
    select ${summaryColumns}, ${recruitersFor(sql`${vacancy.id}`)} as recruiters,
      ${vacancy.headcount} as headcount, ${vacancy.seniority} as seniority,
      ${vacancy.workFormat} as "workFormat", ${vacancy.employmentType} as "employmentType",
      ${vacancy.location} as location, ${vacancy.salaryMinMinor}::text as "salaryMinMinor",
      ${vacancy.salaryMaxMinor}::text as "salaryMaxMinor", ${vacancy.salaryCurrency} as "salaryCurrency",
      ${vacancy.probationDays} as "probationDays", ${vacancy.recruiterInitiated} as "recruiterInitiated", ${vacancy.version} as version,
      ${teamLeadApplications} as "teamLeadApplications",
      ${vacancy.tlPriorityOverride} as "tlPriorityOverride",
      ${vacancy.clonedFromVacancyId} as "clonedFromVacancyId",
      (select ${teamLeadPriority.priority} from ${teamLeadPriority}
        where ${teamLeadPriority.verticalId} = ${vacancy.verticalId} and ${teamLeadPriority.userId} = ${vacancy.teamLeadId}) as "leadPriority"
    ${fromVacancies}
    where ${and(eq(vacancy.id, id), isNull(vacancy.deletedAt), scope)}
    limit 1
  `);
  return rows[0] ? detailRowSchema.parse(rows[0]) : null;
}

const storedUserId = z.uuid().transform((id) => id as UserId);
const contentRowSchema = vacancyContentSchema.omit({ updatedAt: true }).extend({
  updatedAt: z.date(),
  status: z.enum(VACANCY_STATUSES),
  verticalId: z.uuid().transform((id) => id as VerticalId),
  createdBy: storedUserId,
  teamLeadId: storedUserId.nullable(),
  openedAt: z.date().nullable(),
  recruiterInitiated: z.boolean(),
  assignedRecruiterIds: z.array(storedUserId),
});

export async function findVacancyContent(
  db: DbExecutor,
  scope: SQL,
  id: string,
) {
  const [row] = await db
    .select({
      id: vacancy.id,
      version: vacancy.version,
      updatedAt: vacancy.updatedAt,
      descriptionDoc: vacancy.descriptionDoc,
      requirementsDoc: vacancy.requirementsDoc,
      status: vacancy.status,
      verticalId: vacancy.verticalId,
      createdBy: vacancy.createdBy,
      teamLeadId: vacancy.teamLeadId,
      openedAt: vacancy.openedAt,
      recruiterInitiated: vacancy.recruiterInitiated,
      assignedRecruiterIds: sql<unknown>`coalesce((select jsonb_agg(${vacancyRecruiter.userId} order by ${vacancyRecruiter.userId}) from ${vacancyRecruiter} where ${vacancyRecruiter}.${sql.identifier(vacancyRecruiter.vacancyId.name)} = ${vacancy}.${sql.identifier(vacancy.id.name)}), '[]'::jsonb)`,
    })
    .from(vacancy)
    .where(and(eq(vacancy.id, id), isNull(vacancy.deletedAt), scope))
    .limit(1);
  return row ? contentRowSchema.parse(row) : null;
}

export type NewVacancy = Omit<
  VacancyInsert,
  | 'publicNo'
  | 'version'
  | 'createdAt'
  | 'updatedAt'
  | 'deletedAt'
  | 'deletedBy'
  | 'deleteReason'
> & { readonly createdAt: Date };

export async function insertVacancy(db: DbExecutor, values: NewVacancy) {
  const [row] = await db
    .insert(vacancy)
    .values({ ...values, updatedAt: values.createdAt })
    .returning({ id: vacancy.id, publicNo: vacancy.publicNo });
  return row!;
}

export async function insertVacancyRecruiter(
  db: DbExecutor,
  row: {
    readonly vacancyId: string;
    readonly userId: string;
    readonly assignedBy: string;
    readonly assignedAt: Date;
  },
) {
  await db.insert(vacancyRecruiter).values(row);
}

export async function countLiveDrafts(
  db: DbExecutor,
  authorId: string,
): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(vacancy)
    .where(
      and(
        eq(vacancy.createdBy, authorId),
        eq(vacancy.status, 'DRAFT'),
        isNull(vacancy.deletedAt),
      ),
    );
  return row!.count;
}

export async function countVacancies(
  db: DbExecutor,
  scope: SQL,
): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(vacancy)
    .where(and(isNull(vacancy.deletedAt), scope));
  return row!.count;
}

export type VacancyRow = typeof vacancy.$inferSelect;
type DocColumn = 'descriptionDoc' | 'requirementsDoc';
type BonusColumn = 'bonusOverride' | 'bonusAmountMinor';
export type VacancyLock = Omit<VacancyRow, DocColumn | BonusColumn> &
  Partial<Pick<VacancyRow, DocColumn>>;
export type VacancyChanges = Partial<
  Omit<
    VacancyInsert,
    | 'id'
    | 'publicNo'
    | 'verticalId'
    | 'clonedFromVacancyId'
    | 'source'
    | 'createdBy'
    | 'createdAt'
    | 'updatedAt'
    | 'version'
    | BonusColumn
  >
>;

function omit<T extends object, K extends keyof T>(
  source: T,
  keys: readonly K[],
): Omit<T, K> {
  return Object.fromEntries(
    Object.entries(source).filter(([key]) =>
      keys.every((omitted) => omitted !== key),
    ),
  ) as Omit<T, K>;
}

const { descriptionDoc, requirementsDoc, ...tableColumns } =
  getTableColumns(vacancy);
const scalarColumns = omit(tableColumns, ['bonusOverride', 'bonusAmountMinor']);
const stateColumns = {
  status: vacancy.status,
  deletedAt: vacancy.deletedAt,
  createdBy: vacancy.createdBy,
  openedAt: vacancy.openedAt,
  version: vacancy.version,
};

export async function lockVacancy(
  db: DbExecutor,
  id: string,
  options: { readonly docs?: boolean } = {},
): Promise<VacancyLock | null> {
  const [row] = await db
    .select(
      options.docs
        ? { ...scalarColumns, descriptionDoc, requirementsDoc }
        : scalarColumns,
    )
    .from(vacancy)
    .where(eq(vacancy.id, id))
    .for('no key update')
    .limit(1);
  return row ?? null;
}

export async function findVacancyState(db: DbExecutor, id: string) {
  const [row] = await db
    .select(stateColumns)
    .from(vacancy)
    .where(eq(vacancy.id, id))
    .limit(1);
  return row ?? null;
}

export async function hasActiveVacancyApplications(
  db: DbExecutor,
  vacancyId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: application.id })
    .from(application)
    .where(
      and(
        eq(application.vacancyId, vacancyId),
        isNull(application.deletedAt),
        inArray(application.stage, [...ACTIVE_APPLICATION_STAGES]),
      ),
    )
    .limit(1);
  return row !== undefined;
}

export async function lockVacancyForTeamLead(db: DbExecutor, id: string) {
  const [row] = await db
    .select(scalarColumns)
    .from(vacancy)
    .where(eq(vacancy.id, id))
    .for('no key update');
  return row ?? null;
}

export async function lockVacancyTeamLeadApplications(
  db: DbExecutor,
  vacancyId: string,
) {
  return db
    .select({
      id: application.id,
      candidateId: application.candidateId,
      teamLeadId: application.teamLeadId,
      stage: application.stage,
      version: application.version,
    })
    .from(application)
    .where(
      and(eq(application.vacancyId, vacancyId), isNull(application.deletedAt)),
    )
    .orderBy(application.id)
    .for('update');
}

export async function updateVacancyApplicationTeamLead(
  db: DbExecutor,
  id: string,
  teamLeadId: string,
  now: Date,
) {
  await db
    .update(application)
    .set({
      teamLeadId,
      version: sql`${application.version} + 1`,
      updatedAt: now,
    })
    .where(eq(application.id, id));
}

export interface VacancyExpectation {
  readonly status: VacancyStatus;
  readonly version?: number;
  readonly authorId?: string;
}

export async function updateVacancy(
  db: DbExecutor,
  id: string,
  expected: VacancyExpectation,
  changes: VacancyChanges,
  now: Date,
): Promise<boolean> {
  const rows = await db
    .update(vacancy)
    .set({
      ...changes,
      ...(changes.teamLeadId !== undefined && {
        tlPriorityOverride: sql`case when ${vacancy.teamLeadId} is distinct from ${changes.teamLeadId}::uuid then null else ${vacancy.tlPriorityOverride} end`,
      }),
      updatedAt: now,
      version: sql`${vacancy.version} + 1`,
    })
    .where(
      and(
        eq(vacancy.id, id),
        eq(vacancy.status, expected.status),
        isNull(vacancy.deletedAt),
        expected.authorId === undefined
          ? undefined
          : eq(vacancy.createdBy, expected.authorId),
        expected.version === undefined
          ? undefined
          : eq(vacancy.version, expected.version),
      ),
    )
    .returning({ id: vacancy.id });
  return rows.length === 1;
}
