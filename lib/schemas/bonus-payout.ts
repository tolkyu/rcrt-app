import { z } from 'zod';
import { multilineReason } from './reason';
import { uuid } from './uuid';

const partIds = z
  .array(uuid)
  .min(1)
  .max(200)
  .refine((ids) => new Set(ids).size === ids.length, 'duplicate_parts')
  .overwrite((ids) => [...ids].sort());
const month = z.string().regex(/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/);

export const markBonusPaidSchema = z.strictObject({
  partIds,
  payoutMonth: month.optional(),
});
export const undoBonusPaidSchema = z.strictObject({
  partIds,
  reason: multilineReason(500),
});
export type MarkBonusPaidInput = z.input<typeof markBonusPaidSchema>;
export type UndoBonusPaidInput = z.input<typeof undoBonusPaidSchema>;

export const bonusPayoutResultSchema = z
  .strictObject({
    items: z.array(
      z.strictObject({
        id: z.uuid(),
        state: z.enum(['PAID', 'EARNED']),
        amountMinor: z.string().regex(/^[1-9]\d*$/),
        earnedOn: z.iso.date(),
        payoutMonth: month.nullable(),
        paidAt: z.iso.datetime().nullable(),
        paidBy: z.uuid().nullable(),
      }),
    ),
  })
  .meta({ id: 'BonusPayoutResult' });
export type BonusPayoutResult = z.infer<typeof bonusPayoutResultSchema>;
