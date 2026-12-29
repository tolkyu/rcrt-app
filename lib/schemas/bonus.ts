import { z } from 'zod';
import {
  BONUS_CHANGE_MODES,
  BONUS_CHANGE_STATUSES,
  BONUS_REASON_MAX,
  BONUS_SCHEMES,
  BONUS_TARGETS,
  isBonusAmount,
} from '../bonus-options';
import { multilineReason } from './reason';
import { uuid } from './uuid';

const amountMinor = z.string().refine(isBonusAmount, 'invalid_amount').meta({
  description:
    'USD minor units as a string: whole dollars from 1 to 1 000 000 (a multiple of 100).',
  example: '100000',
});
const scheme = z.enum(BONUS_SCHEMES);

export const bonusPositionListQuerySchema = z.object({
  verticalId: uuid.optional(),
});
export type BonusPositionListQuery = z.input<
  typeof bonusPositionListQuerySchema
>;

export const bonusPositionListSchema = z
  .object({
    items: z.array(
      z.object({
        id: z.uuid(),
        verticalId: z.uuid(),
        name: z.string(),
        isActive: z.boolean(),
        amountMinor: z.string().nullable(),
        scheme: scheme.nullable(),
      }),
    ),
  })
  .meta({ id: 'BonusPositionList' });
export type BonusPositionList = z.infer<typeof bonusPositionListSchema>;

const changeFields = {
  target: z.object({ type: z.literal('POSITION'), id: uuid }).strict(),
  reason: multilineReason(BONUS_REASON_MAX),
  expected: z
    .object({
      override: z.literal(false),
      amountMinor: amountMinor.nullable(),
      scheme: scheme.nullable(),
    })
    .strict()
    .meta({
      description:
        'The values the client last read; different current values answer 409 STALE_STATE.',
    }),
};

export const createBonusChangeSchema = z
  .discriminatedUnion('mode', [
    z
      .object({
        ...changeFields,
        mode: z.literal('SET'),
        amountMinor,
        scheme: scheme.optional().meta({
          description:
            'Omitted keeps the scheme of the position; a position without one needs it.',
        }),
      })
      .strict(),
    z.object({ ...changeFields, mode: z.literal('REMOVE') }).strict(),
  ])
  .meta({ id: 'CreateBonusChange' });
export type CreateBonusChangeInput = z.input<typeof createBonusChangeSchema>;

export const bonusChangeSchema = z
  .object({
    id: z.uuid(),
    target: z.object({ type: z.enum(BONUS_TARGETS), id: z.uuid() }),
    mode: z.enum(BONUS_CHANGE_MODES),
    amountMinor: z.string().nullable(),
    scheme: scheme.nullable(),
    status: z.enum(BONUS_CHANGE_STATUSES),
    reason: z.string(),
    requestedAt: z.iso.datetime(),
    decidedAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'BonusChange' });
export type BonusChange = z.infer<typeof bonusChangeSchema>;
