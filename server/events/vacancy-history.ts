import { z } from 'zod';
import {
  vacancyHistoryDataSchema,
  vacancyHistoryFieldsSchema,
} from '../../lib/schemas/vacancy-history';

const envelope = z
  .object({
    type: z.literal('vacancy.updated'),
    subjectType: z.literal('vacancy'),
    subjectId: z.uuid(),
    vacancyId: z.uuid(),
    verticalId: z.uuid(),
    candidateId: z.null(),
    applicationId: z.null(),
    sensitivity: z.literal('GENERAL'),
    payload: z.object({ fields: vacancyHistoryFieldsSchema }).strict(),
    pii: vacancyHistoryDataSchema,
  })
  .superRefine((data, ctx) => {
    if (
      data.subjectId !== data.vacancyId ||
      JSON.stringify(data.payload.fields) !==
        JSON.stringify(data.pii.changes.map((entry) => entry.field))
    )
      ctx.addIssue({
        code: 'custom',
        message: 'invalid_vacancy_history_boundary',
      });
  });
export function validateVacancyHistoryWrite(input: unknown) {
  return envelope.parse(input).pii;
}
