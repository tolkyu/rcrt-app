import type { BONUS_PART_STATES } from '../../lib/bonus-options';

export type PartState = (typeof BONUS_PART_STATES)[number];
export type UserId = string & { readonly __brand: 'UserId' };
export type VerticalId = string & { readonly __brand: 'VerticalId' };

export const BUILTIN_ROLE_CODES = [
  'ADMIN',
  'HEAD_RECRUITER',
  'RECRUITER',
  'HEAD_HR',
  'HR',
  'TEAM_LEAD',
  'FINANCE',
] as const;
export type BuiltinRole = (typeof BUILTIN_ROLE_CODES)[number];
export const GLOBAL_ROLE_CODES = [
  'ADMIN',
  'FINANCE',
] as const satisfies readonly BuiltinRole[];
export type RoleCode = BuiltinRole | `custom:${string}`;
export const isAdminAssignment = (assignment: { readonly role: string }) =>
  assignment.role === 'ADMIN';
export const isFinanceAssignment = (assignment: { readonly role: string }) =>
  assignment.role === 'FINANCE';
export const isTeamLeadAssignment = (assignment: { readonly role: string }) =>
  assignment.role === 'TEAM_LEAD';

export const isRecruiterAssignment = (assignment: { readonly role: string }) =>
  assignment.role === 'RECRUITER';

export const SOURCER_ROLES = ['RECRUITER', 'HEAD_RECRUITER'] as const;

export const isSourcerAssignment = (assignment: { readonly role: string }) =>
  SOURCER_ROLES.some((role) => role === assignment.role);

export const STAGES = [
  'NEW',
  'IN_WORK',
  'SUBMITTED_TO_TL',
  'TL_INTERVIEW',
  'POLYGRAPH',
  'OFFER',
  'PROBATION',
  'PROBATION_PASSED',
  'REJECTED',
  'WITHDRAWN',
  'PROBATION_FAILED',
] as const;
export type Stage = (typeof STAGES)[number];
export const stageOrdinal = (stage: Stage): number => STAGES.indexOf(stage);

export type VacancyStatus =
  'DRAFT' | 'OPEN' | 'ON_HOLD' | 'FILLED' | 'CANCELLED';

export type Scope =
  | { readonly kind: 'GLOBAL' }
  | { readonly kind: 'VERTICAL' }
  | { readonly kind: 'VERTICAL_FROM_STAGE'; readonly stage: Stage }
  | { readonly kind: 'OWN' }
  | { readonly kind: 'OWN_INITIATED_NEW' }
  | { readonly kind: 'ASSIGNED' }
  | { readonly kind: 'UNASSIGNED_OPEN' }
  | { readonly kind: 'SUBMITTED_TO_ME' };
export type ScopeKind = Scope['kind'];

export interface RoleAssignment {
  readonly role: RoleCode;
  readonly verticalId: VerticalId | null;
}

const customRolePattern = /^custom:[a-z0-9_]+$/;
export const isRoleCode = (value: string): value is RoleCode =>
  (BUILTIN_ROLE_CODES as readonly string[]).includes(value) ||
  customRolePattern.test(value);

export type ResourceType =
  | 'vacancy'
  | 'candidate'
  | 'application'
  | 'bonus_part'
  | 'statistics'
  | 'settings'
  | 'vertical'
  | 'user';

export interface VacancyRef {
  readonly type: 'vacancy';
  readonly id: string;
  readonly verticalId: VerticalId;
  readonly status: VacancyStatus;
  readonly teamLeadId: UserId | null;
  readonly createdBy: UserId;
  readonly neverOpened: boolean;
  readonly recruiterInitiated: boolean;
  readonly assignedRecruiterIds: readonly UserId[];
  readonly maxApplicationStage: Stage | null;
}
export interface ApplicationRef {
  readonly type: 'application';
  readonly id: string;
  readonly verticalId: VerticalId;
  readonly stage: Stage;
  readonly maxStageReached: Stage;
  readonly ownerId: UserId;
  readonly sourcerId: UserId;
  readonly teamLeadId: UserId | null;
}
export interface CandidateRef {
  readonly type: 'candidate';
  readonly id: string;
  readonly verticalId: VerticalId;
  readonly sourcerId: UserId;
  readonly ownerId: UserId | null;
  readonly applications: readonly Omit<ApplicationRef, 'type'>[];
}
export interface BonusPartRef {
  readonly type: 'bonus_part';
  readonly id: string;
  readonly verticalId: VerticalId;
  readonly state: PartState;
  readonly ownerId: UserId;
  readonly recipientId: UserId | null;
}
export interface StatisticsRef {
  readonly type: 'statistics';
  readonly verticalId: VerticalId | null;
  readonly subjectUserId: UserId | null;
}
export interface SettingsRef {
  readonly type: 'settings';
}
export interface VerticalRef {
  readonly type: 'vertical';
  readonly id: VerticalId;
}
export interface UserRef {
  readonly type: 'user';
  readonly id: UserId;
  readonly verticalIds: readonly VerticalId[];
}

export type ResourceRef =
  | VacancyRef
  | ApplicationRef
  | CandidateRef
  | BonusPartRef
  | StatisticsRef
  | SettingsRef
  | VerticalRef
  | UserRef;
