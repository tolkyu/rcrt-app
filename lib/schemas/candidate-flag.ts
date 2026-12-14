import { z } from 'zod';
import { CONSENT_DATE_MIN } from '../candidate-options';
import { multilineReason } from './reason';
import { expectedVersion } from './vacancy';

export const CANDIDATE_FLAG_REASON_MAX = 500;

export const setFormerEmployeeSchema = z
  .object({
    expectedVersion,
    leftOn: z.iso
      .date()
      .refine((day) => day >= CONSENT_DATE_MIN, 'invalid_date')
      .meta({
        description:
          'Kyiv calendar date the person left the company (D158); earlier dates are allowed, a future one is a 400.',
      }),
  })
  .strict()
  .meta({ id: 'SetFormerEmployee' });
export type SetFormerEmployeeInput = z.output<typeof setFormerEmployeeSchema>;

export const clearFormerEmployeeSchema = z
  .object({
    expectedVersion,
    reason: multilineReason(CANDIDATE_FLAG_REASON_MAX).meta({
      description:
        'Mandatory multi-line reason (D113); kept only in the purgeable side row of the event and in the audit row.',
    }),
  })
  .strict()
  .meta({ id: 'ClearFormerEmployee' });
export type ClearFormerEmployeeInput = z.output<
  typeof clearFormerEmployeeSchema
>;
