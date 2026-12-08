import { describe, expect, it } from 'vitest';
import {
  clearFormerEmployeeSchema,
  setFormerEmployeeSchema,
} from '@/lib/schemas/candidate-flag';
import { EVENT_PAYLOADS } from '@/server/events';

const issues = (
  schema: typeof setFormerEmployeeSchema | typeof clearFormerEmployeeSchema,
  input: unknown,
) => {
  const result = schema.safeParse(input);
  return result.success
    ? []
    : result.error.issues.map((i) => `${i.path.join('.')}:${i.code}`);
};

describe('set former employee contract [CAND-05, D158]', () => {
  it('needs the version and a calendar leave date', () => {
    expect(
      setFormerEmployeeSchema.parse({
        expectedVersion: 3,
        leftOn: '2026-10-01',
      }),
    ).toEqual({ expectedVersion: 3, leftOn: '2026-10-01' });
    expect(issues(setFormerEmployeeSchema, { leftOn: '2026-10-01' })).toEqual([
      'expectedVersion:invalid_type',
    ]);
    expect(issues(setFormerEmployeeSchema, { expectedVersion: 1 })).toEqual([
      'leftOn:invalid_type',
    ]);
  });

  it.each(['2026-13-01', '2026-02-30', 'вчора', '', '1899-12-31'])(
    'refuses the leave date %j',
    (leftOn) => {
      expect(
        issues(setFormerEmployeeSchema, { expectedVersion: 1, leftOn }),
      ).not.toEqual([]);
    },
  );

  it('refuses unknown keys such as a client-sent flag value', () => {
    expect(
      issues(setFormerEmployeeSchema, {
        expectedVersion: 1,
        leftOn: '2026-10-01',
        formerEmployee: false,
      }),
    ).toEqual([':unrecognized_keys']);
  });
});

describe('clear former employee contract [D66, D113]', () => {
  it('keeps line breaks of a multi-line reason and trims the ends', () => {
    expect(
      clearFormerEmployeeSchema.parse({
        expectedVersion: 2,
        reason: '  Перший рядок\nДругий рядок  ',
      }).reason,
    ).toBe('Перший рядок\nДругий рядок');
  });

  it.each([undefined, '', ' \n\t ', 'x'.repeat(501), 'a\u0000b'])(
    'refuses the reason %j',
    (reason) => {
      expect(
        issues(clearFormerEmployeeSchema, { expectedVersion: 2, reason }),
      ).not.toEqual([]);
    },
  );
});

describe('flag event payloads [D139, SEC-CORE-07]', () => {
  it.each(['candidate.flag_set', 'candidate.flag_cleared'] as const)(
    '%s carries the flag name and nothing else',
    (type) => {
      expect(EVENT_PAYLOADS[type].parse({ flag: 'FORMER_EMPLOYEE' })).toEqual({
        flag: 'FORMER_EMPLOYEE',
      });
      for (const payload of [
        {},
        { flag: 'REFERRER' },
        { flag: 'FORMER_EMPLOYEE', leftOn: '2026-10-01' },
        { flag: 'FORMER_EMPLOYEE', reason: 'текст' },
      ])
        expect(EVENT_PAYLOADS[type].safeParse(payload).success).toBe(false);
    },
  );
});
