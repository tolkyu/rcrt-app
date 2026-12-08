import {
  and,
  eq,
  inArray,
  isNull,
  like,
  notLike,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { z } from 'zod';
import type { ParsedCandidateSearch } from '../../lib/candidate-search';
import { containsPattern } from '../../lib/candidate-search';
import { historyTypes } from '../../lib/candidate-history';
import type { DbExecutor } from '../db';
import { application, candidate, entityEvent, vertical } from '../db/schema';
import { NotFoundError } from '../http/errors';
import { hasAnyGrant } from './can';
import type { AuthContext } from './context';
import { scopeWhere, type ScopeAdapter, type ScopeArgs } from './scopes';
import { stageOrdinal, type Stage } from './types';
import { vacancyReadWhere } from './vacancy-scope';

/** `application.max_stage_reached` of a stage; written as a literal so partial indexes on it stay provable. */
const rank = (stage: Stage) => sql.raw(String(stageOrdinal(stage) + 1));
const verticalsOf = ({ verticalIds }: ScopeArgs) => [...verticalIds];

/** Grant rule of an application without its vertical bound; the vertical is added by the caller (ADR-021). */
const applicationRule = {
  VERTICAL: () => sql`true`,
  OWN: (args: ScopeArgs) =>
    or(eq(application.ownerId, args.me), eq(application.sourcerId, args.me))!,
  VERTICAL_FROM_STAGE: (args: ScopeArgs & { readonly stage: Stage }) =>
    sql`${application.maxStageReached} >= ${rank(args.stage)}`,
  SUBMITTED_TO_ME: (args: ScopeArgs) =>
    and(
      eq(application.teamLeadId, args.me),
      sql`${application.maxStageReached} >= ${rank('SUBMITTED_TO_TL')}`,
    )!,
};

/** An application is readable only in the vertical its candidate holds now: after a transfer only Admin reads the old ones (D144, D146). */
const inCandidateVertical = sql`${application.verticalId} = (select cv.vertical_id from ${candidate} cv where cv.id = ${application.candidateId})`;

/** ADR-021: one predicate per grant kind for the application list shown on candidate rows and cards. */
const applicationScope = {
  resource: 'application',
  VERTICAL: (args) =>
    and(
      inArray(application.verticalId, verticalsOf(args)),
      inCandidateVertical,
    )!,
  OWN: (args) =>
    and(
      inArray(application.verticalId, verticalsOf(args)),
      inCandidateVertical,
      applicationRule.OWN(args),
    )!,
  VERTICAL_FROM_STAGE: (args) =>
    and(
      inArray(application.verticalId, verticalsOf(args)),
      inCandidateVertical,
      applicationRule.VERTICAL_FROM_STAGE(args),
    )!,
  SUBMITTED_TO_ME: (args) =>
    and(
      inArray(application.verticalId, verticalsOf(args)),
      inCandidateVertical,
      applicationRule.SUBMITTED_TO_ME(args),
    )!,
} satisfies ScopeAdapter<'application'>;

/** One arm per vertical keeps both verticals as constants, so each arm stays a plain semi-join on `application_candidate_*` indexes. */
const throughApplication = (
  args: ScopeArgs,
  rule: SQL,
  candidateOwn?: SQL,
): SQL =>
  or(
    ...verticalsOf(args).map((verticalId) =>
      and(
        eq(candidate.verticalId, verticalId),
        or(
          candidateOwn,
          sql`${candidate.id} in (select ${application.candidateId} from ${application} where ${isNull(application.deletedAt)} and ${eq(application.verticalId, verticalId)} and ${rule})`,
        ),
      )!,
    ),
  ) ?? sql`false`;

/** Every arm is bound to the candidate's current vertical on both sides, so a transferred candidate vanishes from the old vertical (D144) and an old-vertical application grants nothing; applications of that vertical still count after they ended (D52). */
const candidateScope = {
  resource: 'candidate',
  VERTICAL: (args) => inArray(candidate.verticalId, verticalsOf(args)),
  OWN: (args) =>
    throughApplication(
      args,
      applicationRule.OWN(args),
      or(eq(candidate.sourcerId, args.me), eq(candidate.ownerId, args.me)),
    ),
  VERTICAL_FROM_STAGE: (args) =>
    throughApplication(args, applicationRule.VERTICAL_FROM_STAGE(args)),
  SUBMITTED_TO_ME: (args) =>
    throughApplication(args, applicationRule.SUBMITTED_TO_ME(args)),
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

export function candidateFileScopes(ctx: AuthContext) {
  return {
    read: candidateReadWhere(ctx),
    fileRead: scopeWhere(ctx, 'candidate.file.read', candidateScope),
    upload: scopeWhere(ctx, 'candidate.file.upload', candidateScope),
  };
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

export interface CandidateCardScopes {
  readonly candidate: SQL;
  readonly application: SQL;
  readonly pool: SQL;
  readonly contacts: SQL | null;
}

export function candidateCardScopes(ctx: AuthContext): CandidateCardScopes {
  return {
    candidate: candidateReadWhere(ctx),
    application: applicationReadWhere(ctx),
    pool: candidatePoolVisibleWhere(ctx),
    contacts: candidateContactsWhere(ctx),
  };
}

declare const visibleCandidate: unique symbol;
/** Produced only by `findVisibleCandidateOrThrow`; `timelineIds` are built on the server from `merged_into_id`, never from input (B-1). */
export interface VisibleCandidate {
  readonly id: string;
  readonly verticalId: string;
  readonly sourcerId: string;
  readonly ownerId: string;
  readonly version: number;
  readonly timelineIds: readonly string[];
  readonly [visibleCandidate]: true;
}

/** Row twin of `candidatePoolVisibleWhere`: GLOBAL, VERTICAL in the candidate vertical, or OWN as its sourcer or owner (R-5). */
export function seesCandidatePool(
  ctx: AuthContext,
  row: Pick<VisibleCandidate, 'verticalId' | 'sourcerId' | 'ownerId'>,
): boolean {
  return (ctx.grants.get('candidate.read') ?? []).some(
    ({ scope, verticalIds }) => {
      if (scope.kind === 'GLOBAL') return true;
      if (
        verticalIds === 'ALL' ||
        !verticalIds.some((id) => id === row.verticalId)
      )
        return false;
      if (scope.kind === 'VERTICAL') return true;
      return (
        scope.kind === 'OWN' &&
        (row.sourcerId === ctx.userId || row.ownerId === ctx.userId)
      );
    },
  );
}

const visibleRowSchema = z.object({
  id: z.uuid(),
  verticalId: z.uuid(),
  sourcerId: z.uuid(),
  ownerId: z.uuid(),
  version: z.number().int(),
  merged: z.array(z.uuid()),
});

/** Scoped single fetch for the timeline: no row means the same 404 as an unknown id, for every filter and cursor. */
export async function findVisibleCandidateOrThrow(
  ctx: AuthContext,
  db: DbExecutor,
  candidateId: string,
): Promise<VisibleCandidate> {
  const rows = await db.execute(sql`
    select ${candidate.id} as id, ${candidate.verticalId} as "verticalId", ${candidate.sourcerId} as "sourcerId",
      ${candidate.ownerId} as "ownerId", ${candidate.version} as version,
      coalesce((select jsonb_agg(m.id) from ${candidate} m where m.merged_into_id = ${candidate.id}), '[]'::jsonb) as merged
    from ${candidate}
    where ${candidate.id} = ${candidateId}::uuid and ${candidateReadWhere(ctx)}
  `);
  const row = rows[0];
  if (!row) throw new NotFoundError();
  const { merged, ...rest } = visibleRowSchema.parse(row);
  const timelineIds: readonly string[] = [rest.id, ...merged];
  const visible = { ...rest, timelineIds };
  return visible as VisibleCandidate;
}

const seesAllVerticals = (ctx: AuthContext) =>
  (ctx.grants.get('candidate.read') ?? []).some(
    ({ scope }) => scope.kind === 'GLOBAL',
  );

/**
 * Events a card may show: its own candidate ids (merged losers included), a type allowlist, GENERAL sensitivity only,
 * and an application event only when the caller may open that application (B-1, D52, ADR-003). Flag events need pool visibility (N-13).
 * An `application.*` event without an application id is hidden from everyone (L-1). After a transfer, candidate-level events
 * of the old vertical stay with Admin only (D146): others read events stamped with the candidate's current vertical.
 */
export function candidateEventReadWhere(
  ctx: AuthContext,
  visible: VisibleCandidate,
): SQL {
  return and(
    inArray(entityEvent.candidateId, [...visible.timelineIds]),
    inArray(
      entityEvent.type,
      historyTypes('all', seesCandidatePool(ctx, visible)),
    ),
    eq(entityEvent.sensitivity, 'GENERAL'),
    or(
      and(
        isNull(entityEvent.applicationId),
        notLike(entityEvent.type, 'application.%'),
        seesAllVerticals(ctx)
          ? undefined
          : eq(entityEvent.verticalId, visible.verticalId),
      ),
      sql`exists (select 1 from ${application} where ${application.id} = ${entityEvent.applicationId} and ${applicationReadWhere(ctx)})`,
    ),
  )!;
}
