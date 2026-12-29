import { z } from 'zod';
import {
  BONUS_PART_KINDS,
  BONUS_PART_PAGE,
  BONUS_PART_STATES,
  BONUS_SCHEMES,
} from '../bonus-options';
import { timeUuidCursorSchema } from './cursor';
import { uuid } from './uuid';

const day = z.iso.date();
const month = z
  .string()
  .regex(/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/)
  .meta({ description: 'Calendar month `YYYY-MM`.' });

const partFields = {
  id: z.uuid(),
  kind: z.enum(BONUS_PART_KINDS),
  state: z.enum(BONUS_PART_STATES),
  amountMinor: z.string(),
  expectedOn: day,
  earnedOn: day.nullable(),
  payoutMonth: month.nullable(),
  recruiter: z
    .object({ id: z.uuid(), fullName: z.string(), isActive: z.boolean() })
    .meta({
      description:
        'The recipient; while `PLANNED` the current owner of the application.',
    }),
};

export const bonusPartListQuerySchema = z.object({
  state: z.enum(BONUS_PART_STATES).optional().meta({
    description:
      'Omitted: `PLANNED` and `EARNED`, or every state when `payoutMonth` is given.',
  }),
  recipientId: uuid.optional(),
  verticalId: uuid.optional(),
  positionId: uuid.optional(),
  payoutMonth: month.optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(BONUS_PART_PAGE)
    .default(BONUS_PART_PAGE),
  cursor: timeUuidCursorSchema.optional(),
});
export type BonusPartListQuery = z.input<typeof bonusPartListQuerySchema>;

const total = z.object({
  count: z.number().int().min(0),
  amountMinor: z.string(),
});

export const bonusPartListSchema = z
  .object({
    items: z.array(
      z.object({
        ...partFields,
        verticalId: z.uuid(),
        candidate: z.object({
          number: z.string(),
          fullName: z.string().nullable().meta({
            description: '`null` for a deleted or purged candidate.',
          }),
        }),
        vacancyTitle: z.string(),
        positionName: z.string().nullable(),
        link: z
          .object({
            candidateId: z.uuid(),
            applicationId: z.uuid(),
            vacancyId: z.uuid().nullable(),
          })
          .optional()
          .meta({
            description:
              'Only for a viewer who can open the application; absent for Finance.',
          }),
      }),
    ),
    totals: z.record(z.enum(BONUS_PART_STATES), total).meta({
      description:
        'Every filter except `state` applies; one entry for each state.',
    }),
    nextCursor: z.string().nullable(),
  })
  .meta({
    id: 'BonusPartList',
    description: 'Nearest date first: `earnedOn`, else `expectedOn`.',
  });
export type BonusPartList = z.infer<typeof bonusPartListSchema>;

export const applicationBonusSchema = z
  .object({
    terms: z
      .object({ amountMinor: z.string(), scheme: z.enum(BONUS_SCHEMES) })
      .nullable()
      .meta({
        description:
          'The fixed terms; only for an Admin, the Head Recruiter of the vertical and the current owner.',
      }),
    parts: z.array(z.object(partFields)),
  })
  .meta({ id: 'ApplicationBonus' });
export type ApplicationBonus = z.infer<typeof applicationBonusSchema>;
