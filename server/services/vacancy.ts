import { sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import {
  IDEMPOTENCY_TTL_MS,
  idempotencyKeySchema,
} from '../../lib/idempotency';
import {
  createVacancySchema,
  formatVacancyNumber,
  vacancyListQuerySchema,
  vacancyDailyCreateLimit,
  VACANCY_DAILY_CREATE_LIMIT,
  VACANCY_PROBATION_DEFAULT,
  VACANCY_WRITE_RATE_LIMIT,
  type CreateVacancyInput,
  type VacancyDetail,
  type VacancyDraftCount,
  type VacancyListQuery,
  type VacancyPage,
} from '../../lib/schemas/vacancy';
import { writeAudit } from '../audit';
import type { AuthContext } from '../authz/context';
import { can, hasAnyGrant, requirePermission } from '../authz/can';
import type { VacancyStatus, VerticalId } from '../authz/types';
import {
  coversVacancyDelete,
  isDraftLike,
  mayDeleteVacancy,
} from '../authz/vacancy-delete';
import {
  authorsAnywhere,
  grantCovers,
  isNeverOpenedCancelled,
  vacancyAuthorKind,
  type VacancyAuthorKind,
} from '../authz/vacancy-author';
import {
  canAssignRecruiters,
  canSelfAssign,
  canSetTeamLead,
} from '../authz/vacancy-assignment';
import { needsMfa, needsTeamLeadMfa } from '../authz/vacancy-mfa';
import { permittedStatusActions } from '../authz/vacancy-status';
import { canChangeUrgency } from '../authz/vacancy-urgency';
import { isTeamEditable } from '../authz/vacancy-assignment';
import {
  findVisibleVacancyOrThrow,
  addsApplicationsIn,
  vacancyEventReadWhere,
  vacancyListWhere,
  vacancyReadWhere,
  vacancyWorkWhere,
} from '../authz/vacancy-scope';
import { appEnv, rateLimitSecret } from '../config/runtime';
import type { RequestContext } from '../context/request-context';
import type { DbExecutor } from '../db';
import { offersCloneSuggestions } from '../domain/vacancy-clone';
import { appendEvent, emitVacancyChange, type EventDraft } from '../events';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../http/errors';
import { uuidOf } from '../http/params';
import { claimIdempotencyKey } from '../repositories/idempotency';
import {
  findMaxStageRank,
  findVacancyForDelete,
  hasApplicationPastInWork,
} from '../repositories/vacancy-delete';
import { verticalExists } from '../repositories/vertical';
import {
  countVacancies,
  findVacancy,
  insertVacancy,
  insertVacancyRecruiter,
  listVacancies,
  type VacancySummaryRow,
} from '../repositories/vacancy';
import {
  findCancelReason,
  findCancelReasonOfVacancy,
} from '../repositories/vacancy-cancel-reason';
import { requestHash } from '../security/idempotency';
import {
  consumeRateLimit,
  consumeSearchRateLimit,
} from '../security/rate-limit';
import { cloneSourceOf } from './clone-suggestion';
import { assertPositionUsable } from './position';
import { assertDraftCapacity } from './shared/draft-capacity';
import { lockAuthors } from './shared/lock-authors';
import { canAddToVacancy } from './shared/vacancy-add-access';

export { lockAuthors };

function present<T extends VacancySummaryRow>({
  publicNo,
  openedAt,
  createdAt,
  updatedAt,
  ...rest
}: T) {
  return {
    ...rest,
    number: formatVacancyNumber(BigInt(publicNo)),
    openedAt: openedAt?.toISOString() ?? null,
    createdAt: createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
  };
}

export async function listVacancyPage(
  ctx: RequestContext,
  input: VacancyListQuery,
): Promise<VacancyPage> {
  requirePermission(ctx.auth, 'vacancy.read');
  const filters = vacancyListQuerySchema.parse(input);
  if (filters.q) await consumeSearchRateLimit(ctx, rateLimitSecret());
  if (filters.addable && !addsApplicationsIn(ctx.auth, filters.vertical!))
    return { items: [], nextCursor: null, prevCursor: null };
  const result = await listVacancies(
    ctx.db,
    filters.addable
      ? vacancyWorkWhere(ctx.auth)
      : vacancyListWhere(ctx.auth, filters.status),
    filters,
  );
  const first = result.items[0];
  const last = result.items.at(-1);
  return {
    items: result.items.map((row) => present(row)),
    nextCursor: result.hasOlder && last ? last.publicNo : null,
    prevCursor: result.hasNewer && first ? first.publicNo : null,
  };
}

export async function countOwnDrafts(
  ctx: RequestContext,
): Promise<VacancyDraftCount> {
  requirePermission(ctx.auth, 'vacancy.read');
  if (!authorsAnywhere(ctx.auth)) return { count: 0 };
  return {
    count: await countVacancies(ctx.db, vacancyReadWhere(ctx.auth, 'DRAFT')),
  };
}

export type VacancyView = Omit<VacancyDetail, 'vertical'> & {
  readonly vertical: { readonly id: VerticalId; readonly name: string };
};

async function canDeleteVacancy(
  ctx: RequestContext,
  db: DbExecutor,
  detail: {
    readonly id: string;
    readonly status: VacancyStatus;
    readonly openedAt: string | null;
    readonly vertical: { readonly id: string };
  },
): Promise<boolean> {
  const draftLike = isDraftLike({
    status: detail.status,
    openedAt: detail.openedAt === null ? null : new Date(detail.openedAt),
  });
  if (
    draftLike ||
    !hasAnyGrant(ctx.auth, 'vacancy.delete') ||
    (await hasApplicationPastInWork(db, detail.id))
  )
    return false;
  if (coversVacancyDelete(ctx.auth, detail.vertical.id as VerticalId))
    return true;
  const row = await findVacancyForDelete(db, sql`true`, detail.id, false);
  return (
    row !== null &&
    mayDeleteVacancy(ctx.auth, row, await findMaxStageRank(db, detail.id))
  );
}

async function canProposeFromPool(
  ctx: RequestContext,
  db: DbExecutor,
  detail: { readonly id: string; readonly status: VacancyStatus },
): Promise<boolean> {
  return detail.status === 'OPEN' && (await mayApply(ctx, db, detail.id));
}

async function mayApply(
  ctx: RequestContext,
  db: DbExecutor,
  id: string,
): Promise<boolean> {
  return (
    hasAnyGrant(ctx.auth, 'application.create') &&
    (await canAddToVacancy(db, ctx.auth, id, vacancyWorkWhere(ctx.auth)))
  );
}

function teamLeadPriorityOf(
  auth: RequestContext['auth'],
  detail: {
    readonly status: VacancyStatus;
    readonly teamLead: { readonly id: string } | null;
  },
  override: number | null,
  leadPriority: number | null,
): Pick<VacancyDetail, 'teamLeadPriority'> {
  const permission = 'vacancy.priority.override';
  const granted = hasAnyGrant(auth, permission);
  if (
    (!granted && !auth.mfaWithheld.has(permission)) ||
    detail.status === 'DRAFT'
  )
    return {};
  const state = !isTeamEditable(detail.status)
    ? 'CLOSED'
    : detail.teamLead === null
      ? 'NO_TEAM_LEAD'
      : granted
        ? 'EDITABLE'
        : 'MFA';
  return { teamLeadPriority: { override, leadPriority, state } };
}

export async function readVacancy(
  ctx: RequestContext,
  db: DbExecutor,
  id: string,
  { forCheck = false }: { readonly forCheck?: boolean } = {},
): Promise<VacancyView> {
  const {
    teamLeadApplications,
    tlPriorityOverride,
    leadPriority,
    clonedFromVacancyId,
    ...detail
  } = present(
    await findVisibleVacancyOrThrow(ctx.auth, (scope) =>
      findVacancy(db, scope, id),
    ),
  );
  const verticalId = detail.vertical.id as VerticalId;
  const hasProbation = teamLeadApplications.probation > 0;
  const setsTeamLead = canSetTeamLead(ctx.auth, {
    verticalId,
    status: detail.status,
    teamLead: detail.teamLead,
    hasProbation,
  });
  const mfaFacts = {
    verticalId,
    status: detail.status,
    teamLead: detail.teamLead,
    hasProbation,
  };
  const canPropose = await canProposeFromPool(ctx, db, detail);
  const cloneSource =
    !forCheck &&
    clonedFromVacancyId !== null &&
    offersCloneSuggestions(detail.status) &&
    (detail.status === 'OPEN' ? canPropose : await mayApply(ctx, db, detail.id))
      ? await cloneSourceOf(ctx, db, clonedFromVacancyId)
      : null;
  return {
    ...detail,
    ...(cloneSource ? { cloneSource } : {}),
    vertical: { ...detail.vertical, id: verticalId },
    canChangeUrgency: canChangeUrgency(ctx.auth, {
      verticalId,
      status: detail.status,
    }),
    canSelfAssign: canSelfAssign(ctx.auth, {
      verticalId,
      status: detail.status,
      recruiters: detail.recruiters,
    }),
    canAssignRecruiters: canAssignRecruiters(ctx.auth, {
      verticalId,
      status: detail.status,
    }),
    canSetTeamLead: setsTeamLead,
    ...teamLeadPriorityOf(ctx.auth, detail, tlPriorityOverride, leadPriority),
    ...(setsTeamLead && detail.teamLead ? { teamLeadApplications } : {}),
    statusActions: permittedStatusActions(ctx.auth, {
      verticalId,
      status: detail.status,
      teamLeadId: detail.teamLead?.id ?? null,
    }),
    canDelete: await canDeleteVacancy(ctx, db, detail),
    canProposeFromPool: canPropose,
    canReadRoutingGroup: addsApplicationsIn(ctx.auth, verticalId),
    needsMfa: needsMfa(ctx.auth, mfaFacts),
    ...(needsTeamLeadMfa(ctx.auth, mfaFacts)
      ? { needsTeamLeadMfa: true as const }
      : {}),
  };
}

export async function getVacancyDetail(
  ctx: RequestContext,
  rawId: string,
): Promise<VacancyDetail> {
  requirePermission(ctx.auth, 'vacancy.read');
  const id = uuidOf(rawId);
  if (!id) throw new NotFoundError();
  const view = await readVacancy(ctx, ctx.db, id);
  if (view.status !== 'CANCELLED') return view;
  const visible = vacancyEventReadWhere(ctx.auth);
  const cancelReason = isNeverOpenedCancelled(
    view.status,
    view.openedAt === null,
  )
    ? await findCancelReason(ctx.db, id, ctx.auth.userId, visible)
    : await findCancelReasonOfVacancy(ctx.db, id, visible);
  return cancelReason === null ? view : { ...view, cancelReason };
}

const CREATE_OPERATION = 'vacancy.create';

export async function consumeVacancyWriteLimit(ctx: RequestContext) {
  await consumeRateLimit(
    ctx.db,
    ctx.clock.now(),
    rateLimitSecret(),
    [
      {
        namespace: 'vacancy:write:user',
        value: ctx.auth.userId,
        limit: VACANCY_WRITE_RATE_LIMIT.perUser,
      },
    ],
    VACANCY_WRITE_RATE_LIMIT.windowSeconds,
  );
}

export async function consumeVacancyCreateLimits(ctx: RequestContext) {
  await consumeVacancyWriteLimit(ctx);
  await consumeRateLimit(
    ctx.db,
    ctx.clock.now(),
    rateLimitSecret(),
    [
      {
        namespace: 'vacancy:create:day',
        value: ctx.auth.userId,
        limit: vacancyDailyCreateLimit(appEnv()),
      },
    ],
    VACANCY_DAILY_CREATE_LIMIT.windowSeconds,
  );
}

export interface AuthoringGates {
  readonly setsTeamLead: boolean;
  readonly setsProbation: boolean;
}

export function authorizeAuthoring(
  auth: AuthContext,
  verticalId: VerticalId,
  gates: AuthoringGates,
): VacancyAuthorKind {
  if (!can(auth, 'vertical.read', { type: 'vertical', id: verticalId }))
    throw new NotFoundError();
  const kind = vacancyAuthorKind(auth, verticalId);
  if (!kind) throw new ForbiddenError();
  if (
    (gates.setsTeamLead &&
      !grantCovers(auth, 'vacancy.team_lead.set', verticalId)) ||
    (gates.setsProbation &&
      !grantCovers(auth, 'vacancy.probation_length.set', verticalId))
  )
    throw new ForbiddenError();
  return kind;
}

type EventSubject = Pick<
  EventDraft,
  'subjectType' | 'subjectId' | 'verticalId' | 'vacancyId'
>;

export async function assignAuthor(
  ctx: RequestContext,
  tx: DbExecutor,
  vacancyId: string,
  now: Date,
) {
  await insertVacancyRecruiter(tx, {
    vacancyId,
    userId: ctx.auth.userId,
    assignedBy: ctx.auth.userId,
    assignedAt: now,
  });
}

export async function appendAuthorAssigned(
  ctx: RequestContext,
  tx: DbExecutor,
  subject: EventSubject,
) {
  await appendEvent(tx, ctx, {
    ...subject,
    type: 'vacancy.recruiter_assigned',
    payload: { userId: ctx.auth.userId },
  });
}

export async function createVacancy(
  ctx: RequestContext,
  input: CreateVacancyInput,
  rawKey: string,
): Promise<VacancyDetail> {
  requirePermission(ctx.auth, 'vacancy.read');
  if (!hasAnyGrant(ctx.auth, 'vacancy.create')) throw new ForbiddenError();
  await consumeVacancyCreateLimits(ctx);
  const key = idempotencyKeySchema.parse(rawKey);
  const body = createVacancySchema.parse(input);
  const verticalId = body.verticalId as VerticalId;
  const gates: AuthoringGates = {
    setsTeamLead: !!body.teamLeadId,
    setsProbation: body.probationDays !== undefined,
  };
  authorizeAuthoring(ctx.auth, verticalId, gates);
  const teamLeadId = body.teamLeadId ?? null;

  const now = ctx.clock.now();
  const published = body.mode === 'PUBLISH';
  const vacancyId = randomUUID();
  const hash = requestHash(body);
  return ctx.db.transaction(async (tx) => {
    const claim = await claimIdempotencyKey(tx, {
      userId: ctx.auth.userId,
      operation: CREATE_OPERATION,
      key,
      requestHash: hash,
      resourceId: vacancyId,
      now,
      expiredBefore: new Date(now.getTime() - IDEMPOTENCY_TTL_MS),
    });
    if (claim.replayed) {
      if (claim.requestHash !== hash)
        throw new ConflictError('IDEMPOTENCY_KEY_REUSED');
      return readVacancy(ctx, tx, claim.resourceId);
    }
    if (!(await verticalExists(tx, verticalId))) throw new NotFoundError();
    const authors = await lockAuthors(ctx, tx, teamLeadId ? [teamLeadId] : []);
    const kind = authorizeAuthoring(authors.auth, verticalId, gates);
    if (teamLeadId && !authors.isEligibleTeamLead(teamLeadId, verticalId))
      throw new ValidationError([
        { path: 'body.teamLeadId', code: 'invalid_team_lead' },
      ]);
    if (!published) await assertDraftCapacity(tx, ctx.auth.userId);
    if (body.positionId)
      await assertPositionUsable(ctx, tx, body.positionId, verticalId);
    const status = published ? 'OPEN' : 'DRAFT';
    const recruiterInitiated = teamLeadId === null;
    const created = await insertVacancy(tx, {
      id: vacancyId,
      verticalId,
      positionId: body.positionId ?? null,
      title: body.title,
      teamLeadId,
      recruiterInitiated,
      status,
      headcount: body.headcount ?? 1,
      seniority: body.seniority ?? null,
      workFormat: body.workFormat ?? null,
      employmentType: body.employmentType ?? null,
      location: body.location ?? null,
      salaryMinMinor:
        body.salaryMinMinor == null ? null : BigInt(body.salaryMinMinor),
      salaryMaxMinor:
        body.salaryMaxMinor == null ? null : BigInt(body.salaryMaxMinor),
      salaryCurrency: body.salaryCurrency ?? null,
      priorityFlag: body.priority ?? 'NORMAL',
      probationDays: body.probationDays ?? VACANCY_PROBATION_DEFAULT,
      source: 'APP',
      descriptionDoc: body.descriptionDoc ?? null,
      requirementsDoc: body.requirementsDoc ?? null,
      openedAt: published ? now : null,
      createdBy: ctx.auth.userId,
      createdAt: now,
    });
    const assigned = kind === 'SELF_ASSIGNER';
    if (assigned) await assignAuthor(ctx, tx, vacancyId, now);
    const subject = {
      subjectType: 'vacancy',
      subjectId: vacancyId,
      verticalId: published ? verticalId : null,
      vacancyId,
    } as const;
    await appendEvent(tx, ctx, {
      ...subject,
      type: 'vacancy.created',
      payload: {
        number: created.publicNo.toString(),
        status,
        source: 'APP',
        recruiterInitiated,
      },
    });
    if (assigned) await appendAuthorAssigned(ctx, tx, subject);
    if (published)
      await writeAudit(tx, ctx, {
        action: 'vacancy.created',
        entityType: 'vacancy',
        entityId: vacancyId,
        after: {
          number: formatVacancyNumber(created.publicNo),
          status,
          title: body.title,
          verticalId,
          positionId: body.positionId,
          teamLeadId,
          recruiterInitiated,
          headcount: body.headcount ?? 1,
          priority: body.priority ?? 'NORMAL',
          source: 'APP',
        },
      });
    await emitVacancyChange(
      tx,
      ctx,
      vacancyId,
      published ? { verticalId } : { userId: ctx.auth.userId },
      published ? 'created' : 'draft_changed',
    );
    return readVacancy(ctx, tx, vacancyId);
  });
}
