import { describe, expect, it } from 'vitest';
import {
  historyAuditFromDiff,
  projectVacancyUpdatedAudit,
  vacancyHistoryDataSchema,
  validateVacancyUpdatedAuditWrite,
} from '@/lib/schemas/vacancy-history';
import { validateVacancyHistoryWrite } from '@/server/events/vacancy-history';

const id = 'b8a1339f-0000-4000-8000-000000000001';
const salary = { minMinor: '0', maxMinor: '999999999999999', currency: 'USD' };
const diffs = [
  { field: 'title', old: 'Назва стара', new: 'Назва нова' },
  { field: 'positionId', old: null, new: id },
  { field: 'headcount', old: 1, new: 100 },
  { field: 'seniority', old: null, new: 'Сеніор' },
  { field: 'workFormat', old: null, new: 'REMOTE' },
  { field: 'employmentType', old: null, new: 'Повна зайнятість' },
  { field: 'location', old: null, new: 'Київ' },
  {
    field: 'salary',
    old: { minMinor: null, maxMinor: null, currency: null },
    new: salary,
  },
  { field: 'probationDays', old: 60, new: 90 },
];
const pii = { schemaVersion: 1, changes: diffs };
const envelope = {
  type: 'vacancy.updated',
  subjectType: 'vacancy',
  subjectId: id,
  vacancyId: id,
  verticalId: id,
  candidateId: null,
  applicationId: null,
  sensitivity: 'GENERAL',
  payload: { fields: diffs.map((entry) => entry.field) },
  pii,
};
describe('strict D137 value storage and audit projection', () => {
  it('accepts every field, NULL transitions and exact decimal salary without precision loss', () => {
    const parsed = vacancyHistoryDataSchema.parse(pii);
    expect(parsed).toEqual(pii);
    const audit = historyAuditFromDiff(parsed, 7);
    expect(audit.before).toMatchObject({
      version: 7,
      salary: { minMinor: null, maxMinor: null, currency: null },
    });
    expect(audit.after).toMatchObject({ version: 8, salary });
    expect(validateVacancyHistoryWrite(envelope)).toEqual(pii);
    expect(
      validateVacancyUpdatedAuditWrite({
        before: audit.before,
        after: audit.after,
        details: { fields: audit.fields },
      }),
    ).toEqual(audit);
  });
  it.each([
    { schemaVersion: 2, changes: diffs },
    { ...pii, email: 'private@example.test' },
    { schemaVersion: 1, changes: [diffs[0], diffs[0]] },
    { schemaVersion: 1, changes: [diffs[2], diffs[0]] },
    {
      schemaVersion: 1,
      changes: [{ field: 'title', old: 'Назва', new: 'Назва' }],
    },
    {
      schemaVersion: 1,
      changes: [{ field: 'descriptionDoc', old: null, new: '<p>private</p>' }],
    },
    { schemaVersion: 1, changes: [{ ...diffs[0], hash: 'private' }] },
    {
      schemaVersion: 1,
      changes: [{ field: 'probationDays', old: 60, new: 91 }],
    },
    {
      schemaVersion: 1,
      changes: [{ field: 'salary', old: null, new: salary }],
    },
  ])('rejects unknown/malformed/duplicate/snapshot data', (data) =>
    expect(vacancyHistoryDataSchema.safeParse(data).success).toBe(false),
  );
  it.each([
    { subjectType: 'candidate' },
    { subjectId: 'b8a1339f-0000-4000-8000-000000000002' },
    { vacancyId: null },
    { candidateId: id },
    { applicationId: id },
    { verticalId: null },
    { sensitivity: 'SALARY' },
    { type: 'vacancy.created' },
    { payload: { fields: ['salary'] } },
  ])('rejects correlation/envelope escapes', (change) =>
    expect(() =>
      validateVacancyHistoryWrite({ ...envelope, ...change }),
    ).toThrow(),
  );
  it('preserves exact bounded legacy old text and enum/currency while validating new values', () => {
    const changes = [
      {
        field: 'title',
        old: 'Назва  вакансії e\u0301',
        new: 'Назва вакансії é',
      },
      { field: 'seniority', old: 'SENIOR', new: 'Сеніор' },
      { field: 'location', old: 'Київ  центр', new: 'Київ центр' },
      { field: 'salary', old: { ...salary, currency: 'PLN' }, new: salary },
    ];
    const parsed = vacancyHistoryDataSchema.parse({
      schemaVersion: 1,
      changes,
    });
    expect(parsed.changes).toEqual(changes);
    expect(historyAuditFromDiff(parsed, 1).before.title).toBe(
      'Назва  вакансії e\u0301',
    );
    expect(
      vacancyHistoryDataSchema.safeParse({
        schemaVersion: 1,
        changes: [
          { field: 'salary', old: salary, new: { ...salary, currency: 'PLN' } },
        ],
      }).success,
    ).toBe(false);
    expect(
      vacancyHistoryDataSchema.safeParse({
        schemaVersion: 1,
        changes: [{ field: 'seniority', old: 'SENIOR', new: 'LEAD' }],
      }).success,
    ).toBe(false);
  });
  it('keeps content revisions names-only and fails closed for malformed/purged history', () => {
    const data = vacancyHistoryDataSchema.parse({
      schemaVersion: 1,
      changes: [diffs[0]],
    });
    const audit = historyAuditFromDiff(data, 1);
    const valid = {
      before: audit.before,
      after: audit.after,
      details: { fields: audit.fields },
    };
    expect(projectVacancyUpdatedAudit(valid)).toEqual(valid);
    const content = {
      before: { version: 1 },
      after: { version: 2 },
      details: { fields: ['descriptionDoc'] },
    };
    expect(projectVacancyUpdatedAudit(content)).toEqual(content);
    expect(() =>
      validateVacancyUpdatedAuditWrite({
        ...content,
        after: { version: 2, descriptionDoc: '<p>private</p>' },
      }),
    ).toThrow();
    for (const before of [
      null,
      { ...audit.before, email: 'private@example.test' },
      { ...audit.before, salary },
    ])
      expect(projectVacancyUpdatedAudit({ ...valid, before })).toEqual({
        before: null,
        after: null,
        details: valid.details,
      });
    expect(
      projectVacancyUpdatedAudit({
        ...valid,
        details: { fields: ['unknown'], token: 'private' },
      }),
    ).toEqual({ before: null, after: null, details: null });
  });
});
