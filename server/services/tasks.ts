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
  return [scopes.decide, scopes.screen, scopes.handOver, scopes.escalate].some(
    (scope) => scope !== null,
  );
}

export function toTaskItem(row: TaskRow): TaskItem {
  const base = {
    applicationId: row.application_id,
    candidateId: row.candidate_id,
    candidateName: row.candidate_name,
    vacancyId: row.vacancy_id,
    vacancyTitle: row.vacancy_title,
    source: 'SYSTEM' as const,
    at: row.at,
  };
  switch (row.kind) {
    case 'TL_DECISION':
      return {
        ...base,
        kind: row.kind,
        overdue: row.overdue,
        recruiterName: row.person_name,
      };
    case 'TL_RECORDED':
      return {
        ...base,
        kind: row.kind,
        outcome: row.outcome ?? 'DECLINED',
        actorName: row.person_name,
      };
    case 'START_SCREENING':
      return { ...base, kind: row.kind };
    case 'HAND_OVER':
      return { ...base, kind: row.kind, meetMissing: row.meet_missing ?? true };
    case 'TL_SILENT':
      return { ...base, kind: row.kind, teamLeadName: row.person_name };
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
