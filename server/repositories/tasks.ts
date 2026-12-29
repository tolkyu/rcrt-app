import { inArray, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import {
  FIRST_DAY_OVERDUE_AFTER_DAYS,
  PROBATION_ENDING_DAYS,
  TASK_ARM_LIMIT,
  TASK_LIST_CAP,
  VACANCY_REOPEN_DAYS,
} from '../../lib/task-options';
import { ACTIVE_APPLICATION_STAGES } from '../../lib/candidate-options';
import { VACANCY_STATUSES } from '../../lib/vacancy-filters';
import type { ApplicationTaskScopes } from '../authz/task-scope';
import type { DbExecutor } from '../db';
import { SCREENING_DATA_EVENT_TYPES } from '../events';
import { groupTakenSql } from './application-routing';
import { staleBonusRequest } from './bonus';
import { openPolygraphStatusList } from './polygraph';
import { hasEligibleSourcerSql } from './sourcer-eligibility';
import {
  appUser,
  application,
  bonusChange,
  candidate,
  comment,
  commentMention,
  entityEvent,
  entityEventPii,
  interview,
  offer,
  polygraph,
  position,
  probation,
  rescheduleRequest,
  vacancy,
} from '../db/schema';
import { vacancyPolicy } from '../domain/pipeline/vacancy-policy';
import {
  ATTENDANCE_DUE_HOURS,
  type TaskDates,
} from '../domain/tasks/task-dates';

const KYIV = sql`'Europe/Kyiv'`;
const instantText = (column: SQL) =>
  sql`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
const nameOf = (userId: SQL) =>
  sql`(select ${appUser.fullName} from ${appUser} where ${appUser.id} = ${userId})`;

const taskRowSchema = z.object({
  kind: z.enum([
    'TL_DECISION',
    'TL_RECORDED',
    'START_SCREENING',
    'HAND_OVER',
    'TL_SILENT',
    'SCHEDULE_INTERVIEW',
    'ANSWER_RESCHEDULE',
    'MARK_ATTENDANCE',
    'REAPPOINT',
    'ENTER_RESULT',
    'CONFIRM_TIME',
    'REVIEW_TIME',
    'REPEAT_RESCHEDULE',
    'RESULT_RECORDED',
    'CHOOSE_NEXT_TL',
    'MENTION',
    'POLYGRAPH_ASSIGN',
    'POLYGRAPH_SCHEDULE',
    'POLYGRAPH_UPLOAD',
    'POLYGRAPH_RESCHEDULE',
    'POLYGRAPH_REVIEW',
    'POLYGRAPH_AFTER_FAIL',
    'OFFER_ACCEPTED_ELSEWHERE',
    'OFFER_CREATE',
    'OFFER_SEND',
    'OFFER_ANSWER',
    'OFFER_RENEW',
    'PROBATION_FIRST_DAY',
    'PROBATION_ENDING',
    'PROBATION_OVERDUE',
    'VACANCY_REOPEN',
    'VACANCY_FILLED_CHECK',
    'BONUS_REQUEST',
  ]),
  application_id: z.uuid(),
  candidate_id: z.uuid(),
  candidate_name: z.string().nullable(),
  vacancy_id: z.uuid(),
  vacancy_title: z.string(),
  at: z.iso.datetime().nullable(),
  overdue: z.boolean(),
  outcome: z
    .enum(['ACCEPTED', 'DECLINED', 'CANDIDATE', 'TL', 'PASS', 'REJECT'])
    .nullable(),
  person_name: z.string().nullable(),
  meet_missing: z.boolean().nullable(),
  summary: z.string().nullable(),
  days_left: z.number().int().nullable(),
  total: z.number().int(),
});
export type TaskRow = z.output<typeof taskRowSchema>;

interface Arm {
  readonly kind: TaskRow['kind'] | SQL;
  readonly at: SQL;
  readonly where: SQL;
  readonly sortAt?: SQL;
  readonly overdue?: SQL;
  readonly outcome?: SQL;
  readonly person?: SQL;
  readonly meetMissing?: SQL;
  readonly summary?: SQL;
  readonly daysLeft?: SQL;
  readonly joins?: SQL;
  readonly order?: SQL;
  readonly limit?: number;
}

const nullText = sql`null::text`;
const SUMMARY_LIMIT = 500;
export const latestSummary = sql`(select left(${entityEventPii.data}->>'tlSummary', ${SUMMARY_LIMIT}) from ${entityEvent} join ${entityEventPii} on ${entityEventPii.eventId} = ${entityEvent.id} where ${entityEvent.applicationId} = ${application.id} and ${inArray(entityEvent.type, [...SCREENING_DATA_EVENT_TYPES])} order by ${entityEvent.occurredAt} desc, ${entityEvent.id} desc limit 1)`;

function armSql(scopes: ApplicationTaskScopes, scope: SQL, arm: Arm): SQL {
  const sortAt = arm.sortAt ?? arm.at;
  const overdue = arm.overdue ?? sql`false`;
  const oldest = sql`${sortAt}, ${application.id}`;
  return sql`(select ${arm.kind}::text as kind, ${application.id} as application_id,
      ${application.candidateId} as candidate_id, ${candidate.fullName} as candidate_name,
      ${application.vacancyId} as vacancy_id,
      (select ${vacancy.title} from ${vacancy} where ${vacancy.id} = ${application.vacancyId}) as vacancy_title,
      ${instantText(arm.at)} as at, ${sortAt} as sort_at, ${overdue} as overdue,
      ${arm.outcome ?? nullText} as outcome, ${arm.person ?? nullText} as person_name,
      ${arm.meetMissing ?? sql`null::boolean`} as meet_missing, ${arm.summary ?? nullText} as summary,
      ${arm.daysLeft ?? sql`null::integer`} as days_left
    from ${application}
    join ${candidate} on ${candidate.id} = ${application.candidateId}
    ${arm.joins ?? sql``}
    where ${scopes.read} and ${scopes.candidate} and ${scope} and ${arm.where}
    order by ${arm.order ?? (arm.overdue ? sql`${overdue} desc, ${oldest}` : oldest)}
    limit ${arm.limit ?? TASK_ARM_LIMIT})`;
}

const stageIs = (stage: string) => sql`${application.stage} = ${stage}`;
const instant = (value: Date) => sql`${value.toISOString()}::timestamptz`;
const kyivStart = (day: string | SQL) =>
  sql`(${day}::date::timestamp at time zone ${KYIV})`;

const ADVANCEABLE_VACANCY = VACANCY_STATUSES.filter(
  (status) => vacancyPolicy(status).advance,
);
const vacancyAdvances = sql`exists (select 1 from ${vacancy}
  where ${vacancy.id} = ${application.vacancyId}
  and ${inArray(vacancy.status, ADVANCEABLE_VACANCY)})`;

const openInterview = sql`${interview.status} in ('SCHEDULED', 'RESCHEDULE_PENDING')`;
const tlInterviewJoin = (condition: SQL) =>
  sql`join ${interview} on ${interview.applicationId} = ${application.id}
    and ${interview.kind} = 'TL_INTERVIEW' and ${condition}`;
const requestJoin = (status: 'PENDING_RECRUITER' | 'PENDING_TL') =>
  sql`${tlInterviewJoin(sql`${interview.status} = 'RESCHEDULE_PENDING'`)}
    join lateral (select 1 from ${rescheduleRequest}
      where ${rescheduleRequest.interviewId} = ${interview.id}
      and ${rescheduleRequest.status} = ${sql.raw(`'${status}'`)} limit 1) pending_request on true`;

const isLatestTlInterview = sql`not exists (select 1 from ${interview} later
  where later.application_id = ${application.id} and later.kind = 'TL_INTERVIEW' and later.status <> 'CANCELLED'
  and (later.created_at, later.id) > (${interview.createdAt}, ${interview.id}))`;

const latestTimingJoin = sql`join lateral (select ${entityEvent.actorId} as actor_id,
    ${entityEvent.occurredAt} as occurred_at from ${entityEvent}
  where ${entityEvent.applicationId} = ${application.id}
    and ${entityEvent.payload}->>'interviewId' = ${interview.id}::text
    and (${entityEvent.type} = 'interview.scheduled'
      or (${entityEvent.type} = 'interview.updated'
        and ${entityEvent.payload}->>'previousAt' is distinct from ${entityEvent.payload}->>'scheduledAt')
      or (${entityEvent.type} = 'interview.reschedule_answered'
        and ${entityEvent.payload}->>'outcome' = 'CONFIRMED'
        and ${entityEvent.actorId} = ${application.teamLeadId}))
  order by ${entityEvent.occurredAt} desc, ${entityEvent.id} desc limit 1) timing on true`;

const hasAcceptedSibling = sql`exists (select 1 from ${application} sibling
  join ${offer} on ${offer.applicationId} = sibling.id and ${offer.status} = 'ACCEPTED'
  join ${vacancy} on ${vacancy.id} = sibling.vacancy_id and ${vacancy.deletedAt} is null
  where sibling.candidate_id = ${application.candidateId} and sibling.id <> ${application.id}
    and sibling.stage in ('OFFER', 'PROBATION') and sibling.deleted_at is null)`;

function ownerArms(
  scopes: ApplicationTaskScopes,
  manage: SQL,
  me: string,
  dates: TaskDates,
): SQL[] {
  const own = sql`${manage} and ${application.ownerId} = ${me}`;
  const now = instant(dates.now);
  const time = sql`${interview.scheduledAt}`;
  const passed = sql`${interview.scheduledAt} <= ${now}`;
  const decidedAt = sql`coalesce(${application.tlDecidedAt}, ${application.stageEnteredAt})`;
  return [
    armSql(scopes, own, {
      kind: 'SCHEDULE_INTERVIEW',
      at: decidedAt,
      where: sql`${stageIs('SUBMITTED_TO_TL')} and ${application.tlDecision} = 'ACCEPTED'
        and ${vacancyAdvances}`,
    }),
    armSql(scopes, own, {
      kind: 'ANSWER_RESCHEDULE',
      at: time,
      overdue: passed,
      joins: requestJoin('PENDING_RECRUITER'),
      where: stageIs('TL_INTERVIEW'),
    }),
    armSql(scopes, own, {
      kind: 'MARK_ATTENDANCE',
      at: time,
      overdue: sql`true`,
      order: sql`${time}, ${application.id}`,
      joins: tlInterviewJoin(openInterview),
      where: sql`${stageIs('TL_INTERVIEW')}
        and ${interview.scheduledAt} <= ${now} - make_interval(hours => ${ATTENDANCE_DUE_HOURS})
        and not exists (select 1 from ${rescheduleRequest}
          where ${rescheduleRequest.interviewId} = ${interview.id}
          and ${rescheduleRequest.status} = 'PENDING_RECRUITER')`,
    }),
    armSql(scopes, own, {
      kind: 'REAPPOINT',
      at: time,
      outcome: sql`case when ${interview.status} = 'NO_SHOW_TL' then 'TL' else 'CANDIDATE' end`,
      joins: tlInterviewJoin(
        sql`${interview.status} in ('NO_SHOW_CANDIDATE', 'NO_SHOW_TL')`,
      ),
      where: sql`${stageIs('TL_INTERVIEW')} and ${isLatestTlInterview}`,
    }),
    armSql(scopes, own, {
      kind: 'OFFER_ACCEPTED_ELSEWHERE',
      at: sql`${application.stageEnteredAt}`,
      where: sql`${application.closedAt} is null and ${vacancyIs(sql`true`)}
        and ${hasAcceptedSibling}`,
    }),
  ];
}

function resultArms(
  scopes: ApplicationTaskScopes,
  result: SQL,
  me: string,
  dates: TaskDates,
): SQL[] {
  const endsAt = sql`${interview.scheduledAt} + make_interval(mins => ${interview.durationMinutes}::int)`;
  return [
    armSql(scopes, result, {
      kind: 'ENTER_RESULT',
      at: sql`${interview.scheduledAt}`,
      overdue: sql`${endsAt} < ${kyivStart(dates.today)}`,
      joins: tlInterviewJoin(openInterview),
      where: sql`${stageIs('TL_INTERVIEW')} and ${endsAt} <= ${instant(dates.now)}`,
    }),
    armSql(scopes, result, {
      kind: 'RESULT_RECORDED',
      at: sql`${interview.completedAt}`,
      outcome: sql`${interview.result}`,
      person: nameOf(sql`${interview.resultRecordedBy}`),
      joins: tlInterviewJoin(sql`${interview.resultRecordedFor} = ${me}
        and ${interview.resultRecordedBy} <> ${interview.resultRecordedFor}
        and ${interview.completedAt} >= ${kyivStart(dates.recordedFrom)}`),
      where: sql`${application.teamLeadId} = ${me}`,
    }),
  ];
}

function requestArms(
  scopes: ApplicationTaskScopes,
  request: SQL,
  dates: TaskDates,
): SQL[] {
  const time = sql`${interview.scheduledAt}`;
  return [
    armSql(scopes, request, {
      kind: 'CONFIRM_TIME',
      at: time,
      joins: requestJoin('PENDING_TL'),
      where: stageIs('TL_INTERVIEW'),
    }),
    armSql(scopes, request, {
      kind: 'REVIEW_TIME',
      at: time,
      joins: sql`${tlInterviewJoin(sql`${interview.status} = 'SCHEDULED'`)} ${latestTimingJoin}`,
      where: sql`${stageIs('TL_INTERVIEW')}
        and ${interview.scheduledAt} > ${instant(dates.now)}
        and timing.actor_id <> ${application.teamLeadId}
        and timing.occurred_at >= ${kyivStart(dates.recordedFrom)}`,
    }),
  ];
}

function offerArm(scopes: ApplicationTaskScopes, me: string): SQL | null {
  const offeredToOwner = sql`${application.handoverOffer} in ('SUGGEST', 'PICK')`;
  const ownerEligible = hasEligibleSourcerSql(
    application.ownerId,
    application.verticalId,
  );
  const own = scopes.route
    ? sql`${offeredToOwner} and ${application.ownerId} = ${me} and ${ownerEligible} and ${scopes.route}`
    : null;
  const head = scopes.routeForAny
    ? sql`(${application.handoverOffer} = 'PICK_HEAD' or (${offeredToOwner} and not ${ownerEligible})) and ${scopes.routeForAny}`
    : null;
  const addressed = [own, head].filter((part) => part !== null);
  if (addressed.length === 0) return null;
  return armSql(scopes, sql`(${sql.join(addressed, sql` or `)})`, {
    kind: 'CHOOSE_NEXT_TL',
    at: sql`${application.closedAt}`,
    where: sql`${application.handoverOffer} is not null
      and ${application.verticalId} = ${candidate.verticalId}
      and not ${groupTakenSql}`,
  });
}

function mentionArm(
  scopes: ApplicationTaskScopes,
  me: string,
  dates: TaskDates,
): SQL {
  return armSql(scopes, sql`true`, {
    kind: 'MENTION',
    at: sql`mentioned.added_at`,
    joins: sql`join (select ${comment.applicationId} as application_id,
          max(${commentMention.addedAt}) as added_at
        from ${commentMention}
        join ${comment} on ${comment.id} = ${commentMention.commentId}
        join ${application} on ${application.id} = ${comment.applicationId}
        where ${commentMention.userId} = ${me}
          and ${commentMention.addedAt} >= ${kyivStart(dates.recordedFrom)}
          and ${scopes.mention}
        group by ${comment.applicationId}) mentioned
      on mentioned.application_id = ${application.id}`,
    where: sql`true`,
  });
}

const vacancyIs = (condition: SQL) =>
  sql`exists (select 1 from ${vacancy} where ${vacancy.id} = ${application.vacancyId}
    and ${vacancy.deletedAt} is null and ${condition})`;

const openAttemptJoin = sql`join lateral (select ${polygraph.hrUserId},
    ${polygraph.status}, ${polygraph.scheduledAt} from ${polygraph}
  where ${polygraph.applicationId} = ${application.id}
    and ${polygraph.status} in ${openPolygraphStatusList}
  limit 1) open_attempt on true`;

const openAttemptRowJoin = sql`join ${polygraph} open_attempt
  on open_attempt.application_id = ${application.id}
  and open_attempt.status in ${openPolygraphStatusList}`;

const latestAttemptJoin = sql`join lateral (select p.status, p.scheduled_at from ${polygraph} p
    where p.application_id = ${application.id} order by p.attempt_no desc limit 1) latest on true`;

function polygraphArm(
  scopes: ApplicationTaskScopes,
  scope: SQL,
  arm: Pick<Arm, 'kind' | 'joins' | 'where'>,
  scheduledAt: SQL = sql`open_attempt.scheduled_at`,
): SQL {
  return armSql(scopes, scope, {
    ...arm,
    at: sql`coalesce(${scheduledAt}, ${application.stageEnteredAt})`,
    where: sql`${stageIs('POLYGRAPH')} and ${arm.where}`,
  });
}

function polygraphArms(
  scopes: ApplicationTaskScopes,
  me: string,
  dates: TaskDates,
): SQL[] {
  const arms: SQL[] = [];
  const open = vacancyIs(sql`${vacancy.status} = 'OPEN'`);
  const live = vacancyIs(sql`true`);
  const mine = (status: string) =>
    sql`open_attempt.hr_user_id = ${me} and open_attempt.status = ${sql.raw(`'${status}'`)}`;
  if (scopes.polygraphAssign)
    arms.push(
      polygraphArm(scopes, scopes.polygraphAssign, {
        kind: 'POLYGRAPH_ASSIGN',
        joins: openAttemptJoin,
        where: sql`open_attempt.status = 'UNASSIGNED' and ${open}`,
      }),
    );
  if (scopes.polygraphSchedule)
    arms.push(
      polygraphArm(scopes, scopes.polygraphSchedule, {
        kind: 'POLYGRAPH_SCHEDULE',
        joins: openAttemptRowJoin,
        where: sql`${mine('ASSIGNED')} and ${open}`,
      }),
      polygraphArm(scopes, scopes.polygraphSchedule, {
        kind: 'POLYGRAPH_RESCHEDULE',
        joins: openAttemptRowJoin,
        where: sql`${mine('NO_SHOW')} and ${vacancyIs(sql`${vacancy.status} <> 'CANCELLED'`)}`,
      }),
    );
  if (scopes.polygraphResult)
    arms.push(
      polygraphArm(scopes, scopes.polygraphResult, {
        kind: 'POLYGRAPH_UPLOAD',
        joins: openAttemptRowJoin,
        where: sql`open_attempt.hr_user_id = ${me} and (open_attempt.status = 'RESULT_RETURNED'
          or (open_attempt.status = 'SCHEDULED' and open_attempt.scheduled_at <= ${instant(dates.now)}))
          and ${live}`,
      }),
    );
  if (scopes.polygraphReview)
    arms.push(
      polygraphArm(scopes, scopes.polygraphReview, {
        kind: 'POLYGRAPH_REVIEW',
        joins: openAttemptRowJoin,
        where: sql`open_attempt.status = 'PENDING_REVIEW' and ${live}`,
      }),
      polygraphArm(
        scopes,
        scopes.polygraphReview,
        {
          kind: 'POLYGRAPH_AFTER_FAIL',
          joins: latestAttemptJoin,
          where: sql`latest.status in ('FAILED', 'NOT_CONFIRMED') and ${live}`,
        },
        sql`latest.scheduled_at`,
      ),
    );
  return arms;
}

const offerStepJoin = sql`join ${vacancy} on ${vacancy.id} = ${application.vacancyId}
    and ${vacancy.deletedAt} is null
  left join lateral (select o.status, o.valid_until from ${offer} o
    where o.application_id = ${application.id}
    order by o.version_no desc limit 1) latest_offer on true`;

function offerStepArm(
  scopes: ApplicationTaskScopes,
  dates: TaskDates,
): SQL | null {
  const { offerManage: manage, offerAnswer: answer } = scopes;
  const granted = [manage, answer].filter((scope) => scope !== null);
  if (granted.length === 0) return null;
  const now = instant(dates.now);
  const steps: SQL[] = [];
  if (manage)
    steps.push(
      sql`when ${manage} and ${vacancy.status} <> 'CANCELLED'
        and (latest_offer.status is null or latest_offer.status = 'SUPERSEDED')
        then 'OFFER_CREATE'`,
      sql`when ${manage} and ${vacancy.status} = 'OPEN'
        and latest_offer.status = 'DRAFT' then 'OFFER_SEND'`,
      sql`when ${manage} and (latest_offer.status in ('DECLINED', 'EXPIRED')
        or (latest_offer.status = 'SENT' and latest_offer.valid_until <= ${now}))
        then 'OFFER_RENEW'`,
    );
  if (answer)
    steps.push(
      sql`when ${answer} and latest_offer.status = 'SENT'
        and latest_offer.valid_until > ${now} then 'OFFER_ANSWER'`,
    );
  return armSql(scopes, sql`(${sql.join(granted, sql` or `)})`, {
    kind: sql`step.kind`,
    at: sql`${application.stageEnteredAt}`,
    joins: sql`${offerStepJoin}
      join lateral (select case ${sql.join(steps, sql` `)} end as kind) step
        on step.kind is not null`,
    where: stageIs('OFFER'),
    limit: TASK_LIST_CAP,
  });
}

function firstDayArm(
  scopes: ApplicationTaskScopes,
  scope: SQL,
  dates: TaskDates,
): SQL {
  const today = sql`${dates.today}::date`;
  const planned = sql`accepted.confirmed_start_date`;
  return armSql(scopes, scope, {
    kind: 'PROBATION_FIRST_DAY',
    at: kyivStart(planned),
    overdue: sql`${planned} <= ${today} - ${FIRST_DAY_OVERDUE_AFTER_DAYS}::integer`,
    joins: sql`join lateral (select ${offer.confirmedStartDate} from ${offer}
      where ${offer.applicationId} = ${application.id}
      and ${offer.status} = 'ACCEPTED' limit 1) accepted on true`,
    where: sql`${stageIs('OFFER')} and ${planned} <= ${today}
      and ${vacancyIs(sql`${vacancy.status} in ('OPEN', 'FILLED')`)}`,
  });
}

function probationEndArms(
  scopes: ApplicationTaskScopes,
  me: string,
  dates: TaskDates,
): SQL[] {
  const audience = [
    sql`${application.ownerId} = ${me}`,
    scopes.probationPass,
    scopes.probationOverride,
  ].filter((part) => part !== null);
  const scope = sql`(${sql.join(audience, sql` or `)})`;
  const today = sql`${dates.today}::date`;
  const end = sql`${probation.plannedEndDate}`;
  const overdueEnd = sql`overdue_probation.planned_end_date`;
  return [
    armSql(scopes, scope, {
      kind: 'PROBATION_ENDING',
      at: kyivStart(end),
      joins: sql`join ${probation} on ${probation.applicationId} = ${application.id}
        and ${probation.status} = 'ACTIVE'`,
      where: sql`${stageIs('PROBATION')}
        and ${end} between ${today} and ${today} + ${PROBATION_ENDING_DAYS}::integer
        and ${vacancyIs(sql`true`)}`,
      daysLeft: sql`${end} - ${today}`,
    }),
    armSql(scopes, scope, {
      kind: 'PROBATION_OVERDUE',
      at: kyivStart(overdueEnd),
      joins: sql`join lateral (select ${probation.plannedEndDate} from ${probation}
        where ${probation.applicationId} = ${application.id}
          and ${probation.status} = 'ACTIVE' limit 1) overdue_probation on true`,
      where: sql`${stageIs('PROBATION')} and ${overdueEnd} < ${today}
        and ${vacancyIs(sql`true`)}`,
      overdue: sql`true`,
      order: sql`${overdueEnd}, ${application.id}`,
    }),
  ];
}

const BEFORE_PROBATION = ACTIVE_APPLICATION_STAGES.filter(
  (stage) => stage !== 'PROBATION',
);

const filledVacancyJoin = (condition: SQL) =>
  sql`join ${vacancy} on ${vacancy.id} = ${application.vacancyId}
    and ${vacancy.status} = 'FILLED' and ${vacancy.deletedAt} is null
    and ${condition}`;

function filledVacancyArms(
  scopes: ApplicationTaskScopes,
  me: string,
  dates: TaskDates,
): SQL[] {
  const audience = [sql`${application.ownerId} = ${me}`, scopes.oversee].filter(
    (part) => part !== null,
  );
  const scope = sql`(${sql.join(audience, sql` or `)})`;
  const firstShown = sql`(${dates.today}::date - ${VACANCY_REOPEN_DAYS - 1}::integer)`;
  return [
    armSql(scopes, scope, {
      kind: 'VACANCY_REOPEN',
      at: kyivStart(sql`${probation.actualEndDate}`),
      joins: sql`join ${probation} on ${probation.applicationId} = ${application.id}
        and ${probation.status} = 'FAILED'
        and ${probation.closedAt} >= ${kyivStart(firstShown)}
        ${filledVacancyJoin(sql`${vacancy.closedAt} <= ${probation.closedAt}`)}`,
      where: sql`true`,
    }),
    armSql(scopes, scope, {
      kind: 'VACANCY_FILLED_CHECK',
      at: sql`${vacancy.closedAt}`,
      joins: filledVacancyJoin(sql`true`),
      where: sql`${inArray(application.stage, [...BEFORE_PROBATION])}
        and ${application.vacancyId} = any(array(select ${vacancy.id} from ${vacancy}
          where ${vacancy.status} = 'FILLED' and ${vacancy.deletedAt} is null))`,
    }),
  ];
}

function bonusRequestArm(scope: SQL): SQL {
  const targetId = sql`coalesce(${bonusChange.positionId}, ${bonusChange.vacancyId})`;
  return sql`(select 'BONUS_REQUEST'::text as kind, ${bonusChange.id} as application_id,
      ${targetId} as candidate_id, ${nullText} as candidate_name,
      ${targetId} as vacancy_id,
      coalesce(${position.name}, ${vacancy.title}) as vacancy_title,
      ${instantText(sql`${bonusChange.requestedAt}`)} as at,
      ${bonusChange.requestedAt} as sort_at, false as overdue,
      ${nullText} as outcome, ${nameOf(sql`${bonusChange.requestedBy}`)} as person_name,
      null::boolean as meet_missing, ${nullText} as summary, null::integer as days_left
    from ${bonusChange}
    left join ${position} on ${position.id} = ${bonusChange.positionId}
    left join ${vacancy} on ${vacancy.id} = ${bonusChange.vacancyId}
    where ${scope} and ${bonusChange.status} = 'PENDING' and not coalesce(${staleBonusRequest}, false)
    order by ${bonusChange.requestedAt}, ${bonusChange.id}
    limit ${TASK_ARM_LIMIT})`;
}

export function taskArms(
  scopes: ApplicationTaskScopes,
  me: string,
  dates: TaskDates,
): SQL[] {
  const pending = sql`${application.tlDecision} = 'PENDING'`;
  const submittedAt = sql`coalesce(${application.submittedAt}, ${application.stageEnteredAt})`;
  const arms: SQL[] = [mentionArm(scopes, me, dates)];
  if (scopes.decide) {
    arms.push(
      armSql(scopes, scopes.decide, {
        kind: 'TL_DECISION',
        at: submittedAt,
        overdue: sql`coalesce(${application.tlRemindOn} <= ${dates.today}::date, false)`,
        person: nameOf(sql`${application.ownerId}`),
        summary: latestSummary,
        where: sql`${stageIs('SUBMITTED_TO_TL')} and ${pending}`,
      }),
      armSql(scopes, scopes.decide, {
        kind: 'TL_RECORDED',
        at: sql`${application.tlDecidedAt}`,
        outcome: sql`case when ${application.tlDecision} = 'ACCEPTED' then 'ACCEPTED' else 'DECLINED' end`,
        person: nameOf(sql`${application.tlDecidedBy}`),
        where: sql`${application.tlDecidedBy} <> ${application.teamLeadId}
          and coalesce(${application.tlDecidedFor}, ${application.teamLeadId}) = ${application.teamLeadId}
          and ${application.tlDecidedAt} >= ${kyivStart(dates.recordedFrom)}`,
      }),
    );
  }
  if (scopes.screen) {
    arms.push(
      armSql(scopes, sql`${scopes.screen} and ${application.ownerId} = ${me}`, {
        kind: 'START_SCREENING',
        at: sql`${application.stageEnteredAt}`,
        where: sql`${stageIs('NEW')} and ${vacancyAdvances}`,
      }),
    );
  }
  if (scopes.handOver) {
    arms.push(
      armSql(
        scopes,
        sql`${scopes.handOver} and ${application.ownerId} = ${me}`,
        {
          kind: 'HAND_OVER',
          at: sql`${interview.scheduledAt}`,
          sortAt: sql`${application.stageEnteredAt}`,
          meetMissing: sql`(${interview.meetUrl} is null)`,
          joins: sql`left join ${interview} on ${interview.applicationId} = ${application.id}
            and ${interview.kind} = 'SCREENING' and ${interview.status} = 'SCHEDULED'`,
          where: sql`${stageIs('IN_WORK')} and ${vacancyAdvances}`,
        },
      ),
    );
  }
  if (scopes.escalate) {
    arms.push(
      armSql(scopes, scopes.escalate, {
        kind: 'TL_SILENT',
        at: submittedAt,
        overdue: sql`true`,
        person: nameOf(sql`${application.teamLeadId}`),
        where: sql`${stageIs('SUBMITTED_TO_TL')} and ${pending}
          and ${application.teamLeadId} is distinct from ${me}
          and ${application.tlEscalateOn} <= ${dates.today}::date`,
        order: sql`${application.tlEscalateOn}, ${application.id}`,
      }),
    );
  }
  if (scopes.manage) arms.push(...ownerArms(scopes, scopes.manage, me, dates));
  if (scopes.result) arms.push(...resultArms(scopes, scopes.result, me, dates));
  if (scopes.request) arms.push(...requestArms(scopes, scopes.request, dates));
  arms.push(...polygraphArms(scopes, me, dates));
  const offerSteps = offerStepArm(scopes, dates);
  if (offerSteps) arms.push(offerSteps);
  const offered = offerArm(scopes, me);
  if (offered) arms.push(offered);
  if (scopes.firstDay) arms.push(firstDayArm(scopes, scopes.firstDay, dates));
  arms.push(...probationEndArms(scopes, me, dates));
  if (scopes.bonusDecide) arms.push(bonusRequestArm(scopes.bonusDecide));
  arms.push(...filledVacancyArms(scopes, me, dates));
  if (scopes.oversee) {
    arms.push(
      armSql(scopes, scopes.oversee, {
        kind: 'REPEAT_RESCHEDULE',
        at: sql`${interview.scheduledAt}`,
        overdue: sql`${interview.scheduledAt} <= ${instant(dates.now)}`,
        joins: requestJoin('PENDING_RECRUITER'),
        where: sql`${stageIs('TL_INTERVIEW')}
          and ${application.teamLeadId} is distinct from ${me}
          and ${application.ownerId} is distinct from ${me}
          and (select count(*) from ${rescheduleRequest} where ${rescheduleRequest.applicationId} = ${application.id}) >= 2`,
      }),
    );
  }
  return arms;
}

export async function listTaskRows(
  db: Pick<DbExecutor, 'execute'>,
  scopes: ApplicationTaskScopes,
  me: string,
  dates: TaskDates,
): Promise<TaskRow[]> {
  const arms = taskArms(scopes, me, dates);
  const rows =
    await db.execute(sql`select t.kind, t.application_id, t.candidate_id,
      t.candidate_name, t.vacancy_id, t.vacancy_title, t.at, t.overdue, t.outcome,
      t.person_name, t.meet_missing, t.summary, t.days_left, (count(*) over ())::integer as total
    from (${sql.join(arms, sql` union all `)}) t
    order by t.overdue desc, t.sort_at, t.application_id
    limit ${TASK_LIST_CAP}`);
  return rows.map((row) => taskRowSchema.parse(row));
}
