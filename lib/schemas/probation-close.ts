import { z } from 'zod';
import { multilineText } from './reason';

const PROBATION_COMMENT_MAX = 500;

const expectedVersion = z.int().positive();
const comment = multilineText(PROBATION_COMMENT_MAX).optional();

export const passProbationSchema = z
  .strictObject({
    expectedVersion,
    comment: comment.meta({
      description:
        'Required for a pass before the own pass right (override, Admin and Head HR).',
    }),
  })
  .meta({ id: 'PassProbation' });
export type PassProbationInput = z.output<typeof passProbationSchema>;

export const failProbationSchema = z
  .strictObject({
    expectedVersion,
    reasonCode: z.string().max(60).meta({
      description:
        'A code of `GET /rejection-reasons?audience=PROBATION_FAIL`. `OTHER` requires a comment.',
    }),
    comment: comment.meta({
      description: 'Required for `OTHER` and for a fail after the end date.',
    }),
  })
  .meta({ id: 'FailProbation' });
export type FailProbationInput = z.output<typeof failProbationSchema>;
