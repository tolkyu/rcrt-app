import type { MyTasks, TaskItem } from '../../lib/schemas/tasks';
import { TASK_LIST_CAP } from '../../lib/task-options';
import { requirePermission } from '../authz/can';
import type { AuthContext } from '../authz/context';
import { applicationTaskScopes } from '../authz/task-scope';
import type { RequestContext } from '../context/request-context';
import { taskDates } from '../domain/tasks/task-dates';
import { listTaskRows, type TaskRow } from '../repositories/tasks';

export function hasTaskScopes(auth: AuthContext): boolean {
  const scopes = applicationTaskScopes(auth);
  return [
    scopes.decide,
    scopes.screen,
    scopes.handOver,
    scopes.escalate,
    scopes.manage,
    scopes.result,
    scopes.request,
    scopes.oversee,
    scopes.route,
    scopes.polygraphAssign,
    scopes.polygraphSchedule,
    scopes.polygraphResult,
    scopes.polygraphReview,
    scopes.offerManage,
    scopes.offerAnswer,
    scopes.firstDay,
    scopes.probationPass,
    scopes.probationOverride,
    scopes.bonusDecide,
  ].some((scope) => scope !== null);
}

export function canDecideTasks(auth: AuthContext): boolean {
  return applicationTaskScopes(auth).decide !== null;
}

function requiredAt(row: TaskRow): string {
  if (row.at === null) throw new Error('TASK_ROW_WITHOUT_DATE');
  return row.at;
}

export function toTaskItem(row: TaskRow): TaskItem {
  if (row.kind === 'BONUS_REQUEST') {
    if (row.person_name === null) throw new Error('TASK_ROW_WITHOUT_AUTHOR');
    return {
      kind: row.kind,
      source: 'SYSTEM',
      at: requiredAt(row),
      changeId: row.application_id,
      targetName: row.vacancy_title,
      requestedByName: row.person_name,
    };
  }
  const base = {
    applicationId: row.application_id,
    candidateId: row.candidate_id,
    candidateName: row.candidate_name,
    vacancyId: row.vacancy_id,
    vacancyTitle: row.vacancy_title,
    source: 'SYSTEM' as const,
  };
  switch (row.kind) {
    case 'TL_DECISION':
      return {
        ...base,
        at: requiredAt(row),
        recruiterSummary: row.summary,
        kind: row.kind,
        overdue: row.overdue,
        recruiterName: row.person_name,
      };
    case 'TL_RECORDED':
      return {
        ...base,
        at: requiredAt(row),
        kind: row.kind,
        outcome: row.outcome === 'ACCEPTED' ? 'ACCEPTED' : 'DECLINED',
        actorName: row.person_name,
      };
    case 'START_SCREENING':
    case 'CHOOSE_NEXT_TL':
    case 'MENTION':
    case 'OFFER_ACCEPTED_ELSEWHERE':
    case 'OFFER_CREATE':
    case 'OFFER_SEND':
    case 'OFFER_ANSWER':
    case 'OFFER_RENEW':
    case 'POLYGRAPH_ASSIGN':
    case 'POLYGRAPH_SCHEDULE':
    case 'POLYGRAPH_UPLOAD':
    case 'POLYGRAPH_RESCHEDULE':
    case 'POLYGRAPH_REVIEW':
    case 'POLYGRAPH_AFTER_FAIL':
    case 'VACANCY_REOPEN':
    case 'VACANCY_FILLED_CHECK':
      return { ...base, at: requiredAt(row), kind: row.kind };
    case 'HAND_OVER':
      return {
        ...base,
        at: row.at,
        kind: row.kind,
        meetMissing: row.meet_missing ?? true,
      };
    case 'TL_SILENT':
      return {
        ...base,
        at: requiredAt(row),
        kind: row.kind,
        teamLeadName: row.person_name,
      };
    case 'SCHEDULE_INTERVIEW':
    case 'CONFIRM_TIME':
    case 'REVIEW_TIME':
      return { ...base, at: requiredAt(row), kind: row.kind };
    case 'ANSWER_RESCHEDULE':
    case 'MARK_ATTENDANCE':
    case 'ENTER_RESULT':
    case 'REPEAT_RESCHEDULE':
    case 'PROBATION_FIRST_DAY':
    case 'PROBATION_OVERDUE':
      return {
        ...base,
        at: requiredAt(row),
        kind: row.kind,
        overdue: row.overdue,
      };
    case 'PROBATION_ENDING':
      if (row.days_left === null) throw new Error('TASK_ROW_WITHOUT_DAYS_LEFT');
      return {
        ...base,
        at: requiredAt(row),
        kind: row.kind,
        daysLeft: row.days_left,
      };
    case 'REAPPOINT':
      return {
        ...base,
        at: requiredAt(row),
        kind: row.kind,
        noShowBy: row.outcome === 'TL' ? 'TL' : 'CANDIDATE',
      };
    case 'RESULT_RECORDED':
      return {
        ...base,
        at: requiredAt(row),
        kind: row.kind,
        outcome: row.outcome === 'PASS' ? 'PASS' : 'REJECT',
        actorName: row.person_name,
      };
  }
}

export async function listMyTasks(ctx: RequestContext): Promise<MyTasks> {
  const { auth } = ctx;
  requirePermission(auth, 'application.read');
  const rows = await listTaskRows(
    ctx.db,
    applicationTaskScopes(auth),
    auth.userId,
    taskDates(ctx.clock.now()),
  );
  return {
    items: rows.map(toTaskItem),
    total: Math.min(rows[0]?.total ?? 0, TASK_LIST_CAP),
  };
}
