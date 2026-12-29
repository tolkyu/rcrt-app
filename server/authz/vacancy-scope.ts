import {
  and,
  eq,
  inArray,
  isNull,
  ne,
  not,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import {
  APPLICATION_SUBJECT_EVENT_TYPES,
  BONUS_REQUEST_EVENT_TYPES,
  VACANCY_SUBJECT_EVENT_TYPES,
} from '../../lib/vacancy-history-types';
import {
  application,
  entityEvent,
  vacancy,
  vacancyRecruiter,
} from '../db/schema';
import { NotFoundError } from '../http/errors';
import type { AuthContext } from './context';
import {
  applicationReadWhere,
  vacancyApplicationReadWhere,
} from './candidate-scope';
import { scopeWhere, type ScopeAdapter, type ScopeArgs } from './scopes';
import type { VacancyStatus } from './types';
import { vacancyAuthorVerticals } from './vacancy-author';

const vacancyScope = {
  resource: 'vacancy',
  VERTICAL: ({ verticalIds }) => inArray(vacancy.verticalId, [...verticalIds]),
  OWN: ({ me, verticalIds }) =>
    and(
      inArray(vacancy.verticalId, [...verticalIds]),
      eq(vacancy.teamLeadId, me),
    )!,
  ASSIGNED: ({ me, verticalIds }) =>
    and(
      inArray(vacancy.verticalId, [...verticalIds]),
      sql`exists (select 1 from ${vacancyRecruiter} where ${vacancyRecruiter.vacancyId} = ${vacancy.id} and ${vacancyRecruiter.userId} = ${me})`,
    )!,
  UNASSIGNED_OPEN: ({ verticalIds }) =>
    and(
      inArray(vacancy.verticalId, [...verticalIds]),
      eq(vacancy.status, 'OPEN'),
      sql`(select count(*) from ${vacancyRecruiter} where ${vacancyRecruiter.vacancyId} = ${vacancy.id}) = 0`,
    )!,
} satisfies ScopeAdapter<'vacancy'>;

const vacancyReadScope = (ctx: AuthContext) => ({
  ...vacancyScope,
  ASSIGNED: (args: ScopeArgs) =>
    or(
      vacancyScope.ASSIGNED(args),
      and(
        inArray(vacancy.verticalId, [...args.verticalIds]),
        sql`exists (select 1 from ${application} where ${application.vacancyId} = ${vacancy.id} and ${application.ownerId} = ${ctx.userId} and ${applicationReadWhere(ctx)})`,
      ),
    ) ?? sql`false`,
});

export function seesOnlyOwnLedVacancies(ctx: AuthContext): boolean {
  const grants = ctx.grants.get('vacancy.read') ?? [];
  if (!grants.length || grants.some(({ scope }) => scope.kind !== 'OWN'))
    return false;
  const { any } = vacancyAuthorVerticals(ctx);
  return any !== 'ALL' && any.size === 0;
}

const cancelledDraft = and(
  eq(vacancy.status, 'CANCELLED'),
  isNull(vacancy.openedAt),
)!;

function authoredIn(ctx: AuthContext): SQL {
  const { any } = vacancyAuthorVerticals(ctx);
  if (any === 'ALL') return sql`true`;
  return any.size === 0 ? sql`false` : inArray(vacancy.verticalId, [...any]);
}

function roleScopeWithoutPrivateDrafts(
  ctx: AuthContext,
  excludeCancelledDrafts: boolean,
  adapter: ScopeAdapter<'vacancy'>,
): SQL {
  return and(
    ne(vacancy.status, 'DRAFT'),
    excludeCancelledDrafts ? not(cancelledDraft) : undefined,
    scopeWhere(ctx, 'vacancy.read', adapter),
  )!;
}

export function vacancyReadWhere(
  ctx: AuthContext,
  status?: VacancyStatus,
): SQL {
  return readWhere(ctx, vacancyReadScope(ctx), status);
}

export const vacancyBonusWhere = (ctx: AuthContext): SQL =>
  and(
    vacancyReadWhere(ctx),
    scopeWhere(ctx, 'bonus.amount.read', vacancyScope),
  )!;

export function addsApplicationsIn(
  ctx: AuthContext,
  verticalId: string,
): boolean {
  return (ctx.grants.get('application.create') ?? []).some(
    ({ scope, verticalIds }) =>
      scope.kind === 'GLOBAL' ||
      (scope.kind === 'VERTICAL' &&
        verticalIds !== 'ALL' &&
        verticalIds.some((id) => id === verticalId)),
  );
}

export function vacancyWorkWhere(ctx: AuthContext): SQL {
  return readWhere(ctx, vacancyScope);
}

function readWhere(
  ctx: AuthContext,
  adapter: ScopeAdapter<'vacancy'>,
  status?: VacancyStatus,
): SQL {
  const mine = and(eq(vacancy.createdBy, ctx.userId), authoredIn(ctx))!;
  const draftArm = and(eq(vacancy.status, 'DRAFT'), mine)!;
  const cancelledArm = and(cancelledDraft, mine)!;
  if (status === 'DRAFT') return draftArm;
  if (status === 'CANCELLED')
    return or(roleScopeWithoutPrivateDrafts(ctx, true, adapter), cancelledArm)!;
  if (status !== undefined)
    return roleScopeWithoutPrivateDrafts(ctx, false, adapter);
  return or(
    roleScopeWithoutPrivateDrafts(ctx, true, adapter),
    draftArm,
    cancelledArm,
  )!;
}

export function vacancyListWhere(
  ctx: AuthContext,
  status?: VacancyStatus,
): SQL {
  return status === undefined
    ? roleScopeWithoutPrivateDrafts(ctx, true, vacancyReadScope(ctx))
    : vacancyReadWhere(ctx, status);
}

const eventColumn = (column: string) =>
  sql`${sql.identifier('entity_event')}.${sql.identifier(column)}`;

const throughVacancy = (scope: (args: ScopeArgs) => SQL) => (args: ScopeArgs) =>
  sql`exists (select 1 from ${vacancy} where ${vacancy.id} = ${eventColumn('vacancy_id')} and ${scope(args)})`;

const eventScope = (ctx: AuthContext): ScopeAdapter<'vacancy'> => ({
  resource: 'vacancy',
  VERTICAL: ({ verticalIds }) =>
    inArray(eventColumn('vertical_id'), [...verticalIds]),
  OWN: throughVacancy(vacancyScope.OWN),
  ASSIGNED: throughVacancy(vacancyReadScope(ctx).ASSIGNED),
  UNASSIGNED_OPEN: throughVacancy(vacancyScope.UNASSIGNED_OPEN),
});

export function vacancyEventReadWhere(ctx: AuthContext): SQL {
  const verticalId = eventColumn('vertical_id');
  return sql`(${eventColumn('vacancy_id')} is null
    or (${verticalId} is null and ${eventColumn('actor_id')} = ${ctx.userId})
    or (${verticalId} is not null and ${scopeWhere(ctx, 'vacancy.read', eventScope(ctx))}))`;
}

const vacancySubjectTypes = (
  ctx: AuthContext,
  visible: { readonly verticalId: string },
) =>
  addsApplicationsIn(ctx, visible.verticalId)
    ? VACANCY_SUBJECT_EVENT_TYPES
    : VACANCY_SUBJECT_EVENT_TYPES.filter(
        (type) => type !== 'vacancy.priority_override_changed',
      );

export function vacancyHistoryWhere(
  ctx: AuthContext,
  visible: { readonly id: string; readonly verticalId: string },
): SQL {
  const general = and(
    eq(entityEvent.sensitivity, 'GENERAL'),
    or(
      and(
        inArray(entityEvent.type, [...vacancySubjectTypes(ctx, visible)]),
        eq(entityEvent.subjectType, 'vacancy'),
        eq(entityEvent.subjectId, visible.id),
        isNull(entityEvent.candidateId),
        isNull(entityEvent.applicationId),
        or(
          isNull(entityEvent.verticalId),
          eq(entityEvent.verticalId, visible.verticalId),
        ),
        vacancyEventReadWhere(ctx),
      ),
      and(
        inArray(entityEvent.type, [...APPLICATION_SUBJECT_EVENT_TYPES]),
        sql`exists (select 1 from ${application} where ${and(
          eq(application.id, entityEvent.applicationId),
          eq(application.vacancyId, visible.id),
          vacancyApplicationReadWhere(ctx),
        )})`,
      ),
    ),
  );
  const onVacancy = (scope: SQL) =>
    sql`exists (select 1 from ${vacancy} where ${and(eq(vacancy.id, visible.id), scope)})`;
  const bonus = and(
    eq(entityEvent.sensitivity, 'BONUS'),
    eq(entityEvent.subjectType, 'vacancy'),
    eq(entityEvent.subjectId, visible.id),
    or(
      and(
        eq(entityEvent.type, 'vacancy.bonus_changed'),
        onVacancy(scopeWhere(ctx, 'bonus.amount.read', vacancyScope)),
      ),
      and(
        inArray(entityEvent.type, [...BONUS_REQUEST_EVENT_TYPES]),
        onVacancy(
          or(
            scopeWhere(ctx, 'bonus.amount.request', vacancyScope),
            scopeWhere(ctx, 'bonus.amount.decide', vacancyScope),
          )!,
        ),
      ),
    ),
  );
  return and(eq(entityEvent.vacancyId, visible.id), or(general, bonus))!;
}

export async function findVisibleVacancyOrThrow<T>(
  ctx: AuthContext,
  load: (scope: SQL) => Promise<T | null | undefined>,
): Promise<T> {
  const row = await load(vacancyReadWhere(ctx));
  if (row === null || row === undefined) throw new NotFoundError();
  return row;
}
