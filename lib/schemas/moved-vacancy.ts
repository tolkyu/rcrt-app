import { z } from 'zod';

const number = z
  .string()
  .regex(/^V-\d{4,19}$/)
  .nullable();

export const movedVacancyNumbersSchema = z
  .object({ from: number, to: number })
  .strict()
  .meta({
    description:
      'Numbers of the old and the new vacancy; null when the reader may not read that vacancy. Never ids or titles.',
  });
