import { sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { TASK_ARM_LIMIT, TASK_LIST_CAP } from '../../lib/task-options';
import type { ApplicationTaskScopes } from '../authz/task-scope';
import type { DbExecutor } from '../db';
import {
  appUser,
  application,
  candidate,
  entityEvent,
  entityEventPii,
  interview,
  vacancy,
} from '../db/schema';
import type { TaskDates } from '../domain/tasks/task-dates';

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
  ]),
  application_id: z.uuid(),
  candidate_id: z.uuid(),
  candidate_name: z.string().nullable(),
  vacancy_id: z.uuid(),
  vacancy_title: z.string(),
  at: z.iso.datetime().nullable(),
  overdue: z.boolean(),
  outcome: z.enum(['ACCEPTED', 'DECLINED']).nullable(),
  person_name: z.string().nullable(),
  meet_missing: z.boolean().nullable(),
  summary: z.string().nullable(),
  total: z.number().int(),
});
export type TaskRow = z.output<typeof taskRowSchema>;

interface Arm {
  readonly kind: TaskRow['kind'];
  readonly at: SQL;
  readonly sortAt: SQL;
  readonly overdue: SQL;
  readonly outcome: SQL;
  readonly person: SQL;
  readonly meetMissing: SQL;
  readonly summary: SQL;
  readonly joins: SQL;
  readonly where: SQL;
  readonly order: SQL;
}

const nullText = sql`null::text`;
const SUMMARY_LIMIT = 500;
export const latestSummary = sql`(select left(${entityEventPii.data}->>'tlSummary', ${SUMMARY_LIMIT}) from ${entityEvent} join ${entityEventPii} on ${entityEventPii.eventId} = ${entityEvent.id} where ${entityEvent.applicationId} = ${application.id} and ${entityEvent.type} = 'interview.completed' order by ${entityEvent.occurredAt} desc, ${entityEvent.id} desc limit 1)`;

function armSql(scopes: ApplicationTaskScopes, scope: SQL, arm: Arm): SQL {
  return sql`(select ${arm.kind}::text as kind, ${application.id} as application_id,
      ${application.candidateId} as candidate_id, ${candidate.fullName} as candidate_name,
      ${application.vacancyId} as vacancy_id,
      (select ${vacancy.title} from ${vacancy} where ${vacancy.id} = ${application.vacancyId}) as vacancy_title,
      ${instantText(arm.at)} as at, ${arm.sortAt} as sort_at, ${arm.overdue} as overdue,
      ${arm.outcome} as outcome, ${arm.person} as person_name, ${arm.meetMissing} as meet_missing, ${arm.summary} as summary
    from ${application}
    join ${candidate} on ${candidate.id} = ${application.candidateId}
    ${arm.joins}
    where ${scopes.read} and ${scopes.candidate} and ${scope} and ${arm.where}
    order by ${arm.order}
    limit ${TASK_ARM_LIMIT})`;
}

export function taskArms(
  scopes: ApplicationTaskScopes,
  me: string,
  dates: TaskDates,
): SQL[] {
  const noJoin = sql``;
  const notOverdue = sql`false`;
  const open = (stage: string) => sql`${application.stage} = ${stage}`;
  const pending = sql`${application.tlDecision} = 'PENDING'`;
  const submittedAt = sql`coalesce(${application.submittedAt}, ${application.stageEnteredAt})`;
  const arms: SQL[] = [];
  if (scopes.decide) {
    arms.push(
      armSql(scopes, scopes.decide, {
        kind: 'TL_DECISION',
        at: submittedAt,
        sortAt: submittedAt,
        overdue: sql`coalesce(${application.tlRemindOn} <= ${dates.today}::date, false)`,
        outcome: nullText,
        person: nameOf(sql`${application.ownerId}`),
        meetMissing: sql`null::boolean`,
        summary: latestSummary,
        joins: noJoin,
        where: sql`${open('SUBMITTED_TO_TL')} and ${pending}`,
        order: sql`coalesce(${application.tlRemindOn} <= ${dates.today}::date, false) desc, ${submittedAt}, ${application.id}`,
      }),
      armSql(scopes, scopes.decide, {
        kind: 'TL_RECORDED',
        at: sql`${application.tlDecidedAt}`,
        sortAt: sql`${application.tlDecidedAt}`,
        overdue: notOverdue,
        outcome: sql`case when ${application.tlDecision} = 'ACCEPTED' then 'ACCEPTED' else 'DECLINED' end`,
        person: nameOf(sql`${application.tlDecidedBy}`),
        meetMissing: sql`null::boolean`,
        summary: nullText,
        joins: noJoin,
        where: sql`${application.tlDecidedBy} <> ${application.teamLeadId}
          and coalesce(${application.tlDecidedFor}, ${application.teamLeadId}) = ${application.teamLeadId}
          and ${application.tlDecidedAt} >= (${dates.recordedFrom}::date::timestamp at time zone ${KYIV})`,
        order: sql`${application.tlDecidedAt}, ${application.id}`,
      }),
    );
  }
  if (scopes.screen) {
    arms.push(
      armSql(scopes, sql`${scopes.screen} and ${application.ownerId} = ${me}`, {
        kind: 'START_SCREENING',
        at: sql`${application.stageEnteredAt}`,
        sortAt: sql`${application.stageEnteredAt}`,
        overdue: notOverdue,
        outcome: nullText,
        person: nullText,
        meetMissing: sql`null::boolean`,
        summary: nullText,
        joins: noJoin,
        where: open('NEW'),
        order: sql`${application.stageEnteredAt}, ${application.id}`,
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
          overdue: notOverdue,
          outcome: nullText,
          person: nullText,
          meetMissing: sql`(${interview.meetUrl} is null)`,
          summary: nullText,
          joins: sql`left join ${interview} on ${interview.applicationId} = ${application.id}
            and ${interview.kind} = 'SCREENING' and ${interview.status} = 'SCHEDULED'`,
          where: open('IN_WORK'),
          order: sql`${application.stageEnteredAt}, ${application.id}`,
        },
      ),
    );
  }
  if (scopes.escalate) {
    arms.push(
      armSql(scopes, scopes.escalate, {
        kind: 'TL_SILENT',
        at: submittedAt,
        sortAt: submittedAt,
        overdue: sql`true`,
        outcome: nullText,
        person: nameOf(sql`${application.teamLeadId}`),
        meetMissing: sql`null::boolean`,
        summary: nullText,
        joins: noJoin,
        where: sql`${open('SUBMITTED_TO_TL')} and ${pending}
          and ${application.teamLeadId} is distinct from ${me}
          and ${application.tlEscalateOn} <= ${dates.today}::date`,
        order: sql`${application.tlEscalateOn}, ${application.id}`,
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
  if (arms.length === 0) return [];
  const rows =
    await db.execute(sql`select t.kind, t.application_id, t.candidate_id,
      t.candidate_name, t.vacancy_id, t.vacancy_title, t.at, t.overdue, t.outcome,
      t.person_name, t.meet_missing, t.summary, (count(*) over ())::integer as total
    from (${sql.join(arms, sql` union all `)}) t
    order by t.overdue desc, t.sort_at, t.application_id
    limit ${TASK_LIST_CAP}`);
  return rows.map((row) => taskRowSchema.parse(row));
}
