import { z } from 'zod';

export const cancellationTextSchema = z
  .strictObject({ text: z.string().nullable() })
  .meta({ id: 'CancellationText' });
