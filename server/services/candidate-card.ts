import { z } from 'zod';
import {
  CANDIDATE_HISTORY_PAGE_SIZE,
  historyTypes,
  SHOWN_RESCHEDULE_OUTCOMES,
  type HistoryEventType,
} from '../../lib/candidate-history';
import { STAGE_CHANGE_VIA, UNDO_WINDOWS } from '../../lib/application-actions';
import { APPLICATION_STAGES } from '../../lib/candidate-options';
import {
  INTERVIEW_KINDS,
  INTERVIEW_RESULTS,
} from '../../lib/interview-options';
import {
  candidateCardApplicationSchema,
  type CandidateCard,
  type CandidateHistoryEvent,
  type CandidateHistoryPage,
  type CandidateHistoryQuery,
} from '../../lib/schemas/candidate-card';
import { formatVacancyNumber } from '../../lib/schemas/vacancy';
import { canActOn, hasAnyGrant, requirePermission } from '../authz/can';
import {
  candidateCardScopes,
  candidateEventReadWhere,
  declineReasonReadWhere,
  findVisibleCandidateOrThrow,
  offerFileEventReadWhere,
  seesCandidatePool,
} from '../authz/candidate-scope';
import { commentScopes } from '../authz/comment-scope';
import { STAGES } from '../authz/types';
import { addsApplicationsIn, vacancyReadWhere } from '../authz/vacancy-scope';
import { rateLimitSecret } from '../config/runtime';
import type { RequestContext } from '../context/request-context';
import type { DbExecutor } from '../db';
import { runningProbation } from '../domain/probation/period';
import { NotFoundError, ValidationError } from '../http/errors';
import { uuidOf } from '../http/params';
import { logger } from '../observability/logger';
import {
  candidateEventsQuery,
  candidateStageEventsQuery,
} from '../repositories/candidate-history';
import { stageEntries } from '../domain/pipeline/stage-entries';
import { movedVacancyData } from './shared/moved-vacancy';
import { PROBATION_FACTS } from './shared/probation-history';
import {
  candidateCardApplicationsQuery,
  type CardApplicationRow,
} from '../repositories/candidate-card-application';
import {
  findCandidateCardRow,
  type CandidateCardRow,
} from '../repositories/candidate';
import {
  openHistoryCursor,
  sealHistoryCursor,
} from '../security/candidate-cursor';
import { presentPipeline } from './candidate-card-pipeline';
import { flagClearTarget } from './shared/flag-clear-target';
import { releasedTransitionFor } from './shared/pipeline-release';
import { presentPolygraphStepper } from './polygraph-read';
import { presentOfferStepper } from './shared/offer-state';

const reachedStage = (rank: number) =>
  STAGES[Math.min(Math.max(rank, 1), 8) - 1]!;

const chainSchema = candidateCardApplicationSchema.shape.chain.unwrap();

function presentRouting(app: CardApplicationRow) {
  return {
    ...(app.chain ? { chain: chainSchema.parse(JSON.parse(app.chain)) } : {}),
    ...(app.routed && app.can.route ? { passedOn: true as const } : {}),
  };
}

export function presentApplication(
  ctx: RequestContext,
  app: CardApplicationRow,
  visibleIds: ReadonlySet<string>,
): CandidateCard['applications'][number] {
  return {
    id: app.id,
    version: app.version,
    stage: app.stage,
    canReject:
      app.canReject && releasedTransitionFor('REJECT', app.stage) !== null,
    canWithdraw:
      app.canWithdraw && releasedTransitionFor('WITHDRAW', app.stage) !== null,
    canReactivate: app.canReactivate,
    reachedStage: reachedStage(app.maxStageReached),
    stageEnteredAt: app.stageEnteredAt.toISOString(),
    closedAt: app.closedAt?.toISOString() ?? null,
    vacancy: {
      id: app.vacancy.id,
      number: formatVacancyNumber(app.vacancy.publicNo),
      title: app.vacancy.title,
    },
    owner: app.owner,
    ...presentPipeline(ctx, app),
    ...presentPolygraphStepper(ctx, app.polygraph),
    ...presentOfferStepper(ctx, app.stage, app.offerState),
    ...presentRouting(app),
    ...(app.routedFromApplicationId &&
    visibleIds.has(app.routedFromApplicationId)
      ? { routedFromApplicationId: app.routedFromApplicationId }
      : {}),
    ...(app.reactivatedFromApplicationId &&
    visibleIds.has(app.reactivatedFromApplicationId)
      ? { reactivatedFromApplicationId: app.reactivatedFromApplicationId }
      : {}),
    ...runningProbation(app.stage, app.probation, ctx.clock),
  };
}

function presentCard(
  ctx: RequestContext,
  row: CandidateCardRow & { fullName: string },
  applications: readonly CardApplicationRow[],
  canClearFormerEmployee: boolean,
  stageEvents: Awaited<ReturnType<typeof candidateStageEventsQuery>>,
): CandidateCard {
  if (row.status === null && applications.length === 0)
    throw new NotFoundError();
  const visibleIds = new Set(applications.map((app) => app.id));
  const activity =
    row.status !== null
      ? row.lastActivityAt
      : new Date(
          Math.max(...applications.map((app) => app.lastActivityAt.getTime())),
        );
  return {
    id: row.id,
    publicNo: row.publicNo.toString(),
    fullName: row.fullName,
    currentTitle: row.currentTitle,
    currentCompany: row.currentCompany,
    location: row.location,
    linkedinUrl: row.linkedinUrl,
    portfolioUrls: row.portfolioUrls,
    tags: row.tags,
    sourceChannel: row.sourceChannel,
    expectedSalary:
      row.salaryMinor !== null && row.salaryCurrency !== null
        ? {
            amountMinor: row.salaryMinor.toString(),
            currency: row.salaryCurrency,
          }
        : null,
    owner: row.owner,
    lastActivityAt: activity.toISOString(),
    version: row.version,
    photoFileId: row.photoFileId,
    ...(row.seesContacts
      ? {
          contacts: {
            email: row.email,
            phone: row.phone,
            telegram: row.telegram,
          },
        }
      : {}),
    verticalId: row.verticalId,
    canAddToVacancy: addsApplicationsIn(ctx.auth, row.verticalId),
    canSubmitToPosition:
      row.status !== null && addsApplicationsIn(ctx.auth, row.verticalId),
    canEdit: row.canEdit,
    canDelete: row.canDelete,
    canTransfer: row.canTransfer,
    canSetFormerEmployee: row.canSetFormerEmployee,
    canClearFormerEmployee,
    canMerge: row.canMerge,
    ...(row.canMerge ? { createdAt: row.createdAt.toISOString() } : {}),
    ...(row.status === null ? {} : { status: row.status }),
    ...(row.formerEmployee === null
      ? {}
      : {
          formerEmployee: row.formerEmployee,
          formerEmployeeLeftOn: row.formerEmployeeLeftOn,
        }),
    applications: applications.map((app) => ({
      ...presentApplication(ctx, app, visibleIds),
      stageEntries: stageEntries(
        { stage: app.stage, reachedStage: reachedStage(app.maxStageReached) },
        stageEvents.filter((event) => event.applicationId === app.id),
      ).map((entry) => ({
        ...entry,
        enteredAt: entry.enteredAt.toISOString(),
      })),
    })),
  };
}

export async function readCandidateCard(
  ctx: RequestContext,
  db: DbExecutor,
  id: string,
): Promise<CandidateCard> {
  const scopes = candidateCardScopes(ctx.auth);
  const [row, applications, stageEvents] = await Promise.all([
    findCandidateCardRow(db, id, scopes),
    candidateCardApplicationsQuery(db, id, scopes),
    candidateStageEventsQuery(db, id, scopes.application),
  ]);
  if (!row || row.fullName === null) throw new NotFoundError();
  const canClear =
    row.formerEmployee === true && (await mayClearFlag(ctx, db, row));
  return presentCard(
    ctx,
    { ...row, fullName: row.fullName },
    applications,
    canClear,
    stageEvents,
  );
}

async function mayClearFlag(
  ctx: RequestContext,
  db: DbExecutor,
  row: CandidateCardRow,
) {
  if (!hasAnyGrant(ctx.auth, 'candidate.bonus_flags.clear')) return false;
  return canActOn(
    ctx.auth,
    'candidate.bonus_flags.clear',
    await flagClearTarget(db, {
      id: row.id,
      verticalId: row.verticalId,
      sourcerId: row.sourcerId,
      ownerId: row.owner.id,
    }),
    [],
  );
}

export async function getCandidateCard(
  ctx: RequestContext,
  candidateId: string,
): Promise<CandidateCard> {
  requirePermission(ctx.auth, 'candidate.read');
  const id = uuidOf(candidateId);
  if (!id) throw new NotFoundError();
  return readCandidateCard(ctx, ctx.db, id);
}

const polygraphHistory = z.object({ attemptNo: z.int().positive() });
const polygraphScheduledHistory = polygraphHistory.extend({
  scheduledAt: z.iso.datetime(),
});

const offerHistory = z.object({ versionNo: z.int().positive() });
const offerTermsHistory = offerHistory.extend({
  salaryOutsideRange: z.boolean(),
});

const sourceType = z.object({
  sourceType: z.enum(['DIRECT', 'POSITION', 'ROUTED']),
});
const stageChange = z.object({
  from: z.enum(APPLICATION_STAGES),
  to: z.enum(APPLICATION_STAGES),
  reasonCode: z.string().max(60).optional(),
  via: z.enum(STAGE_CHANGE_VIA).optional(),
  onBehalf: z.boolean().optional(),
  window: z.enum(UNDO_WINDOWS).optional(),
});
const forceMove = stageChange.pick({ from: true, to: true });
const interviewKind = z.object({ kind: z.literal('SCREENING') });
const interviewScheduled = z.object({
  kind: z.enum(INTERVIEW_KINDS),
  scheduledAt: z.iso.datetime().optional(),
});
const interviewResult = z.object({
  result: z.enum(INTERVIEW_RESULTS),
  onBehalf: z.boolean(),
});
const interviewChange = z.object({
  previousAt: z.iso.datetime({ offset: true }),
  scheduledAt: z.iso.datetime({ offset: true }),
});
const rescheduleAnswer = z.object({
  outcome: z.enum(SHOWN_RESCHEDULE_OUTCOMES),
});
const noShow = z.object({ who: z.enum(['CANDIDATE', 'TL']) });
const tlAccepted = z.object({ onBehalf: z.boolean() });
const updated = z.object({
  fields: z.array(z.string().regex(/^[A-Za-z][A-Za-z0-9]{0,39}$/)).max(30),
});
const teamLeadChanged = z.object({
  from: z.uuid().nullable(),
  to: z.uuid(),
});
const vacancyChanged = z.object({
  fromVacancyId: z.uuid(),
  toVacancyId: z.uuid(),
});
const flag = z.object({ flag: z.literal('FORMER_EMPLOYEE') });
const fileKind = z.object({ kind: z.string().regex(/^[A-Z_]{1,30}$/) });

type EventRow = Awaited<ReturnType<typeof candidateEventsQuery>>[number];

function payloadData<T>(
  schema: z.ZodType<T>,
  row: EventRow,
): { data: T } | Record<string, never> {
  const parsed = schema.safeParse(row.payload);
  if (parsed.success) return { data: parsed.data };
  logger.warn(
    { eventId: row.id.toString(), type: row.type },
    'history event payload rejected',
  );
  return {};
}

const TL_REJECTIONS: readonly string[] = ['TL_DECLINE', 'TL_INTERVIEW_REJECT'];

function stageChangeData(row: EventRow) {
  const { data } = payloadData(stageChange, row);
  if (!data) return {};
  const { reasonCode, ...facts } = data;
  const hidden =
    !row.declineReasonReadable && TL_REJECTIONS.includes(data.via ?? '');
  return { data: hidden || !reasonCode ? facts : { ...facts, reasonCode } };
}

function presentEvent(
  row: EventRow,
  type: HistoryEventType,
): CandidateHistoryEvent {
  const base = {
    id: row.id.toString(),
    occurredAt: row.occurredAt.toISOString(),
    actor: row.actor,
    applicationId: row.applicationId,
  };
  switch (type) {
    case 'offer.drafted':
    case 'offer.updated':
      return {
        ...base,
        type,
        ...payloadData(
          row.offerFileReadable ? offerTermsHistory : offerHistory,
          row,
        ),
      };
    case 'offer.letter_prepared':
    case 'offer.sent':
    case 'offer.accepted':
    case 'offer.declined':
    case 'offer.expired':
    case 'offer.superseded':
      return { ...base, type, ...payloadData(offerHistory, row) };
    case 'polygraph.scheduled':
      return { ...base, type, ...payloadData(polygraphScheduledHistory, row) };
    case 'polygraph.assigned':
    case 'polygraph.rescheduled':
    case 'polygraph.no_show':
    case 'polygraph.result_recorded':
    case 'polygraph.result_returned':
    case 'polygraph.reviewed':
    case 'polygraph.retake_requested':
    case 'polygraph.cancelled':
      return { ...base, type, ...payloadData(polygraphHistory, row) };
    case 'application.created':
      return { ...base, type, ...payloadData(sourceType, row) };
    case 'application.stage_changed':
      return {
        ...base,
        type,
        ...stageChangeData(row),
        ...(row.comment ? { comment: row.comment } : {}),
      };
    case 'application.force_moved':
      return {
        ...base,
        type,
        ...payloadData(forceMove, row),
        ...(row.comment ? { comment: row.comment } : {}),
      };
    case 'probation.started':
    case 'probation.passed':
    case 'probation.failed':
    case 'probation.corrected':
    case 'probation.reopened':
      return {
        ...base,
        type,
        ...payloadData(PROBATION_FACTS[type], row),
        ...(row.reason ? { reason: row.reason } : {}),
        ...(row.comment ? { comment: row.comment } : {}),
      };
    case 'interview.scheduled':
      return { ...base, type, ...payloadData(interviewScheduled, row) };
    case 'interview.completed':
      return { ...base, type, ...payloadData(interviewKind, row) };
    case 'interview.result_recorded':
      return { ...base, type, ...payloadData(interviewResult, row) };
    case 'interview.updated': {
      const { data } = payloadData(interviewChange, row);
      return {
        ...base,
        type,
        ...(data
          ? {
              data: {
                timeChanged:
                  Date.parse(data.previousAt) !== Date.parse(data.scheduledAt),
              },
            }
          : {}),
      };
    }
    case 'interview.reschedule_answered':
      return { ...base, type, ...payloadData(rescheduleAnswer, row) };
    case 'interview.no_show':
      return { ...base, type, ...payloadData(noShow, row) };
    case 'application.tl_accepted':
      return { ...base, type, ...payloadData(tlAccepted, row) };
    case 'application.team_lead_changed':
      return {
        ...base,
        type,
        ...(payloadData(teamLeadChanged, row).data
          ? { data: { from: row.teamLeadFrom, to: row.teamLeadTo } }
          : {}),
      };
    case 'application.vacancy_changed':
      return {
        ...base,
        type,
        ...(payloadData(vacancyChanged, row).data
          ? { data: movedVacancyData(row) }
          : {}),
      };
    case 'candidate.updated':
      return { ...base, type, ...payloadData(updated, row) };
    case 'candidate.flag_set':
    case 'candidate.flag_cleared':
      return { ...base, type, ...payloadData(flag, row) };
    case 'candidate.file_uploaded':
    case 'candidate.file_removed':
      return { ...base, type, ...payloadData(fileKind, row) };
    case 'candidate.created':
    case 'candidate.merged':
    case 'candidate.vertical_transferred':
    case 'candidate.deleted':
    case 'candidate.photo_set':
    case 'candidate.photo_removed':
    case 'application.owner_reassigned':
    case 'application.handed_over':
    case 'application.handover_revoked':
    case 'application.reactivated':
    case 'interview.reschedule_requested':
    case 'interview.reschedule_escalated':
    case 'comment.added':
      return { ...base, type };
    default: {
      const unreachable: never = type;
      throw new Error(`Unhandled history event ${String(unreachable)}`);
    }
  }
}

const isHistoryType = (
  value: string,
  allowed: readonly HistoryEventType[],
): value is HistoryEventType => (allowed as readonly string[]).includes(value);

export async function getCandidateHistory(
  ctx: RequestContext,
  candidateId: string,
  { filter, cursor: cursorText }: CandidateHistoryQuery,
): Promise<CandidateHistoryPage> {
  requirePermission(ctx.auth, 'candidate.read');
  const id = uuidOf(candidateId);
  if (!id) throw new NotFoundError();
  const visible = await findVisibleCandidateOrThrow(ctx.auth, ctx.db, id);
  const secret = rateLimitSecret();
  const context = `${visible.id}:${filter}`;
  const cursor = cursorText
    ? openHistoryCursor(cursorText, context, secret)
    : null;
  if (cursorText && !cursor)
    throw new ValidationError([{ path: 'query.cursor', code: 'custom' }]);
  const types = historyTypes(filter, seesCandidatePool(ctx.auth, visible));
  const rows = await candidateEventsQuery(ctx.db, {
    scope: candidateEventReadWhere(
      ctx.auth,
      visible,
      commentScopes(ctx.auth).event,
    ),
    types,
    vacancyReadable: vacancyReadWhere(ctx.auth),
    declineReasonReadable: declineReasonReadWhere(ctx.auth),
    offerFileReadable: offerFileEventReadWhere(ctx.auth),
    cursor,
    limit: CANDIDATE_HISTORY_PAGE_SIZE + 1,
  });
  const page = rows.slice(0, CANDIDATE_HISTORY_PAGE_SIZE);
  const last = page.at(-1);
  return {
    items: page.map((row) => {
      if (!isHistoryType(row.type, types))
        throw new Error('History row outside the requested types');
      return presentEvent(row, row.type);
    }),
    nextCursor:
      rows.length > CANDIDATE_HISTORY_PAGE_SIZE && last
        ? sealHistoryCursor(
            { occurredAt: last.occurredAt, eventId: last.id },
            context,
            secret,
          )
        : null,
  };
}
