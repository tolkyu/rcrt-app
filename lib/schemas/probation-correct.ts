import { z } from 'zod';
import { APPLICATION_CLOSE_COMMENT_MAX } from './application';
import { multilineText } from './reason';
import { expectedVersion } from './vacancy';

const comment = multilineText(APPLICATION_CLOSE_COMMENT_MAX).meta({
  description:
    'Required. Kept only in the purgeable side row of the event, never in audit.',
});

export const correctProbationSchema = z
  .strictObject({
    expectedVersion,
    startDate: z.iso.date().meta({
      description:
        'New Kyiv start date: earlier than the current one and not before the acceptance day of the offer.',
    }),
    comment,
  })
  .meta({ id: 'CorrectProbation' });
export type CorrectProbationInput = z.output<typeof correctProbationSchema>;

export const undoProbationSchema = z
  .strictObject({ expectedVersion, comment })
  .meta({ id: 'UndoProbation' });
export type UndoProbationInput = z.output<typeof undoProbationSchema>;
