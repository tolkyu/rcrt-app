import { z } from 'zod';
import {
  BONUS_PART_KINDS,
  BONUS_PART_PAGE,
  BONUS_PART_SHARES,
  BONUS_PART_SORTS,
  BONUS_PART_STATES,
  BONUS_SCHEMES,
} from '../bonus-options';
import { decodeTimeUuidCursor } from './cursor';
import { uuid } from './uuid';

const day = z.iso.date();
const month = z
  .string()
  .regex(/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/)
  .meta({ description: 'Calendar month `YYYY-MM`.' });

const ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
export const RECIPIENT_CURSOR = new RegExp(
  `^(\\d{4}-\\d{2}-\\d{2})_(${ID})_(${ID})$`,
);

const partFields = {
  id: z.uuid(),
  kind: z.enum(BONUS_PART_KINDS),
  share: z
    .union([
      z.literal(BONUS_PART_SHARES[0]),
      z.literal(BONUS_PART_SHARES[1]),
      z.literal(BONUS_PART_SHARES[2]),
    ])
    .meta({
      description: 'Percent of the amount that this part pays.',
    }),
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
  sort: z.enum(BONUS_PART_SORTS).default('date').meta({
    description:
      '`date`: nearest date first. `recipient`: by the name of the recipient, then date.',
  }),
  cursor: z
    .string()
    .max(90)
    .refine(
      (value) => {
        if (decodeTimeUuidCursor(value) !== null) return true;
        const match = RECIPIENT_CURSOR.exec(value);
        return (
          match !== null &&
          decodeTimeUuidCursor(`${match[1]}T00:00:00.000Z_${match[3]}`) !== null
        );
      },
      { message: 'invalid_cursor' },
    )
    .optional()
    .meta({
      description:
        'Opaque `nextCursor` of the previous page with the same `sort`.',
    }),
});
export type BonusPartListQuery = z.input<typeof bonusPartListQuerySchema>;

export const bonusPartExportQuerySchema = bonusPartListQuerySchema.omit({
  cursor: true,
  limit: true,
});
export type BonusPartExportQuery = z.input<typeof bonusPartExportQuerySchema>;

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
    description: 'The date of a row is `earnedOn`, else `expectedOn`.',
  });
export type BonusPartList = z.infer<typeof bonusPartListSchema>;

const named = z.object({ id: z.uuid(), name: z.string() });

export const bonusPartOptionsSchema = z
  .object({
    positions: z.array(named),
    recruiters: z.array(
      z.object({ id: z.uuid(), fullName: z.string(), isActive: z.boolean() }),
    ),
    verticals: z.array(named),
  })
  .meta({
    id: 'BonusPartOptions',
    description: 'Filter values that occur in the readable parts.',
  });
export type BonusPartOptions = z.infer<typeof bonusPartOptionsSchema>;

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
