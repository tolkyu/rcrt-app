import { z } from 'zod';
import { APPLICATION_CLOSE_COMMENT_MAX } from './application';
import { multilineText } from './reason';

const expectedVersion = z.int().positive();
const comment = multilineText(APPLICATION_CLOSE_COMMENT_MAX).optional();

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
