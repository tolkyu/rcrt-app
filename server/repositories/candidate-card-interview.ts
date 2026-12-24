import { sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import {
  INTERVIEW_RESULTS,
  INTERVIEW_STATUSES,
  PENDING_RESCHEDULE_STATUSES,
} from '../../lib/interview-options';
import type { CardApplicationScopes } from '../authz/candidate-scope';
import {
  application,
  candidate,
  entityEvent,
  entityEventPii,
  interview,
  rescheduleRequest,
} from '../db/schema';
import { stageOrdinal } from '../authz/types';

const INTERVIEW_RANK = sql.raw(String(stageOrdinal('TL_INTERVIEW') + 1));

export const utc = (instant: SQL) =>
  sql`to_char(${instant} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

const slotTimes = (column: SQL) =>
  sql`(select jsonb_agg(slot.value->>'startsAt' order by slot.ordinality) from jsonb_array_elements(${column}) with ordinality as slot)`;

export const currentTlInterview = sql`from ${interview} i where i.application_id = ${application.id} and i.kind = 'TL_INTERVIEW' and i.status <> 'CANCELLED' order by (i.status in ('SCHEDULED', 'RESCHEDULE_PENDING')) desc, i.created_at desc, i.id desc limit 1`;

export function cardInterviewColumn(scopes: CardApplicationScopes) {
  const manage = sql`coalesce(${scopes.pipeline.interviewManage}, false)`;
  const request = sql`coalesce(${scopes.pipeline.rescheduleRequest}, false)`;
  const piiOf = (type: SQL, key: string, id: SQL, field: string) =>
    sql`(select p.data->>${sql.raw(`'${field}'`)} from ${entityEvent} e join ${entityEventPii} p on p.event_id = e.id where e.application_id = ${application.id} and e.type = ${type} and e.payload->>${sql.raw(`'${key}'`)} = ${id}::text order by e.occurred_at desc, e.id desc limit 1)`;
  const comment = piiOf(
    sql`case r.status when 'PENDING_TL' then 'interview.reschedule_answered' else 'interview.reschedule_requested' end`,
    'requestId',
    sql`r.id`,
    'comment',
  );
  const feedback = piiOf(
    sql`'interview.result_recorded'`,
    'interviewId',
    sql`i.id`,
    'feedback',
  );
  const reschedule = sql`(select jsonb_build_object('status', r.status) || case when ${manage} or ${request} then jsonb_build_object('slots', ${slotTimes(sql`r.slots`)}, 'counterSlots', ${slotTimes(sql`r.counter_slots`)}) else '{}'::jsonb end || case when (r.status = 'PENDING_RECRUITER' and ${manage}) or (r.status = 'PENDING_TL' and ${request}) then jsonb_build_object('comment', ${comment}) else '{}'::jsonb end from ${rescheduleRequest} r where r.interview_id = i.id and r.status in ('PENDING_RECRUITER', 'PENDING_TL') limit 1)`;
  const disclosed = scopes.screening
    ? sql`case when i.result is not null and ${scopes.feedback} then jsonb_build_object('feedback', ${feedback}) else '{}'::jsonb end`
    : sql`'{}'::jsonb`;
  const downloadable = sql`exists (select 1 from ${candidate} where ${candidate.id} = ${application.candidateId} and ${scopes.calendar})`;
  const calendarId = sql`case when ${downloadable} then jsonb_build_object('id', i.id) else '{}'::jsonb end`;
  return sql<
    string | null
  >`case when ${application.maxStageReached} >= ${INTERVIEW_RANK} then (select (jsonb_build_object('status', i.status, 'scheduledAt', ${utc(sql`i.scheduled_at`)}, 'durationMinutes', i.duration_minutes, 'meetUrl', i.meet_url, 'result', i.result, 'completedAt', case when i.result is not null then ${utc(sql`i.completed_at`)} end, 'recordedOnBehalf', coalesce(i.result_recorded_for <> i.result_recorded_by, false), 'reschedule', ${reschedule}) || ${disclosed} || ${calendarId})::text ${currentTlInterview}) end`;
}

const slots = z.array(z.string());

export const cardInterviewRowSchema = z.object({
  id: z.string().optional(),
  status: z.enum(INTERVIEW_STATUSES).exclude(['CANCELLED']),
  scheduledAt: z.string(),
  durationMinutes: z.number(),
  meetUrl: z.string().nullable(),
  result: z.enum(INTERVIEW_RESULTS).nullable(),
  completedAt: z.string().nullable(),
  recordedOnBehalf: z.boolean(),
  reschedule: z
    .object({
      status: z.enum(PENDING_RESCHEDULE_STATUSES),
      slots: slots.optional(),
      counterSlots: slots.nullable().optional(),
      comment: z.string().nullable().optional(),
    })
    .nullable(),
  feedback: z.string().nullable().optional(),
});
