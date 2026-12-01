import { describe, expect, it } from 'vitest';
import { updatePublishedVacancySchema } from '@/lib/schemas/vacancy-published-edit';

const parse = (fields: object) =>
  updatePublishedVacancySchema.safeParse({ expectedVersion: 1, ...fields });
describe('published operational patch [VAC-01-2, D135]', () => {
  it('normalizes shared scalar fields and preserves omission/null', () => {
    expect(
      parse({
        title: '  Назва   вакансії ',
        location: null,
        salaryMinMinor: '0',
        salaryCurrency: 'USD',
      }).data,
    ).toEqual({
      expectedVersion: 1,
      title: 'Назва вакансії',
      location: null,
      salaryMinMinor: '0',
      salaryCurrency: 'USD',
    });
    expect(parse({ salaryMaxMinor: '999999999999999' }).success).toBe(true);
    expect(parse({ salaryCurrency: 'EUR' }).success).toBe(true);
    expect(parse({ salaryCurrency: 'UAH' }).success).toBe(true);
  });
  it.each([
    'status',
    'priority',
    'urgency',
    'teamLeadId',
    'verticalId',
    'source',
    'bonus',
    'ownerId',
    'recruiterIds',
    'descriptionDoc',
    'requirementsDoc',
    'fields',
    'old',
    'new',
  ])('rejects overposting %s atomically', (key) => {
    expect(parse({ title: 'Вакансія', [key]: null }).success).toBe(false);
  });
  it.each([
    {},
    { title: undefined },
    { title: 'X' },
    { title: 'x'.repeat(201) },
    { title: 'Назва\u0000' },
    { headcount: 0 },
    { headcount: 101 },
    { headcount: 1.5 },
    { headcount: '1' },
    { probationDays: 29 },
    { probationDays: 91 },
    { probationDays: 45.5 },
    { probationDays: '' },
    { positionId: null },
    { positionId: 'private@example.test' },
    { salaryMinMinor: '-1' },
    { salaryMinMinor: '01' },
    { salaryMinMinor: '1000000000000000' },
    { salaryMinMinor: 1 },
    { salaryCurrency: 'GBP' },
    { seniority: 'SENIOR' },
    { workFormat: 'remote' },
    { location: 'x'.repeat(201) },
  ])('refuses invalid fields %j', (fields) =>
    expect(parse(fields).success).toBe(false),
  );
  it('leaves cross-field salary validation to the merged locked state', () => {
    expect(
      parse({ salaryMinMinor: '200', salaryMaxMinor: '100' }).success,
    ).toBe(true);
    expect(parse({ salaryCurrency: null }).success).toBe(true);
    expect(
      updatePublishedVacancySchema.safeParse({
        expectedVersion: 0,
        headcount: 2,
      }).success,
    ).toBe(false);
  });
});
