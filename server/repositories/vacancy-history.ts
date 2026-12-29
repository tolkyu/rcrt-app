import { and, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { PROBATION_COMPANION_VIA } from '../../lib/candidate-history';
import type { HistoryCursor } from '../security/candidate-cursor';
import type { DbExecutor } from '../db';
import {
  appUser,
  application,
  candidate,
  entityEvent,
  entityEventPii,
  position,
  vacancy,
} from '../db/schema';

export const notProbationCompanion = sql`not (${entityEvent.type} = 'application.stage_changed' and coalesce(${entityEvent.payload}->>'via', '') in (${sql.join(
  PROBATION_COMPANION_VIA.map((via) => sql`${via}`),
  sql`, `,
)}))`;

export const movedVacancyNumber = (
  scope: SQL,
  key: 'fromVacancyId' | 'toVacancyId',
) =>
  sql<
    string | null
  >`case when ${entityEvent.type} = 'application.vacancy_changed' then (select ${vacancy.publicNo} from ${vacancy} where ${vacancy.id} = (${entityEvent.payload}->>${sql.raw(`'${key}'`)})::uuid and ${scope}) end`;

export function vacancyHistoryQuery(
  db: DbExecutor,
  input: {
    readonly scope: SQL;
    readonly candidateReadable: SQL;
    readonly vacancyReadable: SQL;
    readonly cursor: HistoryCursor | null;
    readonly limit: number;
  },
) {
  const { scope, candidateReadable, vacancyReadable, cursor, limit } = input;
  const named = sql`${candidate.deletedAt} is null and ${candidate.purgedAt} is null and ${candidate.mergedIntoId} is null and ${candidateReadable}`;
  const page = db
    .select({ eventId: sql<bigint>`${entityEvent.id}`.as('event_id') })
    .from(entityEvent)
    .where(
      and(
        scope,
        notProbationCompanion,
        cursor
          ? sql`(${entityEvent.occurredAt}, ${entityEvent.id}) < (${cursor.occurredAt.toISOString()}::timestamptz, ${cursor.eventId.toString()}::bigint)`
          : undefined,
      ),
    )
    .orderBy(desc(entityEvent.occurredAt), desc(entityEvent.id))
    .limit(limit)
    .as('history_page');
  return db
    .select({
      id: entityEvent.id,
      type: entityEvent.type,
      occurredAt: entityEvent.occurredAt,
      applicationId: entityEvent.applicationId,
      payload: entityEvent.payload,
      side: sql<unknown>`case when ${entityEvent.applicationId} is null and ${entityEvent.type} in ('vacancy.updated', 'vacancy.status_changed', 'vacancy.bonus_changed', 'bonus.change_requested', 'bonus.change_declined') then ${entityEventPii.data} end`,
      actor: {
        id: appUser.id,
        fullName: appUser.fullName,
        isActive: appUser.isActive,
      },
      candidateId: sql<
        string | null
      >`case when ${named} then ${candidate.id} end`,
      candidateName: sql<
        string | null
      >`case when ${named} then ${candidate.fullName} end`,
      movedFrom: movedVacancyNumber(vacancyReadable, 'fromVacancyId'),
      movedTo: movedVacancyNumber(vacancyReadable, 'toVacancyId'),
    })
    .from(page)
    .innerJoin(entityEvent, eq(entityEvent.id, page.eventId))
    .leftJoin(appUser, eq(appUser.id, entityEvent.actorId))
    .leftJoin(entityEventPii, eq(entityEventPii.eventId, entityEvent.id))
    .leftJoin(application, eq(application.id, entityEvent.applicationId))
    .leftJoin(candidate, eq(candidate.id, application.candidateId))
    .orderBy(desc(entityEvent.occurredAt), desc(entityEvent.id));
}

export type VacancyHistoryRow = Awaited<
  ReturnType<typeof vacancyHistoryQuery>
>[number];

export async function findUserNames(
  db: DbExecutor,
  ids: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  if (!ids.length) return new Map();
  const rows = await db
    .select({ id: appUser.id, name: appUser.fullName })
    .from(appUser)
    .where(inArray(appUser.id, [...ids]));
  return new Map(rows.map(({ id, name }) => [id, name]));
}

export async function findPositionNames(
  db: DbExecutor,
  verticalId: string,
  ids: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  if (!ids.length) return new Map();
  const rows = await db
    .select({ id: position.id, name: position.name })
    .from(position)
    .where(
      and(eq(position.verticalId, verticalId), inArray(position.id, [...ids])),
    );
  return new Map(rows.map(({ id, name }) => [id, name]));
}
