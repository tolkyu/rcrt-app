import { describe, expect, it } from 'vitest';
import { updateCandidateSchema } from '@/lib/schemas/candidate-edit';
import { EVENT_PAYLOADS } from '@/server/events';
import type { CandidateEditRow } from '@/server/repositories/candidate-edit';
import { planCandidateEdit } from '@/server/services/candidate-edit';

const parse = (input: unknown) => updateCandidateSchema.parse(input);
const issues = (input: unknown) => {
  const result = updateCandidateSchema.safeParse(input);
  return result.success
    ? []
    : result.error.issues.map((i) => `${i.path.join('.')}:${i.code}`);
};

const row: CandidateEditRow = {
  id: '2f6c1e0a-5d8b-4c7e-9a31-0b7d4e8f1a22',
  verticalId: '8b1f5a0e-0c2d-4f6e-9d7a-2b3c4d5e6f70',
  sourcerId: '7a2e9c11-3b4d-4e5f-8a6b-1c2d3e4f5a60',
  ownerId: '7a2e9c11-3b4d-4e5f-8a6b-1c2d3e4f5a60',
  formerEmployee: false,
  formerEmployeeLeftOn: null,
  version: 3,
  fullName: 'Олена Шевчук',
  email: 'Olena@Example.com',
  emailNormalized: 'olena@example.com',
  phone: '+380671234567',
  phoneE164: '+380671234567',
  telegram: '@olena_sh',
  telegramNormalized: 'olena_sh',
  linkedinUrl: 'https://www.linkedin.com/in/olena-shevchuk',
  linkedinNormalized: 'linkedin.com/in/olena-shevchuk',
  portfolioUrls: ['https://olena.dev/'],
  location: 'Київ',
  currentCompany: null,
  currentTitle: 'Медіабаєр',
  expectedSalaryMinor: 5000000n,
  expectedSalaryCurrency: 'USD',
  summaryDoc: null,
  tags: ['Facebook Ads'],
  sourceChannel: 'LINKEDIN',
  consentGivenOn: '2026-11-20',
  canEdit: true,
  canDelete: false,
};

describe('edit candidate contract [CAND-01-2]', () => {
  it('needs the version and at least one field', () => {
    expect(issues({ location: 'Львів' })).toEqual([
      'expectedVersion:invalid_type',
    ]);
    expect(issues({ expectedVersion: 1 })).toEqual([':custom']);
    expect(issues({ expectedVersion: 0, location: 'Львів' })).toEqual([
      'expectedVersion:too_small',
    ]);
  });

  it.each([
    'verticalId',
    'sourcerId',
    'ownerId',
    'createdBy',
    'publicNo',
    'formerEmployee',
    'lastActivityAt',
    'version',
  ])('rejects the immutable key %s', (key) => {
    expect(
      issues({ expectedVersion: 1, location: 'Львів', [key]: 'x' }),
    ).toEqual([':unrecognized_keys']);
  });

  it('keeps an omitted field out of the parsed body and a null as a clear', () => {
    const parsed = parse({
      expectedVersion: 2,
      currentCompany: null,
      phone: '067 123 45 67',
    });
    expect(Object.keys(parsed).sort()).toEqual([
      'currentCompany',
      'expectedVersion',
      'phone',
    ]);
    expect(parsed.currentCompany).toBeNull();
    expect(parsed.phone?.key).toBe('+380671234567');
  });

  it('refuses to clear the name and applies the create rules to values', () => {
    expect(issues({ expectedVersion: 1, fullName: null })).toEqual([
      'fullName:invalid_type',
    ]);
    expect(issues({ expectedVersion: 1, phone: '123' })).toEqual([
      'phone:custom',
    ]);
    expect(
      issues({ expectedVersion: 1, linkedinUrl: 'http://linkedin.com/in/x1' }),
    ).toEqual(['linkedinUrl:custom']);
  });
});

describe('planCandidateEdit [CAND-01-2, D139]', () => {
  it('is empty when every value equals the stored one, however it is spelled', () => {
    const plan = planCandidateEdit(
      row,
      parse({
        expectedVersion: 3,
        fullName: ' Олена  Шевчук ',
        email: 'Olena@Example.com',
        phone: '(067) 123-45-67',
        telegram: 't.me/olena_sh',
        linkedinUrl: 'https://linkedin.com/in/olena-shevchuk/',
        portfolioUrls: ['https://olena.dev'],
        expectedSalary: { amountMinor: '5000000', currency: 'USD' },
        tags: ['Facebook  Ads', 'facebook ads'],
        location: 'Київ',
        currentCompany: null,
        sourceChannel: 'LINKEDIN',
        consentGivenOn: '2026-11-20',
        summaryDoc: null,
      }),
    );
    expect(plan.fields).toEqual([]);
    expect(plan.changes).toEqual({});
  });

  it('lists the changed field names in a fixed order with before and after values', () => {
    const plan = planCandidateEdit(
      row,
      parse({
        expectedVersion: 3,
        tags: ['Facebook Ads', 'Арбітраж'],
        phone: '+380509998877',
        location: 'Київ',
      }),
    );
    expect(plan.fields).toEqual(['phone', 'tags']);
    expect(plan.before).toEqual({
      phone: '+380671234567',
      tags: ['Facebook Ads'],
    });
    expect(plan.after).toEqual({
      phone: '+380509998877',
      tags: ['Facebook Ads', 'Арбітраж'],
    });
    expect(plan.changes).toMatchObject({
      phone: '+380509998877',
      phoneE164: '+380509998877',
      tags: ['Facebook Ads', 'Арбітраж'],
      searchContacts: 'olena@example.com 380509998877 olena_sh',
    });
    expect(plan.changes).not.toHaveProperty('location');
  });

  it('writes both the value and the key of a contact, and nulls both on a clear', () => {
    const plan = planCandidateEdit(
      row,
      parse({ expectedVersion: 3, email: null, telegram: '@Olena_New' }),
    );
    expect(plan.fields).toEqual(['email', 'telegram']);
    expect(plan.changes).toMatchObject({
      email: null,
      emailNormalized: null,
      telegram: '@Olena_New',
      telegramNormalized: 'olena_new',
      searchContacts: '380671234567 olena_new',
    });
  });

  it('treats a re-cased email as a change of the stored value only', () => {
    const plan = planCandidateEdit(
      row,
      parse({ expectedVersion: 3, email: 'olena@example.com' }),
    );
    expect(plan.fields).toEqual(['email']);
    expect(plan.changes).toMatchObject({
      email: 'olena@example.com',
      emailNormalized: 'olena@example.com',
    });
  });

  it('keeps the search name in step with a renamed candidate', () => {
    const plan = planCandidateEdit(
      row,
      parse({ expectedVersion: 3, fullName: 'Олена Коваль' }),
    );
    expect(plan.changes).toMatchObject({
      fullName: 'Олена Коваль',
      searchName: 'олена коваль',
    });
  });

  it('changes and clears the expected salary as one unit', () => {
    const changed = planCandidateEdit(
      row,
      parse({
        expectedVersion: 3,
        expectedSalary: { amountMinor: '600000', currency: 'EUR' },
      }),
    );
    expect(changed.before).toEqual({
      expectedSalary: { amountMinor: '5000000', currency: 'USD' },
    });
    expect(changed.changes).toEqual({
      expectedSalaryMinor: 600000n,
      expectedSalaryCurrency: 'EUR',
    });
    const cleared = planCandidateEdit(
      row,
      parse({ expectedVersion: 3, expectedSalary: null }),
    );
    expect(cleared.changes).toEqual({
      expectedSalaryMinor: null,
      expectedSalaryCurrency: null,
    });
  });

  it('compares the stored rich-text document by value', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Досвід' }] },
      ],
    };
    const stored = { ...row, summaryDoc: doc };
    expect(
      planCandidateEdit(stored, parse({ expectedVersion: 3, summaryDoc: doc }))
        .fields,
    ).toEqual([]);
    expect(
      planCandidateEdit(stored, parse({ expectedVersion: 3, summaryDoc: null }))
        .fields,
    ).toEqual(['summaryDoc']);
  });
});

describe('candidate.updated event payload [D139, SEC-CORE-07]', () => {
  it('carries field names only', () => {
    expect(
      EVENT_PAYLOADS['candidate.updated'].parse({ fields: ['phone', 'tags'] }),
    ).toEqual({ fields: ['phone', 'tags'] });
  });

  it.each([
    [{ fields: [] }],
    [{ fields: ['verticalId'] }],
    [{ fields: ['phone'], before: '+380' }],
  ])('rejects %j', (payload) => {
    expect(EVENT_PAYLOADS['candidate.updated'].safeParse(payload).success).toBe(
      false,
    );
  });
});

describe('planCandidateEdit with a stored summary that fails the editor schema [CAND-01-2]', () => {
  const legacy = { legacy: true, html: '<p>Досвід</p>' };

  it.each([
    [
      'a replacement document',
      {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Новий опис' }],
          },
        ],
      },
    ],
    ['a clear', null],
  ])('treats %s as a change instead of throwing', (_name, summaryDoc) => {
    const plan = planCandidateEdit(
      { ...row, summaryDoc: legacy },
      parse({ expectedVersion: 3, summaryDoc }),
    );
    expect(plan.fields).toEqual(['summaryDoc']);
    expect(plan.before).toEqual({ summaryDoc: legacy });
    expect(plan.changes).toEqual({ summaryDoc });
  });

  it('keeps a legacy summary untouched when the patch does not carry it', () => {
    const plan = planCandidateEdit(
      { ...row, summaryDoc: legacy },
      parse({ expectedVersion: 3, location: 'Львів' }),
    );
    expect(plan.fields).toEqual(['location']);
  });
});
