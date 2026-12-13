import { describe, expect, it } from 'vitest';
import { CANDIDATE_TAGS_MAX } from '@/lib/candidate-options';
import { createCandidateSchema } from '@/lib/schemas/candidate-create';
import { EVENT_PAYLOADS } from '@/server/events';

const vertical = '8b1f5a0e-0c2d-4f6e-9d7a-2b3c4d5e6f70';
const base = { verticalId: vertical, fullName: 'Олена Шевчук' } as const;
const issues = (input: unknown) => {
  const result = createCandidateSchema.safeParse(input);
  return result.success
    ? []
    : result.error.issues.map((i) => `${i.path.join('.')}:${i.code}`);
};

describe('create candidate contract [CAND-01, D140]', () => {
  it('normalises the story example', () => {
    const parsed = createCandidateSchema.parse({
      ...base,
      email: ' Olena.Shevchuk@Example.com ',
      phone: '067 123 45 67',
      telegram: 't.me/Olena_Sh',
      linkedinUrl: 'https://ua.linkedin.com/in/olena-shevchuk/',
      portfolioUrls: ['https://olena.dev', 'https://olena.dev'],
      tags: ['  Facebook  Ads ', 'facebook ads', 'Арбітраж'],
      sourceChannel: 'LINKEDIN',
      expectedSalary: { amountMinor: '5000000', currency: 'USD' },
      consentGivenOn: '2026-11-20',
    });
    expect(parsed.email).toEqual({
      value: 'Olena.Shevchuk@Example.com',
      key: 'olena.shevchuk@example.com',
    });
    expect(parsed.phone?.key).toBe('+380671234567');
    expect(parsed.telegram?.key).toBe('olena_sh');
    expect(parsed.linkedinUrl?.key).toBe('linkedin.com/in/olena-shevchuk');
    expect(parsed.portfolioUrls).toEqual(['https://olena.dev/']);
    expect(parsed.tags).toEqual(['Facebook Ads', 'Арбітраж']);
  });

  it('accepts the minimum: a vertical and a name', () => {
    expect(issues(base)).toEqual([]);
    expect(
      createCandidateSchema.parse({ ...base, fullName: '  Іван  Бо ' }),
    ).toMatchObject({ fullName: 'Іван Бо' });
  });

  it.each([
    ['name too short', { fullName: 'О' }, 'fullName:too_small'],
    ['name too long', { fullName: 'а'.repeat(201) }, 'fullName:too_big'],
    [
      'name with a line break',
      { fullName: 'Олена\nШевчук' },
      'fullName:custom',
    ],
    [
      'name with a zero-width space',
      { fullName: 'Олена\u200BШ' },
      'fullName:custom',
    ],
    ['bad email', { email: 'olena' }, 'email:custom'],
    ['bad phone', { phone: '123' }, 'phone:custom'],
    ['bad Telegram', { telegram: '@ab' }, 'telegram:custom'],
    [
      'http LinkedIn',
      { linkedinUrl: 'http://linkedin.com/in/olena-sh' },
      'linkedinUrl:custom',
    ],
    [
      'non-LinkedIn host',
      { linkedinUrl: 'https://example.com/in/olena-sh' },
      'linkedinUrl:custom',
    ],
    [
      'http portfolio',
      { portfolioUrls: ['http://olena.dev'] },
      'portfolioUrls.0:custom',
    ],
    [
      'six portfolio links',
      {
        portfolioUrls: Array.from(
          { length: 6 },
          (_, i) => `https://olena${i}.dev`,
        ),
      },
      'portfolioUrls:too_big',
    ],
    [
      '21 tags',
      {
        tags: Array.from({ length: CANDIDATE_TAGS_MAX + 1 }, (_, i) => `t${i}`),
      },
      'tags:too_big',
    ],
    ['31-character tag', { tags: ['а'.repeat(31)] }, 'tags.0:too_big'],
    ['empty tag', { tags: [' '] }, 'tags.0:too_small'],
    [
      'unknown channel',
      { sourceChannel: 'FACEBOOK' },
      'sourceChannel:invalid_value',
    ],
    [
      'zero salary',
      { expectedSalary: { amountMinor: '0', currency: 'UAH' } },
      'expectedSalary.amountMinor:invalid_format',
    ],
    [
      'salary without currency',
      { expectedSalary: { amountMinor: '100' } },
      'expectedSalary.currency:invalid_value',
    ],
    [
      'unknown currency',
      { expectedSalary: { amountMinor: '100', currency: 'PLN' } },
      'expectedSalary.currency:invalid_value',
    ],
    ['year 0', { consentGivenOn: '0000-01-01' }, 'consentGivenOn:custom'],
    ['year 1', { consentGivenOn: '0001-01-01' }, 'consentGivenOn:custom'],
    ['before 1900', { consentGivenOn: '1899-12-31' }, 'consentGivenOn:custom'],
    [
      'not a calendar date',
      { consentGivenOn: '2026-02-30' },
      'consentGivenOn:invalid_format',
    ],
    [
      'long company',
      { currentCompany: 'а'.repeat(201) },
      'currentCompany:too_big',
    ],
    [
      'formerEmployee is not a create field',
      { formerEmployee: true },
      ':unrecognized_keys',
    ],
    [
      'ownerId is not a create field',
      { ownerId: vertical },
      ':unrecognized_keys',
    ],
    [
      'createdBy is not a create field',
      { createdBy: vertical },
      ':unrecognized_keys',
    ],
  ])('refuses %s', (_name, extra, issue) =>
    expect(issues({ ...base, ...extra })).toContain(issue),
  );

  it('refuses a missing vertical and a malformed one', () => {
    expect(issues({ fullName: 'Олена' })).toContain('verticalId:invalid_type');
    expect(issues({ ...base, verticalId: 'x' })).toContain(
      'verticalId:invalid_format',
    );
  });

  it('takes sourcerId as an optional uuid; who may send it is the service rule [D140]', () => {
    expect(issues({ ...base, sourcerId: vertical })).toEqual([]);
    expect(issues({ ...base, sourcerId: 'x' })).toContain(
      'sourcerId:invalid_format',
    );
  });

  it('accepts the first allowed consent date', () => {
    expect(issues({ ...base, consentGivenOn: '1900-01-01' })).toEqual([]);
  });

  it('accepts a salary in minor units and null clears optional fields', () => {
    expect(
      createCandidateSchema.parse({
        ...base,
        email: null,
        expectedSalary: { amountMinor: '250000', currency: 'UAH' },
      }),
    ).toMatchObject({ email: null, expectedSalary: { amountMinor: '250000' } });
  });
});

describe('candidate.created event payload [CAND-01, D139]', () => {
  const schema = EVENT_PAYLOADS['candidate.created'];
  it('holds ids and the channel only', () => {
    expect(
      schema.safeParse({
        verticalId: vertical,
        sourceChannel: null,
        sourcerId: vertical,
      }).success,
    ).toBe(true);
    for (const extra of [
      { fullName: 'Олена' },
      { email: 'a@b.co' },
      { phone: '+380671234567' },
    ])
      expect(
        schema.safeParse({
          verticalId: vertical,
          sourceChannel: 'DJINNI',
          sourcerId: vertical,
          ...extra,
        }).success,
        JSON.stringify(extra),
      ).toBe(false);
  });
});
