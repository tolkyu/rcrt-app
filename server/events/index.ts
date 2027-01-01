import { z } from 'zod';
import { CLOSED_RESCHEDULE_OUTCOMES } from '../../lib/candidate-history';
import {
  APPLICATION_STAGES,
  CANDIDATE_EDIT_FIELDS,
  CANDIDATE_SOURCE_CHANNELS,
} from '../../lib/candidate-options';
import { isForcePair } from '../../lib/force-move';
import {
  INTERVIEW_KINDS,
  INTERVIEW_RESULTS,
} from '../../lib/interview-options';
import {
  OFFER_PROBATION_DAYS_MAX,
  OFFER_PROBATION_DAYS_MIN,
} from '../../lib/offer-options';
import { USER_PROFILE_FIELDS } from '../../lib/user-constants';
import {
  VACANCY_PRIORITIES,
  VACANCY_STATUSES,
} from '../../lib/vacancy-filters';
import type { WriteContext } from '../context/request-context';
import type {
  CandidateChangeKind,
  VacancyChangeKind,
} from '../../lib/realtime-events';
import type { DbExecutor } from '../db';
import { changeFeed, entityEvent, entityEventPii } from '../db/schema';
import { isStageMove } from '../domain/pipeline/stage-moves';
import { assertBonusEnvelope, BONUS_EVENT_PAYLOADS } from './bonus';
import { validateVacancyHistoryWrite } from './vacancy-history';

const id = z.uuid();
const roleRef = z
  .object({
    role: z.string().regex(/^(?:[A-Z_]+|custom:[a-z0-9_]+)$/),
    verticalId: id.nullable(),
  })
  .strict();
const priority = z.number().int().min(0).nullable();
const priorityOverride = z.number().int().min(0).max(99).nullable();
const settingField = z.enum([
  'offerValidityDays',
  'routingRejectionCooldownDays',
  'sourcingOwnershipWindowDays',
  'retentionRejectedMonths',
]);
const empty = z.object({}).strict();
const addressed = { recipientUserIds: z.array(id).min(1).max(500).optional() };
const addressedOnly = z.object(addressed).strict();
const vacancyStatus = z.enum(VACANCY_STATUSES);
const vacancyPriority = z.enum(VACANCY_PRIORITIES);
export const VACANCY_EDIT_FIELDS = [
  'title',
  'positionId',
  'teamLeadId',
  'headcount',
  'seniority',
  'workFormat',
  'employmentType',
  'location',
  'salary',
  'priority',
  'probationDays',
  'descriptionDoc',
  'requirementsDoc',
] as const;

export const USER_SUBJECT = 'app_user';

export const SCREENING_DATA_EVENT_TYPES = [
  'interview.completed',
  'application.screening_carried',
] as const;

export const ROUTING_MODES = ['AUTO', 'MANUAL'] as const;

export const STAGE_CHANGE_VIA = [
  'START_SCREENING',
  'SUBMIT_TO_TL',
  'TL_DECLINE',
  'MOVE_BACK',
  'UNDO_REJECT',
  'SCHEDULE_TL_INTERVIEW',
  'TL_INTERVIEW_PASS',
  'TL_INTERVIEW_REJECT',
  'POLYGRAPH_REVIEW',
  'CONFIRM_FIRST_DAY',
  'FIRST_DAY_NO_SHOW',
  'PROBATION_PASS',
  'PROBATION_FAIL',
  'PROBATION_UNDO',
] as const;

const screeningInterview = z
  .object({ kind: z.literal('SCREENING'), interviewId: id })
  .strict();

const instant = z.iso.datetime();
const interviewRef = z.object({ interviewId: id });
const rescheduleRef = interviewRef.extend({ requestId: id });
const attemptRef = z.object({
  polygraphId: id,
  attemptNo: z.int().positive(),
});
const addressedAttempt = attemptRef.extend(addressed).strict();
const POLYGRAPH_EVENT_PAYLOADS = {
  'polygraph.assigned': attemptRef
    .extend({ hrUserId: id, ...addressed })
    .strict(),
  'polygraph.scheduled': attemptRef
    .extend({ scheduledAt: instant, ...addressed })
    .strict(),
  'polygraph.rescheduled': attemptRef
    .extend({ scheduledAt: instant, previousAt: instant, ...addressed })
    .strict(),
  'polygraph.no_show': addressedAttempt,
  'polygraph.result_recorded': addressedAttempt,
  'polygraph.result_returned': addressedAttempt,
  'polygraph.reviewed': addressedAttempt,
  'polygraph.retake_requested': addressedAttempt,
  'polygraph.cancelled': attemptRef.strict(),
} as const satisfies Record<string, z.ZodType<Record<string, unknown>>>;

const offerRef = z.object({ offerId: id, versionNo: z.int().positive() });
const offerTerms = offerRef
  .extend({ salaryOutsideRange: z.boolean() })
  .strict();
const addressedOffer = offerRef.extend(addressed).strict();
const OFFER_EVENT_PAYLOADS = {
  'offer.drafted': offerTerms.extend(addressed).strict(),
  'offer.updated': offerTerms,
  'offer.letter_prepared': offerRef.strict(),
  'offer.sent': addressedOffer,
  'offer.accepted': addressedOffer,
  'offer.declined': addressedOffer,
  'offer.expired': addressedOffer,
  'offer.superseded': addressedOffer,
} as const satisfies Record<string, z.ZodType<Record<string, unknown>>>;

const reasonCode = z
  .string()
  .regex(/^[A-Z][A-Z0-9_]*$/)
  .max(60);

const date = z.iso.date();
const probationRef = z.object({ probationId: id, ...addressed });
const probationClosed = probationRef.extend({
  startDate: date,
  actualEndDate: date,
  plannedEndDate: date,
  ownerId: id,
});
const PROBATION_EVENT_PAYLOADS = {
  'probation.started': probationRef
    .extend({
      offerId: id.nullable().optional(),
      offerVersionNo: z.int().positive().nullable().optional(),
      startDate: date,
      days: z.int().min(OFFER_PROBATION_DAYS_MIN).max(OFFER_PROBATION_DAYS_MAX),
      plannedEndDate: date,
      ownerId: id,
      sourcerId: id,
    })
    .strict(),
  'probation.passed': probationClosed
    .extend({ early: z.boolean(), override: z.boolean() })
    .strict(),
  'probation.failed': probationClosed
    .extend({ reasonCode, daysWorked: z.int().positive() })
    .strict(),
  'probation.corrected': probationRef
    .extend({
      previousStartDate: date,
      startDate: date,
      previousPlannedEndDate: date,
      plannedEndDate: date,
    })
    .strict(),
  'probation.reopened': probationRef
    .extend({
      previousStatus: z.enum(['PASSED', 'FAILED']),
      previousActualEndDate: date,
    })
    .strict(),
} as const satisfies Record<string, z.ZodType<Record<string, unknown>>>;

const PIPELINE_EVENT_PAYLOADS = {
  'interview.scheduled': z.union([
    screeningInterview,
    z
      .object({
        kind: z.literal('TL_INTERVIEW'),
        interviewId: id,
        scheduledAt: instant,
        ...addressed,
      })
      .strict(),
  ]),
  'interview.updated': interviewRef
    .extend({
      kind: z.enum(INTERVIEW_KINDS),
      previousAt: instant,
      scheduledAt: instant,
      linkChanged: z.boolean(),
      durationMinutes: z.number().int().positive().nullable(),
      ...addressed,
    })
    .strict(),
  'interview.result_recorded': interviewRef
    .extend({ result: z.enum(INTERVIEW_RESULTS), onBehalf: z.boolean() })
    .strict(),
  'interview.reschedule_requested': rescheduleRef
    .extend({ slots: z.array(instant).min(1).max(3) })
    .strict(),
  'interview.reschedule_answered': rescheduleRef
    .extend({
      outcome: z.enum([
        'CONFIRMED',
        'COUNTERED',
        ...CLOSED_RESCHEDULE_OUTCOMES,
      ]),
    })
    .strict(),
  'interview.reschedule_escalated': rescheduleRef
    .extend({ recipientUserIds: z.array(id).max(500) })
    .strict(),
  'interview.no_show': interviewRef
    .extend({ who: z.enum(['CANDIDATE', 'TL']) })
    .strict(),
  'interview.completed': screeningInterview,
  'application.tl_accepted': z
    .object({ onBehalf: z.boolean(), ...addressed })
    .strict(),
  'application.handed_over': addressedOnly,
  'application.handover_revoked': addressedOnly,
  'application.routed': z
    .object({
      fromTeamLeadId: id,
      toTeamLeadId: id,
      mode: z.enum(ROUTING_MODES),
      ...addressed,
    })
    .strict(),
  'application.screening_carried': empty,
  'application.reactivated': z
    .object({ side: z.enum(['FROM', 'TO']) })
    .strict(),
} as const satisfies Record<string, z.ZodType<Record<string, unknown>>>;

export const EVENT_PAYLOADS = {
  'user.invited': z
    .object({ inviteId: id, roles: z.array(roleRef).min(1) })
    .strict(),
  'user.invite_resent': z.object({ inviteId: id }).strict(),
  'user.invite_revoked': z
    .object({
      inviteId: id,
      reason: z.literal('INVITE_RIGHT_ENDED').optional(),
    })
    .strict(),
  'user.invite_right_granted': empty,
  'user.invite_right_removed': empty,
  'user.reinvited': z
    .object({ inviteId: id, roles: z.array(roleRef).min(1) })
    .strict(),
  'user.email_changed': z
    .object({
      inviteId: id,
      revokedInviteId: id.nullable(),
      roles: z.array(roleRef).min(1),
    })
    .strict(),
  'user.invite_accepted': z.object({ inviteId: id }).strict(),
  'user.activated': empty,
  'user.deactivated': empty,
  'user.reactivated': z.object({ restoredRoles: z.array(roleRef) }).strict(),
  'user.profile_updated': z
    .object({
      fields: z.array(z.enum(USER_PROFILE_FIELDS)).min(1),
    })
    .strict(),
  'user.role_assigned': roleRef,
  'user.role_removed': roleRef,
  'user.mfa_enrolled': empty,
  'user.mfa_reset': empty,
  'vertical.created': empty,
  'vertical.renamed': empty,
  'vertical.tl_priority_changed': z
    .object({ userId: id, old: priority, new: priority })
    .strict(),
  'vacancy.created': z
    .object({
      number: z.string().regex(/^[1-9]\d{0,18}$/),
      status: z.enum(['DRAFT', 'OPEN']),
      source: z.enum(['APP', 'TELEGRAM_BOT']),
      recruiterInitiated: z.boolean(),
      recipientUserIds: z.array(id).max(500).optional(),
    })
    .strict(),
  'vacancy.cloned': z.object({ sourceVacancyId: id }).strict(),
  'vacancy.priority_override_changed': z
    .object({ from: priorityOverride, to: priorityOverride })
    .strict()
    .refine((value) => value.from !== value.to),
  'vertical.auto_routing_changed': z.object({ enabled: z.boolean() }).strict(),
  'vacancy.recruiter_assigned': z
    .object({
      userId: id,
      by: id.optional(),
      method: z.enum(['SELF', 'MANAGER']).optional(),
    })
    .strict(),
  'vacancy.recruiter_unassigned': z.object({ userId: id, by: id }).strict(),
  'vacancy.team_lead_changed': z
    .object({ from: id, to: id.nullable(), by: id, ...addressed })
    .strict(),
  'application.vacancy_changed': z
    .object({ fromVacancyId: id, toVacancyId: id })
    .strict()
    .refine((value) => value.fromVacancyId !== value.toVacancyId),
  'application.team_lead_changed': z
    .object({ from: id.nullable(), to: id, by: id })
    .strict(),
  'vacancy.team_lead_assigned': z
    .object({ teamLeadId: id, by: id, ...addressed })
    .strict(),
  'vacancy.updated': z
    .object({ fields: z.array(z.enum(VACANCY_EDIT_FIELDS)).min(1) })
    .strict(),
  'vacancy.status_changed': z
    .object({ from: vacancyStatus, to: vacancyStatus, ...addressed })
    .strict(),
  'vacancy.urgency_changed': z
    .object({ from: vacancyPriority, to: vacancyPriority })
    .strict()
    .refine((value) => value.from !== value.to),
  'candidate.created': z
    .object({
      verticalId: id,
      sourceChannel: z.enum(CANDIDATE_SOURCE_CHANNELS).nullable(),
      sourcerId: id,
    })
    .strict(),
  'candidate.file_uploaded': z
    .object({ kind: z.enum(['CV', 'ATTACHMENT']), version: z.int().positive() })
    .strict(),
  'candidate.file_removed': z
    .object({ kind: z.literal('ATTACHMENT'), version: z.int().positive() })
    .strict(),
  'candidate.photo_set': empty,
  'candidate.photo_removed': empty,
  'application.created': z
    .object({
      vacancyId: id,
      sourceType: z.enum(['DIRECT', 'POSITION', 'ROUTED']),
      ownerId: id,
    })
    .strict(),
  'application.stage_changed': z
    .object({
      from: z.enum(APPLICATION_STAGES),
      to: z.enum(APPLICATION_STAGES),
      reasonCode: reasonCode.optional(),
      via: z.enum(STAGE_CHANGE_VIA).optional(),
      teamLeadId: id.optional(),
      onBehalf: z.boolean().optional(),
      window: z.enum(['5S', '7D']).optional(),
      ...addressed,
    })
    .strict()
    .refine((value) => value.from !== value.to),
  'application.force_moved': z
    .object({
      from: z.enum(APPLICATION_STAGES),
      to: z.enum(APPLICATION_STAGES),
      ...addressed,
    })
    .strict()
    .refine((value) => isForcePair(value.from, value.to)),
  'application.owner_reassigned': z
    .object({ from: id, to: id })
    .strict()
    .refine((value) => value.from !== value.to),
  'candidate.updated': z
    .object({ fields: z.array(z.enum(CANDIDATE_EDIT_FIELDS)).min(1) })
    .strict(),
  'candidate.flag_set': z
    .object({ flag: z.literal('FORMER_EMPLOYEE') })
    .strict(),
  'candidate.flag_cleared': z
    .object({ flag: z.literal('FORMER_EMPLOYEE') })
    .strict(),
  'candidate.merged': z.union([
    z.object({ mergedCandidateId: id }).strict(),
    z.object({ intoCandidateId: id }).strict(),
  ]),
  'candidate.vertical_transferred': z
    .object({ fromVerticalId: id, toVerticalId: id, newOwnerId: id })
    .strict()
    .refine((value) => value.fromVerticalId !== value.toVerticalId),
  'candidate.deleted': empty,
  'vacancy.deleted': empty,
  'position.created': empty,
  'position.renamed': empty,
  'position.deactivated': empty,
  'position.reactivated': empty,
  ...PIPELINE_EVENT_PAYLOADS,
  ...POLYGRAPH_EVENT_PAYLOADS,
  ...OFFER_EVENT_PAYLOADS,
  ...PROBATION_EVENT_PAYLOADS,
  ...BONUS_EVENT_PAYLOADS,
  'comment.added': z.object({ commentId: id, ...addressed }).strict(),
  'comment.edited': z.object({ commentId: id, ...addressed }).strict(),
  'comment.deleted': z.object({ commentId: id }).strict(),
  'settings.updated': z
    .object({
      changes: z
        .array(
          z
            .object({
              field: settingField,
              old: z.number().int().nullable(),
              new: z.number().int().nullable(),
            })
            .strict(),
        )
        .min(1),
    })
    .strict(),
} as const satisfies Record<string, z.ZodType<Record<string, unknown>>>;

export type EventType = keyof typeof EVENT_PAYLOADS;
export const EVENT_TYPES = Object.keys(EVENT_PAYLOADS) as EventType[];

const json = z.json();
const commentPii = z.strictObject({ comment: z.string().min(1) });

const envelopeSchema = z
  .object({
    type: z.enum(EVENT_TYPES as [EventType, ...EventType[]]),
    subjectType: z.string().regex(/^[a-z_]+$/),
    subjectId: z.string().min(1),
    verticalId: id.nullable().default(null),
    vacancyId: id.nullable().default(null),
    candidateId: id.nullable().default(null),
    applicationId: id.nullable().default(null),
    payload: z.unknown(),
    pii: z.record(z.string(), json).nullable().default(null),
    sensitivity: z
      .enum(['GENERAL', 'SALARY', 'POLYGRAPH', 'BONUS'])
      .default('GENERAL'),
    forced: z.boolean().default(false),
  })
  .strict();

export type EventDraft<T extends EventType = EventType> = Omit<
  z.input<typeof envelopeSchema>,
  'type' | 'payload'
> & {
  readonly type: T;
  readonly payload: z.input<(typeof EVENT_PAYLOADS)[T]>;
};

const stageChangeWrite = EVENT_PAYLOADS['application.stage_changed'].refine(
  ({ from, to }) => isStageMove(from, to),
  { path: ['to'], message: 'stage move not allowed' },
);

function prepareEvent<T extends EventType>(
  ctx: WriteContext,
  draft: EventDraft<T>,
) {
  const data = envelopeSchema.parse(draft);
  assertBonusEnvelope(data);
  if (data.type in POLYGRAPH_EVENT_PAYLOADS) {
    const allowedPii =
      data.pii === null ||
      (data.type === 'polygraph.retake_requested' &&
        commentPii.safeParse(data.pii).success);
    if (!allowedPii || data.sensitivity !== 'GENERAL')
      throw new Error(`${data.type} holds no PII and is GENERAL`);
  }
  if (
    data.type in OFFER_EVENT_PAYLOADS &&
    (data.pii !== null || data.sensitivity !== 'GENERAL')
  )
    throw new Error(`${data.type} holds no PII and is GENERAL`);
  if (
    data.type in PROBATION_EVENT_PAYLOADS &&
    ((data.pii !== null && !commentPii.safeParse(data.pii).success) ||
      data.sensitivity !== 'GENERAL')
  )
    throw new Error(`${data.type} holds only a comment and is GENERAL`);
  if (
    data.type === 'application.force_moved' &&
    (!data.forced ||
      !commentPii.safeParse(data.pii).success ||
      data.sensitivity !== 'GENERAL')
  )
    throw new Error(`${data.type} is forced, holds a comment and is GENERAL`);
  const schema =
    data.type === 'application.stage_changed'
      ? stageChangeWrite
      : EVENT_PAYLOADS[data.type];
  const payload = schema.parse(data.payload);
  const pii =
    data.type === 'vacancy.updated' && data.pii !== null
      ? validateVacancyHistoryWrite({ ...data, payload })
      : data.pii;
  const actorId = ctx.auth?.userId ?? null;
  return {
    row: {
      occurredAt: ctx.clock.now(),
      actorId,
      actorKind:
        actorId === null ? 'SYSTEM' : data.forced ? 'ADMIN_FORCE' : 'USER',
      type: data.type,
      verticalId: data.verticalId,
      vacancyId: data.vacancyId,
      candidateId: data.candidateId,
      applicationId: data.applicationId,
      subjectType: data.subjectType,
      subjectId: data.subjectId,
      payload: { v: 1, ...payload },
      sensitivity: data.sensitivity,
      requestId: ctx.requestId,
    } satisfies typeof entityEvent.$inferInsert,
    pii,
  };
}

export async function appendEvents<T extends EventType>(
  tx: DbExecutor,
  ctx: WriteContext,
  drafts: readonly EventDraft<T>[],
): Promise<bigint[]> {
  if (drafts.length === 0) return [];
  const data = drafts.map((draft) => prepareEvent(ctx, draft));
  const keyOf = (row: {
    type: string;
    subjectType: string;
    subjectId: string;
  }) => `${row.type}:${row.subjectType}:${row.subjectId}`;
  const keys = data.map(({ row }) => keyOf(row));
  if (new Set(keys).size !== keys.length)
    throw new Error('Batch events require distinct type and subject pairs');
  const rows = await tx
    .insert(entityEvent)
    .values(data.map(({ row }) => row))
    .returning({
      id: entityEvent.id,
      type: entityEvent.type,
      subjectType: entityEvent.subjectType,
      subjectId: entityEvent.subjectId,
    });
  const ids = new Map(rows.map((row) => [keyOf(row), row.id]));
  const privateRows = data.flatMap(({ row, pii }) =>
    pii && Object.keys(pii).length > 0
      ? [{ eventId: ids.get(keyOf(row))!, data: pii }]
      : [],
  );
  if (privateRows.length > 0)
    await tx.insert(entityEventPii).values(privateRows);
  return keys.map((key) => ids.get(key)!);
}

export async function appendEvent<T extends EventType>(
  tx: DbExecutor,
  ctx: WriteContext,
  draft: EventDraft<T>,
): Promise<bigint> {
  const { row, pii } = prepareEvent(ctx, draft);
  const [saved] = await tx
    .insert(entityEvent)
    .values(row)
    .returning({ id: entityEvent.id });
  const eventId = saved!.id;
  if (pii && Object.keys(pii).length > 0)
    await tx.insert(entityEventPii).values({ eventId, data: pii });
  return eventId;
}

const changeSchema = z
  .object({
    entityType: z.string().regex(/^[a-z_]+$/),
    entityId: z.uuid(),
    kind: z.string().regex(/^[a-z_]+$/),
    topic: z.union([
      z.object({ verticalId: z.uuid() }).strict(),
      z.object({ userId: z.uuid() }).strict(),
    ]),
  })
  .strict();
export type ChangeDraft = z.input<typeof changeSchema>;

export async function emitChanges(
  tx: DbExecutor,
  ctx: WriteContext,
  drafts: readonly ChangeDraft[],
): Promise<void> {
  if (drafts.length === 0) return;
  await tx.insert(changeFeed).values(
    drafts.map((draft) => {
      const data = changeSchema.parse(draft);
      return {
        entityType: data.entityType,
        entityId: data.entityId,
        kind: data.kind,
        verticalId: 'verticalId' in data.topic ? data.topic.verticalId : null,
        userId: 'userId' in data.topic ? data.topic.userId : null,
        mutationId: ctx.mutationId,
      };
    }),
  );
}

export const emitChange = (
  tx: DbExecutor,
  ctx: WriteContext,
  draft: ChangeDraft,
): Promise<void> => emitChanges(tx, ctx, [draft]);

export const emitCandidateChange = (
  tx: DbExecutor,
  ctx: WriteContext,
  candidateId: string,
  verticalId: string,
  kind: CandidateChangeKind,
): Promise<void> =>
  emitChange(tx, ctx, {
    entityType: 'candidate',
    entityId: candidateId,
    kind,
    topic: { verticalId },
  });

export const emitVacancyChange = (
  tx: DbExecutor,
  ctx: WriteContext,
  vacancyId: string,
  topic: ChangeDraft['topic'],
  kind: VacancyChangeKind,
): Promise<void> =>
  emitChange(tx, ctx, {
    entityType: 'vacancy',
    entityId: vacancyId,
    kind,
    topic,
  });
