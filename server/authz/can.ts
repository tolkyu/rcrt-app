import {
  ForbiddenError,
  NotFoundError,
  UnauthenticatedError,
} from '../http/errors';
import type { AuthContext, ResolvedGrant } from './context';
import {
  PERMISSIONS,
  PERMISSION_CODES,
  type GuardedPermission,
  type PermissionCode,
  type PlainPermission,
  type ResourceFor,
} from './permissions';
import {
  stageOrdinal,
  type ApplicationRef,
  type BonusPartRef,
  type ResourceRef,
  type Scope,
  type Stage,
  type UserId,
  type VerticalId,
} from './types';
import { isNeverOpenedCancelled, vacancyAuthorKind } from './vacancy-author';

type AppFacts = Omit<ApplicationRef, 'type'>;

const reached = (stage: Stage, floor: Stage) =>
  stageOrdinal(stage) >= stageOrdinal(floor);

function applicationMatches(
  scope: Scope,
  me: UserId,
  app: AppFacts,
  ownerOnly = false,
): boolean {
  switch (scope.kind) {
    case 'VERTICAL':
      return true;
    case 'VERTICAL_FROM_STAGE':
      return reached(app.maxStageReached, scope.stage);
    case 'OWN':
      return app.ownerId === me || (!ownerOnly && app.sourcerId === me);
    case 'SUBMITTED_TO_ME':
      return (
        app.teamLeadId === me && reached(app.maxStageReached, 'SUBMITTED_TO_TL')
      );
    default:
      return false;
  }
}

function bonusPartHolder(part: BonusPartRef): UserId | null {
  return part.state === 'PLANNED' ? part.ownerId : part.recipientId;
}

function scopeMatches(
  scope: Scope,
  me: UserId,
  resource: ResourceRef,
  allowed: readonly VerticalId[],
  write: boolean,
): boolean {
  switch (resource.type) {
    case 'settings':
      return false;
    case 'vertical':
      return scope.kind === 'VERTICAL';
    case 'user':
      return scope.kind === 'VERTICAL';
    case 'statistics':
      if (scope.kind === 'VERTICAL') return true;
      return scope.kind === 'OWN' && resource.subjectUserId === me;
    case 'bonus_part':
      if (scope.kind === 'VERTICAL') return true;
      return scope.kind === 'OWN' && bonusPartHolder(resource) === me;
    case 'application':
      return applicationMatches(scope, me, resource, write);
    case 'vacancy':
      switch (scope.kind) {
        case 'VERTICAL':
          return true;
        case 'OWN':
          return resource.teamLeadId === me;
        case 'OWN_INITIATED_NEW':
          return (
            resource.createdBy === me &&
            resource.recruiterInitiated &&
            (resource.maxApplicationStage === null ||
              resource.maxApplicationStage === 'NEW')
          );
        case 'ASSIGNED':
          return resource.assignedRecruiterIds.includes(me);
        case 'UNASSIGNED_OPEN':
          return (
            resource.status === 'OPEN' &&
            resource.assignedRecruiterIds.length === 0
          );
        default:
          return false;
      }
    case 'candidate': {
      const apps = resource.applications.filter((app) =>
        allowed.includes(app.verticalId),
      );
      switch (scope.kind) {
        case 'VERTICAL':
          return true;
        case 'OWN':
          return (
            resource.sourcerId === me ||
            resource.ownerId === me ||
            apps.some((app) => applicationMatches(scope, me, app))
          );
        case 'VERTICAL_FROM_STAGE':
        case 'SUBMITTED_TO_ME':
          return apps.some((app) => applicationMatches(scope, me, app));
        default:
          return false;
      }
    }
  }
}

function resourceVerticals(
  resource: ResourceRef,
): readonly VerticalId[] | null {
  switch (resource.type) {
    case 'settings':
      return null;
    case 'vertical':
      return [resource.id];
    case 'user':
      return resource.verticalIds;
    case 'statistics':
      return resource.verticalId ? [resource.verticalId] : null;
    default:
      return [resource.verticalId];
  }
}

function grantMatches(
  grant: ResolvedGrant,
  ctx: AuthContext,
  resource: ResourceRef,
  write: boolean,
): boolean {
  if (grant.scope.kind === 'GLOBAL') return true;
  if (
    resource.type === 'bonus_part' &&
    resource.state !== 'PLANNED' &&
    grant.scope.kind === 'OWN' &&
    resource.recipientId === ctx.userId
  )
    return true;
  const verticals = resourceVerticals(resource);
  if (!verticals || grant.verticalIds === 'ALL') return false;
  const allowed = grant.verticalIds;
  if (!verticals.some((id) => allowed.includes(id))) return false;
  return scopeMatches(grant.scope, ctx.userId, resource, allowed, write);
}

function evaluate(
  ctx: AuthContext,
  permission: PermissionCode,
  resource: ResourceRef,
): boolean {
  const resources: readonly string[] = PERMISSIONS[permission].resources;
  if (!resources.includes(resource.type)) return false;
  if (
    resource.type === 'vacancy' &&
    (resource.status === 'DRAFT' ||
      isNeverOpenedCancelled(resource.status, resource.neverOpened)) &&
    (resource.createdBy !== ctx.userId ||
      vacancyAuthorKind(ctx, resource.verticalId) === null)
  )
    return false;
  const subject =
    (permission === 'candidate.update' ||
      permission === 'candidate.bonus_flags.set') &&
    resource.type === 'candidate'
      ? { ...resource, applications: [] }
      : resource;
  const { write } = PERMISSIONS[permission];
  return (ctx.grants.get(permission) ?? []).some((grant) =>
    grantMatches(grant, ctx, subject, write),
  );
}

export function beneficiariesOf(resource: ResourceRef): readonly UserId[] {
  const ofApplication = (app: AppFacts) => [app.ownerId, app.sourcerId];
  switch (resource.type) {
    case 'bonus_part': {
      const holder = bonusPartHolder(resource);
      return holder ? [holder] : [];
    }
    case 'application':
      return ofApplication(resource);
    case 'candidate':
      return [
        resource.sourcerId,
        ...(resource.ownerId ? [resource.ownerId] : []),
        ...resource.applications.flatMap(ofApplication),
      ];
    default:
      return [];
  }
}

function assertPlain(permission: PermissionCode) {
  if (PERMISSIONS[permission].selfBenefit) {
    throw new Error(`${permission} must be checked with assertCanActOn`);
  }
}

export function can<P extends PlainPermission>(
  ctx: AuthContext,
  permission: P,
  resource: ResourceFor<P>,
): boolean {
  assertPlain(permission);
  return evaluate(ctx, permission, resource);
}

export function assertCan<P extends PlainPermission>(
  ctx: AuthContext,
  permission: P,
  resource: ResourceFor<P>,
): void {
  assertPlain(permission);
  if (!evaluate(ctx, permission, resource)) throw new ForbiddenError();
}

function selfBenefits(
  ctx: AuthContext,
  resource: ResourceRef,
  incoming: readonly UserId[],
) {
  return [...beneficiariesOf(resource), ...incoming].includes(ctx.userId);
}

export function canActOn<P extends GuardedPermission>(
  ctx: AuthContext,
  permission: P,
  resource: ResourceFor<P>,
  incoming: readonly UserId[],
): boolean {
  return (
    evaluate(ctx, permission, resource) &&
    !selfBenefits(ctx, resource, incoming)
  );
}

export function assertCanActOn<P extends GuardedPermission>(
  ctx: AuthContext,
  permission: P,
  resource: ResourceFor<P>,
  incoming: readonly UserId[],
): void {
  if (!evaluate(ctx, permission, resource)) throw new ForbiddenError();
  if (selfBenefits(ctx, resource, incoming)) {
    throw new ForbiddenError('SELF_BENEFIT_FORBIDDEN');
  }
}

export function hasAnyGrant(
  ctx: AuthContext,
  permission: PermissionCode,
): boolean {
  return (ctx.grants.get(permission)?.length ?? 0) > 0;
}

export function requirePermission(
  ctx: AuthContext,
  permission: PermissionCode,
): void {
  if (hasAnyGrant(ctx, permission)) return;
  if (ctx.mfaWithheld.has(permission))
    throw new UnauthenticatedError('MFA_REQUIRED');
  throw new NotFoundError();
}

export function permissionsFor(
  ctx: AuthContext,
  resource: ResourceRef,
): ReadonlySet<PermissionCode> {
  return new Set(
    PERMISSION_CODES.filter(
      (permission) =>
        evaluate(ctx, permission, resource) &&
        !(
          PERMISSIONS[permission].selfBenefit && selfBenefits(ctx, resource, [])
        ),
    ),
  );
}
