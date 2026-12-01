import { and, eq, inArray, isNull, like, or, sql, type SQL } from 'drizzle-orm';
import type { ParsedCandidateSearch } from '../../lib/candidate-search';
import { containsPattern } from '../../lib/candidate-search';
import { application, candidate, vertical } from '../db/schema';
import { hasAnyGrant } from './can';
import type { AuthContext } from './context';
import { scopeWhere, type ScopeAdapter, type ScopeArgs } from './scopes';
import { stageOrdinal, type Stage } from './types';
import { vacancyReadWhere } from './vacancy-scope';

/** `application.max_stage_reached` of a stage; written as a literal so partial indexes on it stay provable. */
const rank = (stage: Stage) => sql.raw(String(stageOrdinal(stage) + 1));
const verticalsOf = ({ verticalIds }: ScopeArgs) => [...verticalIds];

/** ADR-021: one predicate per grant kind, shared by the application list and the candidate scope that reaches candidates through applications. */
const applicationScope = {
  resource: 'application',
  VERTICAL: (args) => inArray(application.verticalId, verticalsOf(args)),
  OWN: (args) =>
    and(
      inArray(application.verticalId, verticalsOf(args)),
      or(eq(application.ownerId, args.me), eq(application.sourcerId, args.me)),
    )!,
  VERTICAL_FROM_STAGE: (args) =>
    and(
      inArray(application.verticalId, verticalsOf(args)),
      sql`${application.maxStageReached} >= ${rank(args.stage)}`,
    )!,
  SUBMITTED_TO_ME: (args) =>
    and(
      inArray(application.verticalId, verticalsOf(args)),
      eq(application.teamLeadId, args.me),
      sql`${application.maxStageReached} >= ${rank('SUBMITTED_TO_TL')}`,
    )!,
} satisfies ScopeAdapter<'application'>;

const hasApplication = (predicate: SQL) =>
  sql`${candidate.id} in (select ${application.candidateId} from ${application} where ${isNull(application.deletedAt)} and ${predicate})`;

/** Every arm is bound to the candidate's current vertical, so a transferred candidate vanishes from the old vertical (D144); older applications count even after they ended (D52). */
const candidateScope = {
  resource: 'candidate',
  VERTICAL: (args) => inArray(candidate.verticalId, verticalsOf(args)),
  OWN: (args) =>
    and(
      inArray(candidate.verticalId, verticalsOf(args)),
      or(
        eq(candidate.sourcerId, args.me),
        eq(candidate.ownerId, args.me),
        hasApplication(applicationScope.OWN(args)),
      ),
    )!,
  VERTICAL_FROM_STAGE: (args) =>
    and(
      inArray(candidate.verticalId, verticalsOf(args)),
      hasApplication(applicationScope.VERTICAL_FROM_STAGE(args)),
    )!,
  SUBMITTED_TO_ME: (args) =>
    and(
      inArray(candidate.verticalId, verticalsOf(args)),
      hasApplication(applicationScope.SUBMITTED_TO_ME(args)),
    )!,
} satisfies ScopeAdapter<'candidate'>;

/** Pool status is computed over all applications, so only full-scope readers get it; the other kinds are false (decision 10, B-2). */
const poolScope = {
  resource: 'candidate',
  VERTICAL: candidateScope.VERTICAL,
  OWN: (args) =>
    and(
      inArray(candidate.verticalId, verticalsOf(args)),
      or(eq(candidate.sourcerId, args.me), eq(candidate.ownerId, args.me)),
    )!,
  VERTICAL_FROM_STAGE: () => sql`false`,
  SUBMITTED_TO_ME: () => sql`false`,
} satisfies ScopeAdapter<'candidate'>;

const verticalOptionScope = {
  resource: 'candidate',
  VERTICAL: (args) => inArray(vertical.id, verticalsOf(args)),
  OWN: (args) => inArray(vertical.id, verticalsOf(args)),
  VERTICAL_FROM_STAGE: (args) => inArray(vertical.id, verticalsOf(args)),
  SUBMITTED_TO_ME: (args) => inArray(vertical.id, verticalsOf(args)),
} satisfies ScopeAdapter<'candidate'>;

/** The only candidate read predicate: list, search, filter options and counts; deleted, merged-away and purged rows never match. */
export function candidateReadWhere(ctx: AuthContext): SQL {
  return and(
    isNull(candidate.deletedAt),
    isNull(candidate.mergedIntoId),
    isNull(candidate.purgedAt),
    scopeWhere(ctx, 'candidate.read', candidateScope),
  )!;
}

/** Rows whose email, phone and Telegram the caller may match or see; `null` without a contacts grant, so no contacts arm exists (D20, D48). */
export function candidateContactsWhere(ctx: AuthContext): SQL | null {
  return hasAnyGrant(ctx, 'candidate.contacts.read')
    ? scopeWhere(ctx, 'candidate.contacts.read', candidateScope)
    : null;
}

/** The only application read predicate: the applications of a candidate the caller may open (D52). */
export function applicationReadWhere(ctx: AuthContext): SQL {
  return and(
    isNull(application.deletedAt),
    scopeWhere(ctx, 'application.read', applicationScope),
  )!;
}

/** SQL twin of `seesCandidatePool`: Admin, Head Recruiter and a Recruiter on a candidate they sourced or own. */
export function candidatePoolVisibleWhere(ctx: AuthContext): SQL {
  return scopeWhere(ctx, 'candidate.read', poolScope);
}

/** Whether any grant can ever show pool status; the filter «Лише резерв» is refused otherwise. */
export function canSeeCandidatePool(ctx: AuthContext): boolean {
  return (ctx.grants.get('candidate.read') ?? []).some(({ scope }) =>
    ['GLOBAL', 'VERTICAL', 'OWN'].includes(scope.kind),
  );
}

export function candidateVerticalOptionsWhere(ctx: AuthContext): SQL {
  return scopeWhere(ctx, 'candidate.read', verticalOptionScope);
}

/** Name arm for everyone, contacts arm only inside the contacts scope; `null` = nothing can match (a phone query without a contacts grant). */
export function candidateSearchWhere(
  ctx: AuthContext,
  search: Exclude<ParsedCandidateSearch, { kind: 'TOO_SHORT' }>,
): SQL | null {
  const contacts = candidateContactsWhere(ctx);
  const pattern = containsPattern(
    search.kind === 'TEXT' ? search.text : search.digits,
  );
  const contactsArm = contacts
    ? and(like(candidate.searchContacts, pattern), contacts)
    : undefined;
  if (search.kind === 'PHONE') return contactsArm ?? null;
  return or(like(candidate.searchName, pattern), contactsArm)!;
}

export interface CandidateListScopes {
  readonly candidate: SQL;
  readonly application: SQL;
  readonly vacancy: SQL;
  readonly pool: SQL;
}

export function candidateListScopes(ctx: AuthContext): CandidateListScopes {
  return {
    candidate: candidateReadWhere(ctx),
    application: applicationReadWhere(ctx),
    vacancy: vacancyReadWhere(ctx),
    pool: candidatePoolVisibleWhere(ctx),
  };
}
