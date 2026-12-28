import {
  and,
  eq,
  inArray,
  isNull,
  like,
  ne,
  notLike,
  notInArray,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { z } from 'zod';
import {
  ACTIVE_APPLICATION_STAGES,
  HR_APPLICATION_STAGES,
} from '../../lib/candidate-options';
import type { VacancyApplicationState } from '../../lib/schemas/vacancy-application';
import type { ParsedCandidateSearch } from '../../lib/candidate-search';
import { containsPattern } from '../../lib/candidate-search';
import {
  SHOWN_RESCHEDULE_OUTCOMES,
  historyTypes,
} from '../../lib/candidate-history';
import type { DbExecutor } from '../db';
import { application, candidate, entityEvent, vertical } from '../db/schema';
import { NotFoundError } from '../http/errors';
import { readsScreening } from './application-screening';
import { hasAnyGrant } from './can';
import type { AuthContext } from './context';
import { scopeWhere, type ScopeAdapter, type ScopeArgs } from './scopes';
import { stageOrdinal, type Stage } from './types';
import { vacancyReadWhere } from './vacancy-scope';

const rank = (stage: Stage) => sql.raw(String(stageOrdinal(stage) + 1));
const verticalsOf = ({ verticalIds }: ScopeArgs) => [...verticalIds];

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

const inCandidateVertical = sql`${application.verticalId} = (select cv.vertical_id from ${candidate} cv where cv.id = ${application.candidateId})`;
const inJoinedCandidateVertical = eq(
  application.verticalId,
  candidate.verticalId,
);

const applicationScopeWhen = (reach: SQL) =>
  ({
    resource: 'application',
    VERTICAL: (args) =>
      and(inArray(application.verticalId, verticalsOf(args)), reach)!,
    OWN: (args) =>
      and(
        inArray(application.verticalId, verticalsOf(args)),
        reach,
        applicationRule.OWN(args),
      )!,
    VERTICAL_FROM_STAGE: (args) =>
      and(
        inArray(application.verticalId, verticalsOf(args)),
        reach,
        applicationRule.VERTICAL_FROM_STAGE(args),
      )!,
    SUBMITTED_TO_ME: (args) =>
      and(
        inArray(application.verticalId, verticalsOf(args)),
        reach,
        applicationRule.SUBMITTED_TO_ME(args),
      )!,
  }) satisfies ScopeAdapter<'application'>;

const applicationScope = applicationScopeWhen(inCandidateVertical);
const applicationCandidateRowScope = applicationScopeWhen(
  inJoinedCandidateVertical,
);

const vacancyApplicationScope = applicationScopeWhen(
  sql`(${inCandidateVertical} or ${application.closedAt} is not null)`,
);

const vacancyApplicationRowScope = applicationScopeWhen(
  sql`(${inJoinedCandidateVertical} or ${application.closedAt} is not null)`,
);

const applicationWriteScopeWhen = (reach: SQL) =>
  ({
    ...applicationScopeWhen(reach),
    OWN: (args) =>
      and(
        inArray(application.verticalId, verticalsOf(args)),
        reach,
        eq(application.ownerId, args.me),
      )!,
  }) satisfies ScopeAdapter<'application'>;

const applicationWriteScope = applicationWriteScopeWhen(inCandidateVertical);
const applicationCandidateRowWriteScope = applicationWriteScopeWhen(
  inJoinedCandidateVertical,
);

type ApplicationReach = (verticalId: string, rule: SQL) => SQL;

const applicationsOf = (verticalId: string, rule: SQL) =>
  sql`from ${application} where ${isNull(application.deletedAt)} and ${eq(application.verticalId, verticalId)} and ${rule}`;

const amongAllApplications: ApplicationReach = (verticalId, rule) =>
  sql`${candidate.id} in (select ${application.candidateId} ${applicationsOf(verticalId, rule)})`;

const byCandidateLookup: ApplicationReach = (verticalId, rule) =>
  sql`exists (select 1 ${applicationsOf(verticalId, rule)} and ${application.candidateId} = ${candidate.id})`;

const candidateScopeReaching = (reach: ApplicationReach) => {
  const through = (args: ScopeArgs, rule: SQL, candidateOwn?: SQL): SQL =>
    or(
      ...verticalsOf(args).map((verticalId) =>
        and(
          eq(candidate.verticalId, verticalId),
          or(candidateOwn, reach(verticalId, rule)),
        )!,
      ),
    ) ?? sql`false`;
  return {
    resource: 'candidate',
    VERTICAL: (args) => inArray(candidate.verticalId, verticalsOf(args)),
    OWN: (args) =>
      through(
        args,
        applicationRule.OWN(args),
        or(eq(candidate.sourcerId, args.me), eq(candidate.ownerId, args.me)),
      ),
    VERTICAL_FROM_STAGE: (args) =>
      through(args, applicationRule.VERTICAL_FROM_STAGE(args)),
    SUBMITTED_TO_ME: (args) =>
      through(args, applicationRule.SUBMITTED_TO_ME(args)),
  } satisfies ScopeAdapter<'candidate'>;
};

const candidateScope = candidateScopeReaching(amongAllApplications);
const candidateRowScope = candidateScopeReaching(byCandidateLookup);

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

const readableCandidate = (
  ctx: AuthContext,
  adapter: ScopeAdapter<'candidate'>,
): SQL =>
  and(
    isNull(candidate.deletedAt),
    isNull(candidate.mergedIntoId),
    isNull(candidate.purgedAt),
    scopeWhere(ctx, 'candidate.read', adapter),
  )!;

export function candidateReadWhere(ctx: AuthContext): SQL {
  return readableCandidate(ctx, candidateScope);
}

export function candidateRowReadWhere(ctx: AuthContext): SQL {
  return readableCandidate(ctx, candidateRowScope);
}

const candidateEditScope = {
  resource: 'candidate',
  VERTICAL: candidateScope.VERTICAL,
  OWN: (args) =>
    and(
      inArray(candidate.verticalId, verticalsOf(args)),
      or(eq(candidate.sourcerId, args.me), eq(candidate.ownerId, args.me)),
    )!,
} satisfies ScopeAdapter<'candidate'>;

export function candidateUpdateWhere(ctx: AuthContext): SQL {
  return scopeWhere(ctx, 'candidate.update', candidateEditScope);
}

const candidateDeleteScope = {
  resource: 'candidate',
  VERTICAL: candidateScope.VERTICAL,
} satisfies ScopeAdapter<'candidate'>;

const candidateMergeScope = {
  resource: 'candidate',
  VERTICAL: candidateScope.VERTICAL,
} satisfies ScopeAdapter<'candidate'>;

export function candidateMergeWhere(ctx: AuthContext): SQL {
  return scopeWhere(ctx, 'candidate.merge', candidateMergeScope);
}

export function candidateDeleteScopes(ctx: AuthContext) {
  return {
    read: candidateReadWhere(ctx),
    delete: scopeWhere(ctx, 'candidate.delete', candidateDeleteScope),
  };
}

export function candidateTransferScopes(ctx: AuthContext) {
  return {
    read: candidateReadWhere(ctx),
    transfer: scopeWhere(ctx, 'candidate.transfer_vertical', candidateScope),
  };
}

export function deletedCandidateScopes(ctx: AuthContext) {
  return {
    read: scopeWhere(ctx, 'candidate.read', candidateScope),
    delete: scopeWhere(ctx, 'candidate.delete', candidateDeleteScope),
  };
}

export function candidateFlagSetWhere(ctx: AuthContext): SQL {
  return scopeWhere(ctx, 'candidate.bonus_flags.set', candidateEditScope);
}

const candidateRemoveFileScope = {
  resource: 'candidate',
  VERTICAL: candidateScope.VERTICAL,
} satisfies ScopeAdapter<'candidate'>;

export function candidateFileScopes(ctx: AuthContext) {
  return {
    read: candidateReadWhere(ctx),
    fileRead: scopeWhere(ctx, 'candidate.file.read', candidateScope),
    upload: scopeWhere(ctx, 'candidate.file.upload', candidateEditScope),
    removeAny: scopeWhere(
      ctx,
      'candidate.file.remove_any',
      candidateRemoveFileScope,
    ),
  };
}

export function candidateContactsWhere(ctx: AuthContext): SQL | null {
  return hasAnyGrant(ctx, 'candidate.contacts.read')
    ? scopeWhere(ctx, 'candidate.contacts.read', candidateScope)
    : null;
}

export function applicationReadWhere(ctx: AuthContext): SQL {
  return and(
    isNull(application.deletedAt),
    scopeWhere(ctx, 'application.read', applicationScope),
  )!;
}

export function applicationCandidateRowReadWhere(ctx: AuthContext): SQL {
  return and(
    isNull(application.deletedAt),
    scopeWhere(ctx, 'application.read', applicationCandidateRowScope),
  )!;
}

export function vacancyApplicationReadWhere(ctx: AuthContext): SQL {
  return and(
    isNull(application.deletedAt),
    scopeWhere(ctx, 'application.read', vacancyApplicationScope),
  )!;
}

export function vacancyApplicationRowReadWhere(ctx: AuthContext): SQL {
  return and(
    isNull(application.deletedAt),
    scopeWhere(ctx, 'application.read', vacancyApplicationRowScope),
  )!;
}

export function vacancyApplicationStateWhere(
  state: VacancyApplicationState,
): SQL {
  return state === 'active'
    ? inArray(application.stage, [...ACTIVE_APPLICATION_STAGES])
    : notInArray(application.stage, [...ACTIVE_APPLICATION_STAGES]);
}

export function readsWholeVacancyApplications(
  ctx: AuthContext,
  verticalId: string,
): boolean {
  return (ctx.grants.get('application.read') ?? []).some(
    ({ scope, verticalIds }) =>
      scope.kind === 'GLOBAL' ||
      (scope.kind === 'VERTICAL' &&
        verticalIds !== 'ALL' &&
        verticalIds.some((id) => id === verticalId)),
  );
}

export function routesForAnyOwner(
  ctx: AuthContext,
  verticalId: string,
): boolean {
  return (ctx.grants.get('application.route') ?? []).some(
    ({ scope, verticalIds }) =>
      scope.kind === 'GLOBAL' ||
      (scope.kind === 'VERTICAL' &&
        verticalIds !== 'ALL' &&
        verticalIds.some((id) => id === verticalId)),
  );
}

export type ApplicationWritePermission =
  | 'application.force_move'
  | 'application.reject.recruiting'
  | 'application.withdraw'
  | 'application.move.in_work'
  | 'application.move.submitted_to_tl'
  | 'application.move_back.recruiting'
  | 'application.tl_decision'
  | 'application.tl_decision.on_behalf'
  | 'application.move.tl_interview'
  | 'application.interview.manage'
  | 'application.route'
  | 'application.reactivate'
  | 'application.interview.reschedule_request'
  | 'application.move.polygraph'
  | 'application.interview.reject'
  | 'application.reject.hr'
  | 'application.move_back.hr'
  | 'application.reject.undo'
  | 'comment.delete_any'
  | 'polygraph.assign'
  | 'polygraph.assign.self'
  | 'polygraph.schedule'
  | 'polygraph.no_show.record'
  | 'polygraph.result.record'
  | 'polygraph.review'
  | 'offer.draft'
  | 'offer.send'
  | 'offer.outcome.record'
  | 'application.move.probation'
  | 'probation.pass'
  | 'probation.pass.override'
  | 'probation.fail'
  | 'probation.fail.after_end'
  | 'probation.correct'
  | 'probation.undo';

export function applicationWriteWhere(
  ctx: AuthContext,
  permission: ApplicationWritePermission,
): SQL {
  return scopeWhere(ctx, permission, applicationWriteScope);
}

export function applicationCandidateRowWriteWhere(
  ctx: AuthContext,
  permission: ApplicationWritePermission,
): SQL {
  return scopeWhere(ctx, permission, applicationCandidateRowWriteScope);
}

export function polygraphFileReadWhere(ctx: AuthContext): SQL {
  return scopeWhere(ctx, 'polygraph.file.read', applicationScope);
}

export function offerSalaryReadWhere(ctx: AuthContext): SQL {
  return scopeWhere(ctx, 'offer.salary.read', applicationScope);
}

export function offerFileReadWhere(ctx: AuthContext): SQL {
  return scopeWhere(ctx, 'offer.file.read', applicationScope);
}

export function applicationReassignWhere(ctx: AuthContext): SQL {
  return scopeWhere(ctx, 'application.reassign_owner', applicationScope);
}

export function candidatePoolVisibleWhere(ctx: AuthContext): SQL {
  return scopeWhere(ctx, 'candidate.read', poolScope);
}

export function canSeeCandidatePool(ctx: AuthContext): boolean {
  return (ctx.grants.get('candidate.read') ?? []).some(({ scope }) =>
    ['GLOBAL', 'VERTICAL', 'OWN'].includes(scope.kind),
  );
}

export function candidateVerticalOptionsWhere(ctx: AuthContext): SQL {
  return scopeWhere(ctx, 'candidate.read', verticalOptionScope);
}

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

export interface ApplicationPipelineScopes {
  readonly moveInWork: SQL;
  readonly moveSubmitted: SQL;
  readonly tlDecision: SQL;
  readonly tlOnBehalf: SQL;
  readonly moveBack: SQL;
  readonly interviewReject: SQL;
  readonly moveTlInterview: SQL;
  readonly movePolygraph: SQL;
  readonly rescheduleRequest: SQL;
  readonly interviewManage: SQL;
  readonly route: SQL;
  readonly undoReject: SQL;
}

const bySourceStage = (
  ctx: AuthContext,
  before: ApplicationWritePermission,
  atHrStage: ApplicationWritePermission,
): SQL =>
  sql`case when ${inArray(application.stage, [...HR_APPLICATION_STAGES])} then coalesce(${applicationWriteWhere(ctx, atHrStage)}, false) else coalesce(${applicationWriteWhere(ctx, before)}, false) end`;

const rejectScope = (ctx: AuthContext) =>
  bySourceStage(ctx, 'application.reject.recruiting', 'application.reject.hr');

export function applicationPipelineScopes(
  ctx: AuthContext,
): ApplicationPipelineScopes {
  return {
    moveInWork: applicationWriteWhere(ctx, 'application.move.in_work'),
    moveSubmitted: applicationWriteWhere(
      ctx,
      'application.move.submitted_to_tl',
    ),
    tlDecision: applicationWriteWhere(ctx, 'application.tl_decision'),
    tlOnBehalf: applicationWriteWhere(ctx, 'application.tl_decision.on_behalf'),
    moveBack: bySourceStage(
      ctx,
      'application.move_back.recruiting',
      'application.move_back.hr',
    ),
    interviewReject: applicationWriteWhere(ctx, 'application.interview.reject'),
    moveTlInterview: applicationWriteWhere(
      ctx,
      'application.move.tl_interview',
    ),
    undoReject: applicationWriteWhere(ctx, 'application.reject.undo'),
    movePolygraph: applicationWriteWhere(ctx, 'application.move.polygraph'),
    rescheduleRequest: applicationWriteWhere(
      ctx,
      'application.interview.reschedule_request',
    ),
    interviewManage: applicationWriteWhere(ctx, 'application.interview.manage'),
    route: applicationWriteWhere(ctx, 'application.route'),
  };
}

export interface CandidateCardScopes {
  readonly candidate: SQL;
  readonly application: SQL;
  readonly pool: SQL;
  readonly contacts: SQL | null;
  readonly delete: SQL;
  readonly edit: SQL;
  readonly transfer: SQL;
  readonly flagSet: SQL;
  readonly merge: SQL;
  readonly reject: SQL;
  readonly withdraw: SQL;
  readonly reactivate: SQL;
  readonly pipeline: ApplicationPipelineScopes;
  readonly screening: boolean;
  readonly feedback: SQL;
  readonly calendar: SQL;
  readonly polygraph: SQL;
  readonly offerFile: SQL;
  readonly forceMove: boolean;
}

export function candidateCardScopes(ctx: AuthContext): CandidateCardScopes {
  return {
    candidate: candidateReadWhere(ctx),
    application: applicationReadWhere(ctx),
    pool: candidatePoolVisibleWhere(ctx),
    contacts: candidateContactsWhere(ctx),
    delete: candidateDeleteScopes(ctx).delete,
    edit: candidateUpdateWhere(ctx),
    transfer: candidateTransferScopes(ctx).transfer,
    flagSet: candidateFlagSetWhere(ctx),
    merge: candidateMergeWhere(ctx),
    reject: rejectScope(ctx),
    withdraw: applicationWriteWhere(ctx, 'application.withdraw'),
    reactivate: applicationWriteWhere(ctx, 'application.reactivate'),
    pipeline: applicationPipelineScopes(ctx),
    screening: readsScreening(ctx),
    feedback: interviewFeedbackReadWhere(ctx),
    calendar: candidateRowReadWhere(ctx),
    polygraph: polygraphFileReadWhere(ctx),
    offerFile: offerFileReadWhere(ctx),
    forceMove: hasAnyGrant(ctx, 'application.force_move'),
  };
}

export type CardApplicationScopes = Pick<
  CandidateCardScopes,
  | 'application'
  | 'reject'
  | 'withdraw'
  | 'reactivate'
  | 'pipeline'
  | 'screening'
  | 'feedback'
  | 'calendar'
  | 'polygraph'
  | 'offerFile'
  | 'forceMove'
>;

export function applicationDetailScopes(
  ctx: AuthContext,
): CardApplicationScopes {
  return {
    application: applicationReadWhere(ctx),
    reject: rejectScope(ctx),
    withdraw: applicationWriteWhere(ctx, 'application.withdraw'),
    reactivate: applicationWriteWhere(ctx, 'application.reactivate'),
    pipeline: applicationPipelineScopes(ctx),
    screening: readsScreening(ctx),
    feedback: interviewFeedbackReadWhere(ctx),
    calendar: candidateRowReadWhere(ctx),
    polygraph: polygraphFileReadWhere(ctx),
    offerFile: offerFileReadWhere(ctx),
    forceMove: hasAnyGrant(ctx, 'application.force_move'),
  };
}

declare const visibleCandidate: unique symbol;
export interface VisibleCandidate {
  readonly id: string;
  readonly verticalId: string;
  readonly sourcerId: string;
  readonly ownerId: string;
  readonly version: number;
  readonly timelineIds: readonly string[];
  readonly [visibleCandidate]: true;
}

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

const beyondSubmittedScope = {
  ...applicationScope,
  SUBMITTED_TO_ME: () => sql`false`,
} satisfies ScopeAdapter<'application'>;

export function applicationBeyondSubmittedWhere(ctx: AuthContext): SQL {
  return scopeWhere(ctx, 'application.read', beyondSubmittedScope);
}

export function interviewFeedbackReadWhere(ctx: AuthContext): SQL {
  return sql`coalesce(${or(
    sql`i.result_recorded_for = ${ctx.userId}`,
    applicationBeyondSubmittedWhere(ctx),
  )}, false)`;
}

const eventApplicationBeyondSubmitted = (ctx: AuthContext): SQL =>
  sql`exists (select 1 from ${application} where ${application.id} = ${entityEvent.applicationId} and ${and(
    isNull(application.deletedAt),
    applicationBeyondSubmittedWhere(ctx),
  )})`;

export function declineReasonReadWhere(ctx: AuthContext): SQL {
  return sql`coalesce(${or(
    eq(entityEvent.actorId, ctx.userId),
    sql`${entityEvent.payload}->>'teamLeadId' = ${ctx.userId}`,
    eventApplicationBeyondSubmitted(ctx),
  )}, false)`;
}

export function offerFileEventReadWhere(ctx: AuthContext): SQL {
  return sql`case when ${entityEvent.type} like 'offer.%' then exists (select 1 from ${application}
    where ${application.id} = ${entityEvent.applicationId}
      and ${applicationReadWhere(ctx)} and ${offerFileReadWhere(ctx)}) else false end`;
}

export function polygraphHistoryRestrictedWhere(ctx: AuthContext): SQL {
  return sql`exists (select 1 from ${application}
    where ${application.id} = ${entityEvent.applicationId}
      and ${applicationReadWhere(ctx)} and ${polygraphFileReadWhere(ctx)})`;
}

export function polygraphHistoryEventWhere(ctx: AuthContext): SQL {
  const restricted = polygraphHistoryRestrictedWhere(ctx);
  const firstResult = sql`not exists (select 1 from ${entityEvent} previous
    where previous.application_id = ${entityEvent.applicationId}
      and previous.type = 'polygraph.result_recorded'
      and previous.payload->>'polygraphId' = ${entityEvent.payload}->>'polygraphId'
      and previous.id < ${entityEvent.id})`;
  return sql`(${entityEvent.type} not like 'polygraph.%' or (
    ${entityEvent.applicationId} is not null and (
      ${restricted} or (
        ${entityEvent.type} <> 'polygraph.result_returned'
        and (${entityEvent.type} <> 'polygraph.result_recorded' or ${firstResult})
      )
    )
  ))`;
}

export function candidateEventReadWhere(
  ctx: AuthContext,
  visible: VisibleCandidate,
  commentEventWhere: SQL,
): SQL {
  return and(
    inArray(entityEvent.candidateId, [...visible.timelineIds]),
    inArray(
      entityEvent.type,
      historyTypes('all', seesCandidatePool(ctx, visible)),
    ),
    eq(entityEvent.sensitivity, 'GENERAL'),
    polygraphHistoryEventWhere(ctx),
    or(
      ne(entityEvent.type, 'interview.reschedule_answered'),
      inArray(sql`${entityEvent.payload}->>'outcome'`, [
        ...SHOWN_RESCHEDULE_OUTCOMES,
      ]),
    ),
    or(
      ne(entityEvent.type, 'application.reactivated'),
      sql`${entityEvent.payload}->>'side' = 'TO'`,
    ),
    or(
      ne(entityEvent.type, 'application.handed_over'),
      eventApplicationBeyondSubmitted(ctx),
    ),
    or(
      ne(entityEvent.type, 'candidate.merged'),
      eq(entityEvent.candidateId, visible.id),
    ),
    or(
      and(
        isNull(entityEvent.applicationId),
        notLike(entityEvent.type, 'application.%'),
        notLike(entityEvent.type, 'interview.%'),
        notLike(entityEvent.type, 'comment.%'),
        notLike(entityEvent.type, 'probation.%'),
        seesAllVerticals(ctx)
          ? undefined
          : eq(entityEvent.verticalId, visible.verticalId),
      ),
      sql`exists (select 1 from ${application} where ${application.id} = ${entityEvent.applicationId} and ${applicationReadWhere(ctx)} and ${or(
        ne(entityEvent.type, 'comment.added'),
        commentEventWhere,
      )})`,
    ),
  )!;
}
