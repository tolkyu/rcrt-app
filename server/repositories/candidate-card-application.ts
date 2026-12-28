import { and, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { ACTIVE_APPLICATION_STAGES } from '../../lib/candidate-options';
import type { CardApplicationScopes } from '../authz/candidate-scope';
import { provenPolygraphSql } from './polygraph';
import type { DbExecutor } from '../db';
import { REACTIVATION_SOURCE_STAGES } from '../domain/pipeline/reactivate';
import {
  appUser,
  application,
  candidate,
  entityEvent,
  entityEventPii,
  interview,
  probation,
  vacancy,
} from '../db/schema';
import { SCREENING_DATA_EVENT_TYPES } from '../events';
import { groupTakenSql } from './application-routing';
import { SYSTEM_CLOSE_REASONS } from './application-undo';
import { cardInterviewColumn } from './candidate-card-interview';
import { cardOfferColumn } from './offer-read';
import { cardPolygraphColumn } from './polygraph-read';
import { probationPeriodColumns } from './probation-period';

export const CARD_APPLICATIONS_MAX = 100;

const SUBMITTED_RANK = 3;
const activeStages = sql.join(
  ACTIVE_APPLICATION_STAGES.map((stage) => sql`${stage}`),
  sql`, `,
);

function cardApplicationQuery(db: DbExecutor, scopes: CardApplicationScopes) {
  const owner = alias(appUser, 'application_owner');
  const teamLead = alias(appUser, 'application_team_lead');
  const { pipeline } = scopes;
  const can = (scope: SQL) => sql<boolean>`coalesce(${scope}, false)`;
  return db
    .select({
      id: application.id,
      polygraph: cardPolygraphColumn(scopes.polygraph),
      offerState: cardOfferColumn(scopes.offerFile),
      polygraphProven: scopes.forceMove
        ? provenPolygraphSql(sql`${application.id}`)
        : sql<boolean | null>`null::boolean`,
      candidateId: application.candidateId,
      version: application.version,
      verticalId: application.verticalId,
      sourcerId: application.sourcerId,
      canReject: can(scopes.reject),
      canWithdraw: can(scopes.withdraw),
      canReactivate: sql<boolean>`coalesce(${scopes.reactivate}, false) and ${inArray(application.stage, [...REACTIVATION_SOURCE_STAGES])} and not exists (select 1 from ${application} rg where rg.candidate_id = ${application.candidateId} and rg.position_id = ${application.positionId} and rg.deleted_at is null and rg.stage in (${activeStages}))`,
      chain: sql<
        string | null
      >`case when ${application.routedFromApplicationId} is not null then (select json_build_object('fromName', pf.full_name, 'toName', pt.full_name)::text from ${application} pa join ${appUser} pf on pf.id = pa.team_lead_id join ${appUser} pt on pt.id = coalesce((select (e.payload->>'toTeamLeadId')::uuid from ${entityEvent} e where e.application_id = ${application.id} and e.type = 'application.routed' order by e.occurred_at desc, e.id desc limit 1), ${application.teamLeadId}, ${vacancy.teamLeadId}) where pa.id = ${application.routedFromApplicationId}) end`,
      stage: application.stage,
      maxStageReached: application.maxStageReached,
      stageEnteredAt: application.stageEnteredAt,
      closedAt: application.closedAt,
      lastActivityAt: application.lastActivityAt,
      routedFromApplicationId: application.routedFromApplicationId,
      reactivatedFromApplicationId: application.reactivatedFromApplicationId,
      probation: probationPeriodColumns,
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
      teamLeadId: application.teamLeadId,
      tlDecision: application.tlDecision,
      tlRemindOn: application.tlRemindOn,
      tlDecidedBy: application.tlDecidedBy,
      tlDecidedFor: application.tlDecidedFor,
      tlDecidedAt: application.tlDecidedAt,
      closedBy: application.closedBy,
      closedFromStage: application.closedFromStage,
      handoverDueAt: application.handoverDueAt,
      handoverAt: application.handoverAt,
      routed: application.routed,
      handoverOffer: sql<
        (typeof application.$inferSelect)['handoverOffer']
      >`case when ${application.handoverOffer} is not null and ${application.verticalId} = (select c.vertical_id from ${candidate} c where c.id = ${application.candidateId}) and not ${groupTakenSql} then ${application.handoverOffer} end`,
      systemRejection: sql<boolean>`coalesce(${inArray(application.closedReasonCode, [...SYSTEM_CLOSE_REASONS])}, false)`,
      vacancyStatus: vacancy.status,
      vacancyTeamLeadId: vacancy.teamLeadId,
      vacancyDeleted: sql<boolean>`${vacancy.deletedAt} is not null`,
      teamLeadName: sql<
        string | null
      >`case when ${inArray(application.stage, scopes.forceMove ? ['NEW', 'IN_WORK', 'SUBMITTED_TO_TL', 'TL_INTERVIEW'] : ['IN_WORK', 'SUBMITTED_TO_TL', 'TL_INTERVIEW'])} then ${teamLead.fullName} end`,
      screeningAt: scopes.screening
        ? sql<
            string | null
          >`(select to_char(i.scheduled_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') from ${interview} i where i.application_id = ${application.id} and i.kind = 'SCREENING' and ${application.stage} = 'IN_WORK' order by (i.status = 'SCHEDULED') desc, i.scheduled_at desc, i.id desc limit 1)`
        : sql<string | null>`null::text`,
      screeningMeetUrl: scopes.screening
        ? sql<
            string | null
          >`case when ${application.stage} = 'IN_WORK' and coalesce(${pipeline.interviewManage}, false) then (select i.meet_url from ${interview} i where i.application_id = ${application.id} and i.kind = 'SCREENING' and i.status = 'SCHEDULED' order by i.scheduled_at desc, i.id desc limit 1) end`
        : sql<string | null>`null::text`,
      interview: cardInterviewColumn(scopes),
      meetLinkStored: scopes.screening
        ? sql<boolean>`coalesce((select i.meet_url is not null from ${interview} i where i.application_id = ${application.id} and i.kind = 'SCREENING' order by (i.status = 'SCHEDULED') desc, i.scheduled_at desc, i.id desc limit 1), false)`
        : sql<boolean>`false`,
      activeInGroup: sql<boolean>`case when ${application.stage} = 'REJECTED' and ${application.positionId} is not null then exists (select 1 from ${application} ag where ag.candidate_id = ${application.candidateId} and ag.position_id = ${application.positionId} and ag.id <> ${application.id} and ag.deleted_at is null and ag.stage in (${activeStages})) else false end`,
      can: {
        moveInWork: can(pipeline.moveInWork),
        moveSubmitted: can(pipeline.moveSubmitted),
        tlDecision: can(pipeline.tlDecision),
        tlOnBehalf: can(pipeline.tlOnBehalf),
        moveBack: can(pipeline.moveBack),
        interviewReject: can(pipeline.interviewReject),
        moveTlInterview: can(pipeline.moveTlInterview),
        movePolygraph: can(pipeline.movePolygraph),
        rescheduleRequest: can(pipeline.rescheduleRequest),
        interviewManage: can(pipeline.interviewManage),
        undoReject: can(pipeline.undoReject),
        route: can(pipeline.route),
      },
      candidateNoShows: sql<
        number | null
      >`case when ${application.stage} = 'TL_INTERVIEW' and coalesce(${pipeline.interviewManage}, false) then (select count(*)::int from ${application} na join ${interview} i on i.application_id = na.id where na.candidate_id = ${application.candidateId} and na.vertical_id = ${application.verticalId} and na.deleted_at is null and i.status = 'NO_SHOW_CANDIDATE') end`,
      screening: scopes.screening
        ? sql<
            string | null
          >`case when ${application.maxStageReached} >= ${sql.raw(String(SUBMITTED_RANK))} then (select p.data::text from ${entityEvent} e join ${entityEventPii} p on p.event_id = e.id where e.application_id = ${application.id} and ${inArray(sql`e.type`, [...SCREENING_DATA_EVENT_TYPES])} order by e.occurred_at desc, e.id desc limit 1) end`
        : sql<string | null>`null::text`,
    })
    .from(application)
    .innerJoin(vacancy, eq(vacancy.id, application.vacancyId))
    .innerJoin(owner, eq(owner.id, application.ownerId))
    .leftJoin(probation, eq(probation.applicationId, application.id))
    .leftJoin(
      teamLead,
      eq(
        teamLead.id,
        sql`case when ${application.stage} in ('NEW', 'IN_WORK') then ${vacancy.teamLeadId} else ${application.teamLeadId} end`,
      ),
    );
}

export function candidateCardApplicationsQuery(
  db: DbExecutor,
  candidateId: string,
  scopes: CardApplicationScopes,
) {
  return cardApplicationQuery(db, scopes)
    .where(and(eq(application.candidateId, candidateId), scopes.application))
    .orderBy(
      sql`${application.closedAt} is null desc`,
      desc(application.stageEnteredAt),
      desc(application.id),
    )
    .limit(CARD_APPLICATIONS_MAX);
}

export async function findCardApplication(
  db: DbExecutor,
  applicationId: string,
  scopes: CardApplicationScopes,
  candidateReadable: SQL,
) {
  const [row] = await cardApplicationQuery(db, scopes)
    .where(
      and(
        eq(application.id, applicationId),
        scopes.application,
        sql`exists (select 1 from ${candidate} where ${candidate.id} = ${application.candidateId} and ${candidateReadable})`,
      ),
    )
    .limit(1);
  return row ?? null;
}

export type CardApplicationRow = NonNullable<
  Awaited<ReturnType<typeof findCardApplication>>
>;
