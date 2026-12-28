import { z } from 'zod';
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
