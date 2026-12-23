import { hasAnyGrant } from '@/server/authz/can';
import type { AuthContext } from '@/server/authz/context';
import type {
  PermissionCode,
  PlainPermission,
} from '@/server/authz/permissions';
import type { BuiltinRole, Stage } from '@/server/authz/types';

export type Outcome = 'ok' | '403' | '404';

type ApplicationPermission = Extract<PlainPermission, `application.${string}`>;

interface ActionRow {
  readonly name: string;
  readonly permission: ApplicationPermission;
  readonly stage: Stage;
  readonly outcomes: Readonly<Record<BuiltinRole, Outcome>>;
}

const cells = (text: string): Readonly<Record<BuiltinRole, Outcome>> => {
  const [admin, headRecruiter, recruiter, headHr, hr, teamLead, finance] = text
    .split(' ')
    .map((cell) => cell as Outcome);
  return {
    ADMIN: admin!,
    HEAD_RECRUITER: headRecruiter!,
    RECRUITER: recruiter!,
    HEAD_HR: headHr!,
    HR: hr!,
    TEAM_LEAD: teamLead!,
    FINANCE: finance!,
  };
};

const row = (
  name: string,
  permission: ApplicationPermission,
  stage: Stage,
  outcomes: string,
): ActionRow => ({ name, permission, stage, outcomes: cells(outcomes) });

export const ACTION_ROWS: readonly ActionRow[] = [
  row(
    'schedule',
    'application.move.tl_interview',
    'SUBMITTED_TO_TL',
    'ok ok ok 403 403 403 404',
  ),
  row(
    'change screening',
    'application.interview.manage',
    'IN_WORK',
    'ok ok ok 403 403 403 404',
  ),
  row(
    'change, confirm, counter, no-show, manual mark',
    'application.interview.manage',
    'TL_INTERVIEW',
    'ok ok ok 403 403 403 404',
  ),
  row(
    'request reschedule, accept counter',
    'application.interview.reschedule_request',
    'TL_INTERVIEW',
    'ok 403 403 403 403 ok 404',
  ),
  row(
    'pass',
    'application.move.polygraph',
    'TL_INTERVIEW',
    'ok ok ok 403 403 ok 404',
  ),
  row(
    'not pass',
    'application.interview.reject',
    'TL_INTERVIEW',
    'ok ok ok 403 403 ok 404',
  ),
  row(
    'reject',
    'application.reject.recruiting',
    'TL_INTERVIEW',
    'ok ok ok 403 403 403 404',
  ),
  row(
    'reject at polygraph',
    'application.reject.hr',
    'POLYGRAPH',
    'ok ok 403 ok ok 403 404',
  ),
  row(
    'withdraw at interview',
    'application.withdraw',
    'TL_INTERVIEW',
    'ok ok ok 403 403 403 404',
  ),
  row(
    'withdraw at polygraph',
    'application.withdraw',
    'POLYGRAPH',
    'ok ok ok 403 403 403 404',
  ),
  row(
    'move back from interview',
    'application.move_back.recruiting',
    'TL_INTERVIEW',
    'ok ok 403 403 403 403 404',
  ),
  row(
    'move back from polygraph',
    'application.move_back.hr',
    'POLYGRAPH',
    'ok ok 403 ok 403 403 404',
  ),
  row(
    'undo reject',
    'application.reject.undo',
    'REJECTED',
    'ok ok 403 403 403 403 404',
  ),
];

export function outcomeOf(
  ctx: AuthContext,
  permission: PermissionCode,
  readable: boolean,
  writable: () => boolean,
): Outcome {
  if (!hasAnyGrant(ctx, 'application.read')) return '404';
  if (!hasAnyGrant(ctx, permission)) return '403';
  if (!readable) return '404';
  return writable() ? 'ok' : '403';
}
