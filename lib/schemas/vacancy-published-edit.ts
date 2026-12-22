import { z } from 'zod';
import { VACANCY_SALARY_CURRENCIES } from '../vacancy-options';
import { expectedVersion, patchVacancySchema } from './vacancy';
import { uuid } from './uuid';

const draft = patchVacancySchema.shape;
export const publishedVacancyFields = {
  title: draft.title,
  positionId: uuid.optional(),
  headcount: draft.headcount,
  seniority: draft.seniority,
  workFormat: draft.workFormat,
  employmentType: draft.employmentType,
  location: draft.location,
  salaryMinMinor: draft.salaryMinMinor,
  salaryMaxMinor: draft.salaryMaxMinor,
  salaryCurrency: z.enum(VACANCY_SALARY_CURRENCIES).nullish(),
  probationDays: draft.probationDays,
};
export const PUBLISHED_VACANCY_COLUMNS = [
  'title',
  'positionId',
  'headcount',
  'seniority',
  'workFormat',
  'employmentType',
  'location',
  'salaryMinMinor',
  'salaryMaxMinor',
  'salaryCurrency',
  'probationDays',
] as const satisfies readonly (keyof typeof publishedVacancyFields)[];
export type PublishedVacancyColumn = (typeof PUBLISHED_VACANCY_COLUMNS)[number];

export const updatePublishedVacancySchema = z
  .object({
    expectedVersion,
    ...publishedVacancyFields,
  })
  .strict()
  .refine(
    (value) =>
      PUBLISHED_VACANCY_COLUMNS.some((key) => value[key] !== undefined),
    'empty_patch',
  )
  .meta({
    id: 'UpdatePublishedVacancyFields',
    description:
      'Updates authorized operational fields of an OPEN or ON_HOLD vacancy. An actual position change requires Head Recruiter of the vertical or Admin (aal2), an active position of the same vertical and no active applications (D134, VAC-08); otherwise 409 `POSITION_CHANGE_BLOCKED`. Same-position and unrelated edits retain their behavior. Position changes preserve the vacancy title and opening bonus.',
  });
export type UpdatePublishedVacancyInput = z.input<
  typeof updatePublishedVacancySchema
>;
export const publishedVacancyUpdatedSchema = z
  .object({
    id: z.uuid(),
    version: expectedVersion,
    updatedAt: z.iso.datetime(),
  })
  .strict()
  .meta({ id: 'PublishedVacancyUpdated' });
export type PublishedVacancyUpdated = z.infer<
  typeof publishedVacancyUpdatedSchema
>;
