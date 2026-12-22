import { and, desc, eq, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { ACTIVE_APPLICATION_STAGES } from '../../lib/candidate-options';
import type { CardApplicationScopes } from '../authz/candidate-scope';
import type { DbExecutor } from '../db';
import {
  appUser,
  application,
  candidate,
  entityEvent,
  entityEventPii,
  interview,
  rejectionReason,
  vacancy,
} from '../db/schema';

export const CARD_APPLICATIONS_MAX = 100;

const SUBMITTED_RANK = 3;
const activeStages = sql.join(
  ACTIVE_APPLICATION_STAGES.map((stage) => sql`${stage}`),
  sql`, `,
);

function cardApplicationQuery(db: DbExecutor, scopes: CardApplicationScopes) {
  const owner = alias(appUser, 'application_owner');
  const { pipeline } = scopes;
  const can = (scope: SQL) => sql<boolean>`coalesce(${scope}, false)`;
  return db
    .select({
      id: application.id,
      candidateId: application.candidateId,
      version: application.version,
      canReject: can(scopes.reject),
      canWithdraw: can(scopes.withdraw),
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
      teamLeadId: application.teamLeadId,
      tlDecision: application.tlDecision,
      tlDecidedBy: application.tlDecidedBy,
      tlDecidedAt: application.tlDecidedAt,
      closedBy: application.closedBy,
      closedFromStage: application.closedFromStage,
      handoverDueAt: application.handoverDueAt,
      handoverAt: application.handoverAt,
      routed: application.routed,
      systemRejection: sql<boolean>`coalesce(not ${rejectionReason.offeredInForm}, false)`,
      vacancyStatus: vacancy.status,
      vacancyTeamLeadId: vacancy.teamLeadId,
      vacancyDeleted: sql<boolean>`${vacancy.deletedAt} is not null`,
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
        undoReject: can(pipeline.undoReject),
      },
      screening: scopes.screening
        ? sql<
            string | null
          >`case when ${application.maxStageReached} >= ${sql.raw(String(SUBMITTED_RANK))} then (select p.data::text from ${entityEvent} e join ${entityEventPii} p on p.event_id = e.id where e.application_id = ${application.id} and e.type = 'interview.completed' order by e.occurred_at desc, e.id desc limit 1) end`
        : sql<string | null>`null::text`,
    })
    .from(application)
    .innerJoin(vacancy, eq(vacancy.id, application.vacancyId))
    .innerJoin(owner, eq(owner.id, application.ownerId))
    .leftJoin(
      rejectionReason,
      eq(rejectionReason.code, application.closedReasonCode),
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
