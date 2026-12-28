import { z } from 'zod';
import { APPLICATION_CLOSE_COMMENT_MAX } from './application';
import { multilineText } from './reason';
import { expectedVersion } from './vacancy';

export const confirmFirstDaySchema = z
  .strictObject({
    expectedVersion,
    startDate: z.iso.date().meta({
      description:
        'Kyiv date of the first working day, from the acceptance day of the offer up to today.',
    }),
  })
  .meta({ id: 'ConfirmFirstDay' });
export type ConfirmFirstDayInput = z.output<typeof confirmFirstDaySchema>;

export const firstDayNoShowSchema = z
  .strictObject({
    expectedVersion,
    comment: multilineText(APPLICATION_CLOSE_COMMENT_MAX).optional().meta({
      description:
        'Kept only in the purgeable side row of the event, never in audit.',
    }),
  })
  .meta({ id: 'FirstDayNoShow' });
export type FirstDayNoShowInput = z.output<typeof firstDayNoShowSchema>;
