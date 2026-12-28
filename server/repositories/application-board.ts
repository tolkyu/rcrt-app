import { and, eq, isNull, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { OFFER_STATUSES } from '../../lib/offer-options';
import { POLYGRAPH_STATUSES } from '../../lib/polygraph-options';
import { ACTIVE_APPLICATION_STAGES } from '../../lib/candidate-options';
import {
  INTERVIEW_STATUSES,
  PENDING_RESCHEDULE_STATUSES,
} from '../../lib/interview-options';
import {
  boardStageSchema,
  BOARD_COUNT_CAP,
  BOARD_PAGE_SIZE,
  type BoardQuery,
  type BoardStage,
} from '../../lib/schemas/application-board';
import type { ApplicationWritePermission } from '../authz/candidate-scope';
import type { DbExecutor } from '../db';
import {
  application,
  candidate,
  vacancy,
  appUser,
  interview,
  rescheduleRequest,
  polygraph,
  offer,
  probation,
} from '../db/schema';
import type { ApplicationCursorPosition } from '../security/candidate-cursor';
import { currentTlInterview, utc } from './candidate-card-interview';
import { probationPeriodJson, probationPeriodSchema } from './probation-period';

const teamLead = alias(appUser, 'board_team_lead');

export const BOARD_WRITE_PERMISSIONS = [
  'application.move.in_work',
  'application.move.submitted_to_tl',
  'application.tl_decision',
  'application.tl_decision.on_behalf',
  'application.move.tl_interview',
  'application.move.polygraph',
  'application.interview.reject',
  'application.interview.reschedule_request',
  'application.reject.recruiting',
  'application.reject.hr',
  'application.withdraw',
  'application.move_back.recruiting',
  'application.move_back.hr',
] as const satisfies readonly ApplicationWritePermission[];

const rowSchema = z.object({
  id: z.uuid(),
  version: z.number(),
  stage: boardStageSchema,
  candidate: z.object({ id: z.uuid(), fullName: z.string().nullable() }),
  vacancy: z.object({ id: z.uuid(), number: z.string(), title: z.string() }),
  owner: z.object({ id: z.uuid(), fullName: z.string() }),
  stageEnteredAt: z.string(),
  tlDecision: z.enum(['PENDING', 'ACCEPTED']).nullable(),
  teamLeadId: z.string().nullable(),
  vacancyTeamLeadId: z.string().nullable(),
  vacancyStatus: z.enum(['DRAFT', 'OPEN', 'ON_HOLD', 'FILLED', 'CANCELLED']),
  meetUrl: z.string().nullable(),
  screeningAt: z.string().nullable(),
  interview: z
    .object({
      status: z.enum(INTERVIEW_STATUSES).exclude(['CANCELLED']),
      scheduledAt: z.string(),
      reschedule: z.enum(PENDING_RESCHEDULE_STATUSES).nullable(),
    })
    .nullable(),
  polygraph: z
    .object({
      status: z.enum(POLYGRAPH_STATUSES),
      scheduledAt: z.iso.datetime().nullable(),
      canReadReturn: z.boolean(),
    })
    .nullable(),
  offer: z
    .object({
      status: z.enum(OFFER_STATUSES).nullable(),
      validUntil: z.iso.datetime().nullable(),
      readsDrafts: z.boolean(),
    })
    .nullable(),
  teamLeadName: z.string().nullable(),
  probation: probationPeriodSchema.nullable(),
  permissions: z.array(z.enum(BOARD_WRITE_PERMISSIONS)),
});
export const boardRowsSchema = z.array(
  z.object({
    stage: boardStageSchema,
    count: z.number(),
    items: z.array(rowSchema),
  }),
);
export type BoardRow = z.output<typeof rowSchema>;
export type BoardRows = z.output<typeof boardRowsSchema>;

export interface BoardRead {
  readonly filters: BoardQuery;
  readonly stages: readonly BoardStage[];
  readonly read: SQL;
  readonly polygraphFileRead: SQL;
  readonly offerFileRead: SQL;
  readonly writes: ReadonlyMap<ApplicationWritePermission, SQL>;
  readonly userId: string;
  readonly ownArms: boolean;
  readonly cursor: ApplicationCursorPosition | null;
}

export function boardStatement(args: BoardRead): SQL {
  const active = sql.raw(`'${ACTIVE_APPLICATION_STAGES.join("','")}'`);
  const valid = and(
    args.read,
    eq(application.verticalId, args.filters.verticalId),
    sql`${application.stage} in (${active})`,
    sql`${application.stage} = columns.stage`,
    args.filters.vacancyId
      ? eq(application.vacancyId, args.filters.vacancyId)
      : undefined,
    sql`exists (select 1 from ${candidate} where ${candidate.id} = ${application.candidateId} and ${isNull(candidate.deletedAt)} and ${isNull(candidate.mergedIntoId)} and ${candidate.verticalId} = ${application.verticalId})`,
    sql`exists (select 1 from ${vacancy} where ${vacancy.id} = ${application.vacancyId} and ${isNull(vacancy.deletedAt)} and ${vacancy.openedAt} is not null)`,
  );
  const arms =
    args.ownArms || args.filters.mine
      ? [
          sql`${application.ownerId} = ${args.userId}`,
          sql`${application.sourcerId} = ${args.userId} and ${application.ownerId} <> ${args.userId}`,
        ]
      : [sql`true`];
  const position = args.cursor
    ? sql`and (${application.stageEnteredAt}, ${application.id}) < (${args.cursor.lastActivityAt}::timestamptz, ${args.cursor.id}::uuid)`
    : sql``;
  const page = sql.join(
    arms.map(
      (arm) =>
        sql`(select ${application.id}, ${application.stageEnteredAt} as sort_at from ${application} where ${valid} and ${arm} ${position} order by ${application.stageEnteredAt} desc, ${application.id} desc limit ${BOARD_PAGE_SIZE + 1})`,
    ),
    sql` union all `,
  );
  const count = sql.join(
    arms.map(
      (arm) =>
        sql`(select ${application.id} from ${application} where ${valid} and ${arm} limit ${BOARD_COUNT_CAP + 1})`,
    ),
    sql` union all `,
  );
  const writes = BOARD_WRITE_PERMISSIONS.map(
    (permission) =>
      sql`case when ${args.writes.get(permission) ?? sql`false`} then ${permission} end`,
  );
  return sql`select columns.stage, totals.count, coalesce(cards.items, '[]'::jsonb) as items
    from unnest(array[${sql.join(
      args.stages.map((stage) => sql`${stage}`),
      sql`, `,
    )}]::text[]) with ordinality as columns(stage, ordinal)
    cross join lateral (select count(*)::int as count from (select 1 from (${count}) counted limit ${BOARD_COUNT_CAP + 1}) capped) totals
    cross join lateral (select jsonb_agg(data.row order by data.sort_at desc, data.id desc) as items from (
      select picked.sort_at, picked.id, jsonb_build_object(
        'id', ${application.id}, 'version', ${application.version}, 'stage', ${application.stage},
        'candidate', jsonb_build_object('id', ${candidate.id}, 'fullName', ${candidate.fullName}),
        'vacancy', jsonb_build_object('id', ${vacancy.id}, 'number', ${vacancy.publicNo}::text, 'title', ${vacancy.title}),
        'owner', jsonb_build_object('id', ${appUser.id}, 'fullName', ${appUser.fullName}),
        'stageEnteredAt', to_char(${application.stageEnteredAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        'tlDecision', ${application.tlDecision}, 'teamLeadId', ${application.teamLeadId},
        'vacancyTeamLeadId', ${vacancy.teamLeadId}, 'vacancyStatus', ${vacancy.status},
        'meetUrl', (select ${interview.meetUrl} from ${interview} where ${interview.applicationId} = ${application.id} and ${interview.kind} = 'SCREENING' order by (${interview.status} = 'SCHEDULED') desc, ${interview.scheduledAt} desc, ${interview.id} desc limit 1),
        'screeningAt', (select to_char(${interview.scheduledAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') from ${interview} where ${interview.applicationId} = ${application.id} and ${interview.kind} = 'SCREENING' and ${application.stage} = 'IN_WORK' order by (${interview.status} = 'SCHEDULED') desc, ${interview.scheduledAt} desc, ${interview.id} desc limit 1),
        'interview', case when ${application.stage} = 'TL_INTERVIEW' then (select jsonb_build_object('status', i.status, 'scheduledAt', ${utc(sql`i.scheduled_at`)}, 'reschedule', (select r.status from ${rescheduleRequest} r where r.interview_id = i.id and r.status in ('PENDING_RECRUITER', 'PENDING_TL') limit 1)) ${currentTlInterview}) end,
        'polygraph', case when latest_polygraph.status is not null then jsonb_build_object(
          'status', latest_polygraph.status, 'scheduledAt', ${utc(sql`latest_polygraph.scheduled_at`)},
          'canReadReturn', case when latest_polygraph.status = 'RESULT_RETURNED' then ${args.polygraphFileRead} else false end
        ) end,
        'offer', case when columns.stage = 'OFFER' then jsonb_build_object(
          'status', latest_offer.status, 'validUntil', ${utc(sql`latest_offer.valid_until`)},
          'readsDrafts', case when latest_offer.status is null or latest_offer.status = 'DRAFT' then coalesce(${args.offerFileRead}, false) else false end
        ) end,
        'teamLeadName', (select ${teamLead.fullName} from ${appUser} board_team_lead where ${teamLead.id} = case when ${application.stage} = 'IN_WORK' then ${vacancy.teamLeadId} when ${application.stage} = 'SUBMITTED_TO_TL' and ${application.tlDecision} = 'PENDING' then ${application.teamLeadId} end),
        'probation', ${probationPeriodJson},
        'permissions', to_jsonb(array_remove(array[${sql.join(writes, sql`, `)}]::text[], null))
      ) as row
      from (select * from (${page}) pages order by sort_at desc, id desc limit ${BOARD_PAGE_SIZE + 1}) picked
      join ${application} on ${application.id} = picked.id
      join ${candidate} on ${candidate.id} = ${application.candidateId}
      join ${vacancy} on ${vacancy.id} = ${application.vacancyId}
      join ${appUser} on ${appUser.id} = ${application.ownerId}
      left join ${probation} on columns.stage = 'PROBATION' and ${probation.applicationId} = ${application.id}
      left join lateral (
        select ${polygraph.status}, ${polygraph.scheduledAt}
        from ${polygraph}
        where columns.stage = 'POLYGRAPH' and ${polygraph.applicationId} = ${application.id}
        order by ${polygraph.attemptNo} desc limit 1
      ) latest_polygraph on true
      left join lateral (
        select ${offer.status}, ${offer.validUntil}
        from ${offer}
        where columns.stage = 'OFFER' and ${offer.applicationId} = ${application.id}
        order by ${offer.versionNo} desc limit 1
      ) latest_offer on true
    ) data) cards order by columns.ordinal`;
}

export async function readApplicationBoard(
  db: DbExecutor,
  args: BoardRead,
): Promise<BoardRows> {
  return boardRowsSchema.parse(await db.execute(boardStatement(args)));
}
