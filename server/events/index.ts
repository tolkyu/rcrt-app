import { z } from 'zod';
import { CANDIDATE_SOURCE_CHANNELS } from '../../lib/candidate-options';
import { USER_PROFILE_FIELDS } from '../../lib/user-constants';
import {
  VACANCY_PRIORITIES,
  VACANCY_STATUSES,
} from '../../lib/vacancy-filters';
import type { WriteContext } from '../context/request-context';
import type { DbExecutor } from '../db';
import { changeFeed, entityEvent, entityEventPii } from '../db/schema';
import { validateVacancyHistoryWrite } from './vacancy-history';

const id = z.uuid();
const roleRef = z
  .object({
    role: z.string().regex(/^(?:[A-Z_]+|custom:[a-z0-9_]+)$/),
    verticalId: id.nullable(),
  })
  .strict();
const priority = z.number().int().min(0).nullable();
const settingField = z.enum([
  'offerValidityDays',
  'routingRejectionCooldownDays',
  'sourcingOwnershipWindowDays',
  'retentionRejectedMonths',
]);
const empty = z.object({}).strict();
const vacancyStatus = z.enum(VACANCY_STATUSES);
const vacancyPriority = z.enum(VACANCY_PRIORITIES);
/** Field names of a vacancy edit; values never enter an event (SEC-CORE-07). */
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

/** Subject type of every user event; the user timeline is keyed on it (HIST-03). */
export const USER_SUBJECT = 'app_user';

/**
 * Allowlisted payload per event type (ADR-003, SEC-CORE-07): ids, enums, numbers only, unknown keys
 * rejected. Names, emails and free text go to `pii` (entity_event_pii, purgeable). An event type is
 * writable only once its schema is defined here; later phases add theirs with their first writer.
 */
export const EVENT_PAYLOADS = {
  'user.invited': z
    .object({ inviteId: id, roles: z.array(roleRef).min(1) })
    .strict(),
  'user.invite_resent': z.object({ inviteId: id }).strict(),
  'user.invite_revoked': z.object({ inviteId: id }).strict(),
  'user.reinvited': z
    .object({ inviteId: id, roles: z.array(roleRef).min(1) })
    .strict(),
  /** Old/new address only in the PII side row (D18); `revokedInviteId` is null when the user was «Відкликано». */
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
  /** `number` is the public number as decimal digits; the title lives only in the audit row (SEC-CORE-07). */
  'vacancy.created': z
    .object({
      number: z.string().regex(/^[1-9]\d{0,18}$/),
      status: z.enum(['DRAFT', 'OPEN']),
      source: z.enum(['APP', 'TELEGRAM_BOT']),
      recruiterInitiated: z.boolean(),
      recipientUserIds: z.array(id).max(500).optional(),
    })
    .strict(),
  /** `by` and `method` are optional only because the creation event and rows written before V3 carry `{userId}` alone; every V3 write sets both. */
  'vacancy.recruiter_assigned': z
    .object({
      userId: id,
      by: id.optional(),
      method: z.enum(['SELF', 'MANAGER']).optional(),
    })
    .strict(),
  'vacancy.recruiter_unassigned': z.object({ userId: id, by: id }).strict(),
  'vacancy.team_lead_assigned': z.object({ teamLeadId: id, by: id }).strict(),
  'vacancy.updated': z
    .object({ fields: z.array(z.enum(VACANCY_EDIT_FIELDS)).min(1) })
    .strict(),
  /** The cancellation reason is free text and travels only in the PII side row. */
  'vacancy.status_changed': z
    .object({ from: vacancyStatus, to: vacancyStatus })
    .strict(),
  /** Enum values only; the timeline shows «Звичайна → Термінова» (the flag, not the Team Lead priority). */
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
  'vacancy.deleted': empty,
  'position.created': empty,
  'position.renamed': empty,
  'position.deactivated': empty,
  'position.reactivated': empty,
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

/** Appends a timeline event (and its purgeable PII side row) in the caller's transaction (HIST-01/03). */
export async function appendEvent<T extends EventType>(
  tx: DbExecutor,
  ctx: WriteContext,
  draft: EventDraft<T>,
): Promise<bigint> {
  const data = envelopeSchema.parse(draft);
  const payload = EVENT_PAYLOADS[data.type].parse(data.payload);
  const pii =
    data.type === 'vacancy.updated' && data.pii !== null
      ? validateVacancyHistoryWrite({ ...data, payload })
      : data.pii;
  const actorId = ctx.auth?.userId ?? null;
  const [row] = await tx
    .insert(entityEvent)
    .values({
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
    })
    .returning({ id: entityEvent.id });
  const eventId = row!.id;
  if (pii && Object.keys(pii).length > 0) {
    await tx.insert(entityEventPii).values({ eventId, data: pii });
  }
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

/** Realtime invalidation row: opaque ids and the client mutation id only, never the actor (DG-11). */
export async function emitChange(
  tx: DbExecutor,
  ctx: WriteContext,
  draft: ChangeDraft,
): Promise<void> {
  const data = changeSchema.parse(draft);
  await tx.insert(changeFeed).values({
    entityType: data.entityType,
    entityId: data.entityId,
    kind: data.kind,
    verticalId: 'verticalId' in data.topic ? data.topic.verticalId : null,
    userId: 'userId' in data.topic ? data.topic.userId : null,
    mutationId: ctx.mutationId,
  });
}
