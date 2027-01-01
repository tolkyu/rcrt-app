import { z } from 'zod';
import {
  BONUS_CHANGE_MODES,
  BONUS_PART_KINDS,
  BONUS_SCHEMES,
  BONUS_TARGETS,
  isBonusAmount,
} from '../../lib/bonus-options';
import { multilineReason } from '../../lib/schemas/reason';

const id = z.uuid();
const recipientIds = z.array(id).min(1).max(500);
const addressed = { recipientUserIds: recipientIds.optional() };
const amount = z.string().refine(isBonusAmount);
const partAmount = z.string().regex(/^[1-9]\d{0,8}$/);
const scheme = z.enum(BONUS_SCHEMES);
const positionTerms = z
  .object({ amountMinor: amount.nullable(), scheme: scheme.nullable() })
  .strict();
const vacancyTerms = z
  .object({ override: z.boolean(), amountMinor: amount.nullable() })
  .strict()
  .refine((value) => value.override || value.amountMinor === null);
const changeRef = z.object({
  changeId: id,
  targetType: z.enum(BONUS_TARGETS),
  targetId: id,
  ...addressed,
});
const decidedChange = changeRef.strict();
const part = z.object({
  partId: id,
  kind: z.enum(BONUS_PART_KINDS),
  amountMinor: partAmount,
});
const addressedPart = part.extend({ recipientUserIds: recipientIds });
const payoutPart = addressedPart
  .extend({ payoutMonth: z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/) })
  .strict();

export const BONUS_EVENT_PAYLOADS = {
  'position.bonus_changed': z
    .object({
      changeId: id,
      from: positionTerms,
      to: positionTerms,
      supersededChangeId: id.optional(),
      ...addressed,
    })
    .strict(),
  'vacancy.bonus_changed': z
    .object({
      changeId: id,
      from: vacancyTerms,
      to: vacancyTerms,
      supersededChangeId: id.optional(),
      ...addressed,
    })
    .strict(),
  'bonus.change_requested': changeRef
    .extend({
      mode: z.enum(BONUS_CHANGE_MODES),
      amountMinor: amount.nullable(),
    })
    .strict()
    .refine((value) => (value.mode === 'SET') === (value.amountMinor !== null))
    .refine(
      (value) => value.mode !== 'INHERIT' || value.targetType === 'VACANCY',
    ),
  'bonus.change_approved': decidedChange,
  'bonus.change_declined': decidedChange,
  'bonus.change_withdrawn': decidedChange,
  'bonus.parts_created': z
    .object({
      parts: z
        .array(part.extend({ expectedOn: z.iso.date() }).strict())
        .min(1)
        .max(BONUS_PART_KINDS.length),
      recipientUserIds: recipientIds,
    })
    .strict(),
  'bonus.earned': addressedPart.extend({ earnedOn: z.iso.date() }).strict(),
  'bonus.cancelled': addressedPart.strict(),
  'bonus.restored': addressedPart.strict(),
  'bonus.paid': payoutPart,
  'bonus.payment_undone': payoutPart,
  'bonus.launch_applied': z
    .object({ applicationCount: z.int().nonnegative() })
    .strict(),
} as const satisfies Record<string, z.ZodType<Record<string, unknown>>>;

const reasonPii = z.strictObject({ reason: multilineReason(500) });

const REASONED_TYPES: ReadonlySet<string> = new Set<
  keyof typeof BONUS_EVENT_PAYLOADS
>([
  'position.bonus_changed',
  'bonus.change_requested',
  'bonus.change_declined',
  'bonus.payment_undone',
]);

export function assertBonusEnvelope(event: {
  readonly type: string;
  readonly sensitivity: string;
  readonly pii: unknown;
}): void {
  if (!Object.hasOwn(BONUS_EVENT_PAYLOADS, event.type)) return;
  if (event.sensitivity !== 'BONUS') throw new Error(`${event.type} is BONUS`);
  const reasoned = reasonPii.safeParse(event.pii).success;
  const validPii =
    event.type === 'vacancy.bonus_changed'
      ? reasoned || event.pii === null
      : REASONED_TYPES.has(event.type)
        ? reasoned
        : event.pii === null;
  if (!validPii)
    throw new Error(`${event.type} holds only a reason, where one is required`);
}
