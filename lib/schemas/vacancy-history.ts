import { z } from 'zod';
import { expectedVersion, patchVacancySchema, salaryIssues } from './vacancy';
import {
  VACANCY_SALARY_CURRENCIES,
  VACANCY_LOCATION_MAX,
} from '../vacancy-options';
import { VACANCY_TITLE_MAX, VACANCY_TITLE_MIN } from '../vacancy-limits';
import { hasOnlyVisibleChars } from '../visible-text';

const draft = patchVacancySchema.shape;
export const VACANCY_HISTORY_FIELDS = [
  'title',
  'positionId',
  'headcount',
  'seniority',
  'workFormat',
  'employmentType',
  'location',
  'salary',
  'probationDays',
] as const;
export const vacancyHistoryFieldsSchema = z
  .array(z.enum(VACANCY_HISTORY_FIELDS))
  .min(1)
  .max(9)
  .refine(
    (fields) =>
      JSON.stringify(fields) ===
      JSON.stringify(
        VACANCY_HISTORY_FIELDS.filter((field) => fields.includes(field)),
      ),
    'noncanonical_fields',
  );
const legacySalary = z
  .object({
    minMinor: draft.salaryMinMinor.unwrap(),
    maxMinor: draft.salaryMaxMinor.unwrap(),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .nullable(),
  })
  .strict()
  .superRefine((value, ctx) =>
    salaryIssues(
      {
        salaryMinMinor: value.minMinor,
        salaryMaxMinor: value.maxMinor,
        salaryCurrency: value.currency,
      },
      (path) =>
        ctx.addIssue({
          code: 'custom',
          path: [path],
          message: 'invalid_salary',
        }),
    ),
  );
const values = {
  title: z
    .string()
    .refine(
      (value) => draft.title.unwrap().safeParse(value).data === value,
      'noncanonical_value',
    ),
  positionId: z.uuid().nullable(),
  headcount: draft.headcount.unwrap(),
  seniority: draft.seniority.unwrap(),
  workFormat: draft.workFormat.unwrap(),
  employmentType: draft.employmentType.unwrap(),
  location: z
    .string()
    .nullable()
    .refine(
      (value) => draft.location.unwrap().safeParse(value).data === value,
      'noncanonical_value',
    ),
  salary: legacySalary.safeExtend({
    currency: z.enum(VACANCY_SALARY_CURRENCIES).nullable(),
  }),
  probationDays: draft.probationDays.unwrap(),
};
const oldValues = {
  ...values,
  title: z
    .string()
    .min(VACANCY_TITLE_MIN)
    .max(VACANCY_TITLE_MAX)
    .refine(hasOnlyVisibleChars, 'invalid_chars'),
  location: z
    .string()
    .min(1)
    .max(VACANCY_LOCATION_MAX)
    .refine(hasOnlyVisibleChars, 'invalid_chars')
    .nullable(),
  seniority: z.union([
    values.seniority,
    z.enum(['JUNIOR', 'MIDDLE', 'SENIOR', 'LEAD']),
  ]),
  employmentType: z.union([
    values.employmentType,
    z.enum(['FULL_TIME', 'PART_TIME', 'PROJECT']),
  ]),
  salary: legacySalary,
};
const change = <F extends keyof typeof values>(field: F) =>
  z
    .object({
      field: z.literal(field),
      old: oldValues[field],
      new: values[field],
    })
    .strict();
export const vacancyHistoryChangeSchema = z
  .discriminatedUnion('field', [
    change('title'),
    change('positionId'),
    change('headcount'),
    change('seniority'),
    change('workFormat'),
    change('employmentType'),
    change('location'),
    change('salary'),
    change('probationDays'),
  ])
  .refine(
    (entry) => JSON.stringify(entry.old) !== JSON.stringify(entry.new),
    'unchanged_value',
  );
export const vacancyHistoryDataSchema = z
  .object({
    schemaVersion: z.literal(1),
    changes: z.array(vacancyHistoryChangeSchema).min(1).max(9),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      !vacancyHistoryFieldsSchema.safeParse(
        data.changes.map((entry) => entry.field),
      ).success
    )
      ctx.addIssue({ code: 'custom', message: 'noncanonical_fields' });
  });
export type VacancyHistoryData = z.infer<typeof vacancyHistoryDataSchema>;
export type VacancyHistoryChange = z.infer<typeof vacancyHistoryChangeSchema>;
const beforeSnapshot = z
  .object(oldValues)
  .partial()
  .extend({ version: expectedVersion })
  .strict();
const afterSnapshot = z
  .object(values)
  .partial()
  .extend({ version: expectedVersion })
  .strict();
export const vacancyHistoryAuditSchema = z
  .object({
    fields: vacancyHistoryFieldsSchema,
    before: beforeSnapshot,
    after: afterSnapshot,
  })
  .strict()
  .superRefine((data, ctx) => {
    const keys = (value: object) =>
      Object.keys(value)
        .filter((key) => key !== 'version')
        .sort();
    const expected = [...data.fields].sort();
    if (
      data.after.version !== data.before.version + 1 ||
      JSON.stringify(keys(data.before)) !== JSON.stringify(expected) ||
      JSON.stringify(keys(data.after)) !== JSON.stringify(expected) ||
      data.fields.some(
        (field) =>
          JSON.stringify(data.before[field]) ===
          JSON.stringify(data.after[field]),
      )
    )
      ctx.addIssue({ code: 'custom', message: 'invalid_history_projection' });
  });

export function historyAuditFromDiff(
  data: VacancyHistoryData,
  version: number,
) {
  return vacancyHistoryAuditSchema.parse({
    fields: data.changes.map((change) => change.field),
    before: {
      version,
      ...Object.fromEntries(
        data.changes.map((change) => [change.field, change.old]),
      ),
    },
    after: {
      version: version + 1,
      ...Object.fromEntries(
        data.changes.map((change) => [change.field, change.new]),
      ),
    },
  });
}

const contentCodes = z
  .object({
    fields: z
      .array(z.enum(['descriptionDoc', 'requirementsDoc']))
      .min(1)
      .max(2),
  })
  .strict();
const revision = z.object({ version: expectedVersion }).strict();
export function validateVacancyUpdatedAuditWrite(input: {
  before: unknown;
  after: unknown;
  details: unknown;
}) {
  const fields = z
    .object({ fields: vacancyHistoryFieldsSchema })
    .strict()
    .safeParse(input.details);
  if (fields.success)
    return vacancyHistoryAuditSchema.parse({
      ...fields.data,
      before: input.before,
      after: input.after,
    });
  return z
    .object({ before: revision, after: revision, details: contentCodes })
    .strict()
    .refine(
      (data) => data.after.version === data.before.version + 1,
      'invalid_history_revision',
    )
    .parse(input);
}
export function projectVacancyUpdatedAudit(input: {
  before: unknown;
  after: unknown;
  details: unknown;
}) {
  const fields = z
    .object({ fields: vacancyHistoryFieldsSchema })
    .strict()
    .safeParse(input.details);
  if (fields.success) {
    const parsed = vacancyHistoryAuditSchema.safeParse({
      ...fields.data,
      before: input.before,
      after: input.after,
    });
    return parsed.success
      ? {
          before: parsed.data.before,
          after: parsed.data.after,
          details: fields.data,
        }
      : { before: null, after: null, details: fields.data };
  }
  const content = contentCodes.safeParse(input.details);
  if (content.success) {
    const before = revision.safeParse(input.before);
    const after = revision.safeParse(input.after);
    const valid =
      before.success &&
      after.success &&
      after.data.version === before.data.version + 1;
    return {
      before: valid ? before.data : null,
      after: valid ? after.data : null,
      details: content.data,
    };
  }
  return { before: null, after: null, details: null };
}
