export const AUDIT_ACTION_GROUPS = {
  users: [
    'user.invited',
    'user.invite_resent',
    'user.invite_accepted',
    'user.invite_revoked',
    'user.reinvited',
    'user.email_changed',
    'user.invite_right_granted',
    'user.invite_right_removed',
    'user.invite_denied',
    'user.roles_changed',
    'user.profile_updated',
    'user.deactivated',
    'user.reactivated',
    'user.mfa_enrolled',
    'user.mfa_reset',
  ],
  security: [
    'auth.login_succeeded',
    'auth.login_failed',
    'auth.logged_out',
    'auth.session_revoked',
    'auth.mfa_challenge_failed',
    'auth.mfa_locked',
  ],
  verticals: [
    'vertical.created',
    'vertical.renamed',
    'vertical.tl_priority_changed',
    'vertical.auto_routing_changed',
  ],
  positions: [
    'position.created',
    'position.renamed',
    'position.deactivated',
    'position.reactivated',
  ],
  vacancies: [
    'vacancy.created',
    'vacancy.deleted',
    'vacancy.recruiter_assigned',
    'vacancy.recruiter_unassigned',
    'vacancy.status_changed',
    'vacancy.team_lead_assigned',
    'vacancy.team_lead_changed',
    'vacancy.updated',
    'vacancy.urgency_changed',
    'vacancy.priority_override_changed',
  ],
  applications: [
    'application.created',
    'application.owner_reassigned',
    'application.stage_changed',
    'application.team_lead_changed',
    'application.vacancy_changed',
    'application.routed',
    'application.reactivated',
    'application.interview_updated',
    'application.interview_details_updated',
    'application.reschedule_requested',
    'application.reschedule_answered',
    'application.no_show',
  ],
  polygraph: [
    'polygraph.assigned',
    'polygraph.scheduled',
    'polygraph.rescheduled',
    'polygraph.no_show',
    'polygraph.result_recorded',
    'polygraph.reviewed',
    'polygraph.retake_requested',
    'polygraph.cancelled',
    'polygraph.file_rejected',
    'polygraph.file_url_issued',
    'polygraph_location.changed',
  ],
  comments: ['comment.added', 'comment.edited', 'comment.deleted'],
  privateNotes: [
    'private_note.added',
    'private_note.edited',
    'private_note.deleted',
  ],
} as const;
export type AuditActionGroup = keyof typeof AUDIT_ACTION_GROUPS;
export const AUDIT_ENTITY_TYPES = [
  'user',
  'vertical',
  'position',
  'polygraph_location',
] as const;
export type AuditEntityType = (typeof AUDIT_ENTITY_TYPES)[number];
export const AUDIT_PERIOD_MAX_DAYS = 366;
export const AUDIT_PAGE = 50;
export const AUDIT_SYSTEM_ACTOR = 'system';
export const AUDIT_UNKNOWN_ACTOR_ACTION = 'auth.login_failed';
export const AUDIT_ACTORS_PAGE = 20;
export const AUDIT_SECURITY_PREFIXES = ['auth.', 'user.mfa_'] as const;
