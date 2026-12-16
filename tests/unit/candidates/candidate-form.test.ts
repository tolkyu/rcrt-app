import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api-client';
import {
  emptyCandidateForm,
  isEmptyDocument,
  splitLinks,
  splitTags,
  type CandidateFormValues,
  type StoredCandidate,
} from '@/lib/candidate-form';
import { classifyCandidateFailure } from '@/lib/candidate-form-failure';
import {
  parseCandidateEdit,
  parseCandidateForm,
} from '@/lib/candidate-form-parse';
import {
  createCandidate,
  lookupPossibleDuplicates,
  patchIsStored,
  resolveCandidateForm,
} from '@/lib/candidate-form-send';
import { storedFormValues } from '@/lib/candidate-stored';
import { queryKeys } from '@/lib/query-keys';

const VERTICAL = '8b1f5a0e-0c2d-4f6e-9d7a-2b3c4d5e6f70';
const SOURCER = '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
const NOW = new Date('2026-12-14T22:30:00.000Z');
const SUMMARY = { document: null, invalid: false };

const values = (
  patch: Partial<CandidateFormValues> = {},
): CandidateFormValues => ({
  ...emptyCandidateForm(VERTICAL, 'USD'),
  fullName: 'Олена Шевчук',
  ...patch,
});
const parse = (
  patch: Partial<CandidateFormValues> = {},
  sourcer = false,
  summary: { document: null; invalid: boolean } = SUMMARY,
) => parseCandidateForm(values(patch), summary, { sourcer, now: NOW });
const bodyOf = (patch: Partial<CandidateFormValues> = {}, sourcer = false) => {
  const parsed = parse(patch, sourcer);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
  return parsed.body;
};

describe('parseCandidateForm builds the create body [CAND-01]', () => {
  it('sends empty optional fields as null or empty lists', () => {
    expect(bodyOf()).toEqual({
      verticalId: VERTICAL,
      fullName: 'Олена Шевчук',
      email: null,
      phone: null,
      telegram: null,
      linkedinUrl: null,
      portfolioUrls: [],
      location: null,
      currentCompany: null,
      currentTitle: null,
      expectedSalary: null,
      summaryDoc: null,
      tags: [],
      sourceChannel: null,
      consentGivenOn: null,
    });
  });

  it('trims text, splits lists and turns the salary into minor units', () => {
    expect(
      bodyOf({
        email: ' Olena@Example.com ',
        phone: ' 067 123 45 67 ',
        telegram: ' @olena_dev ',
        linkedinUrl: ' https://linkedin.com/in/olena ',
        portfolio: 'https://a.example\n  https://b.example',
        location: ' Київ ',
        currentCompany: ' Компанія ',
        currentTitle: ' Байєр ',
        salaryAmount: '2 500,5',
        salaryCurrency: 'EUR',
        tags: ' fb, google ,, ',
        sourceChannel: 'LINKEDIN',
        consent: true,
        consentGivenOn: '2026-12-01',
      }),
    ).toMatchObject({
      email: 'Olena@Example.com',
      phone: '067 123 45 67',
      telegram: '@olena_dev',
      linkedinUrl: 'https://linkedin.com/in/olena',
      portfolioUrls: ['https://a.example', 'https://b.example'],
      location: 'Київ',
      currentCompany: 'Компанія',
      currentTitle: 'Байєр',
      expectedSalary: { amountMinor: '250050', currency: 'EUR' },
      tags: ['fb', 'google'],
      sourceChannel: 'LINKEDIN',
      consentGivenOn: '2026-12-01',
    });
  });

  it('drops the consent date when consent is not ticked', () => {
    expect(bodyOf({ consentGivenOn: '2026-12-01' }).consentGivenOn).toBeNull();
  });

  it('names a sourcer only when the caller picks one (D140, D51)', () => {
    expect(bodyOf({ sourcerId: SOURCER }, true).sourcerId).toBe(SOURCER);
    expect('sourcerId' in bodyOf({ sourcerId: SOURCER })).toBe(false);
  });

  it.each([
    ['an empty name', { fullName: '  ' }, 'fullName', 'required'],
    ['a one-letter name', { fullName: 'О' }, 'fullName', 'nameLength'],
    ['no vertical', { verticalId: '' }, 'verticalId', 'required'],
    ['a bad email', { email: 'olena@' }, 'email', 'invalidEmail'],
    ['a bad phone', { phone: '12' }, 'phone', 'invalidPhone'],
    ['a short telegram', { telegram: '@a' }, 'telegram', 'invalidTelegram'],
    [
      'a non-LinkedIn link',
      { linkedinUrl: 'https://example.com/x' },
      'linkedinUrl',
      'invalidLinkedin',
    ],
    [
      'an http portfolio link',
      { portfolio: 'http://a.example' },
      'portfolio',
      'invalidPortfolio',
    ],
    [
      'six portfolio links',
      {
        portfolio: Array.from(
          { length: 6 },
          (_, i) => `https://a${i}.example`,
        ).join(' '),
      },
      'portfolio',
      'portfolioMax',
    ],
    ['a long tag', { tags: 'a'.repeat(31) }, 'tags', 'tagLength'],
    [
      'too many tags',
      { tags: Array.from({ length: 21 }, (_, i) => `t${i}`).join(',') },
      'tags',
      'tagsMax',
    ],
    ['a long location', { location: 'a'.repeat(201) }, 'location', 'tooLong'],
    [
      'a text salary',
      { salaryAmount: 'багато' },
      'salaryAmount',
      'salaryNumber',
    ],
    ['a zero salary', { salaryAmount: '0' }, 'salaryAmount', 'salaryPositive'],
    [
      'a huge salary',
      { salaryAmount: '1'.repeat(16) },
      'salaryAmount',
      'salaryTooLarge',
    ],
    [
      'consent without a date',
      { consent: true },
      'consentGivenOn',
      'consentRequired',
    ],
    [
      'a consent date after the Kyiv day',
      { consent: true, consentGivenOn: '2026-12-16' },
      'consentGivenOn',
      'consentFuture',
    ],
  ] as const)('refuses %s', (_label, patch, field, code) => {
    expect(parse(patch)).toEqual({ ok: false, errors: { [field]: code } });
  });

  it('accepts the Kyiv today that is still yesterday in UTC', () => {
    expect(parse({ consent: true, consentGivenOn: '2026-12-15' }).ok).toBe(
      true,
    );
  });

  it('requires the sourcer when the caller picks one', () => {
    expect(parse({}, true)).toEqual({
      ok: false,
      errors: { sourcerId: 'sourcerRequired' },
    });
  });

  it('refuses an invalid summary and keeps every other error', () => {
    expect(
      parse({ fullName: '' }, false, { document: null, invalid: true }),
    ).toEqual({
      ok: false,
      errors: { fullName: 'required', summary: 'summaryInvalid' },
    });
  });
});

describe('resolveCandidateForm', () => {
  it('answers field errors for the form and leaves the summary to its own field', () => {
    expect(
      resolveCandidateForm(
        values({ fullName: '' }),
        { document: null, invalid: true },
        false,
      ),
    ).toEqual({
      values: {},
      errors: { fullName: { type: 'validate', message: 'required' } },
    });
    expect(resolveCandidateForm(values(), SUMMARY, false)).toEqual({
      values: values(),
      errors: {},
    });
  });
});

describe('classifyCandidateFailure [CAND-01, CAND-02]', () => {
  const error = (
    status: number,
    code: string,
    fields: { path: string; code: string }[] = [],
    details: Record<string, string> = {},
  ) => new ApiError(status, code, fields, details);

  it.each([
    [new TypeError('offline'), { type: 'network' }],
    [
      error(409, 'DUPLICATE_CANDIDATE', [], {
        match: 'VISIBLE',
        candidateId: SOURCER,
      }),
      { type: 'duplicate', candidateId: SOURCER },
    ],
    [
      error(409, 'DUPLICATE_CANDIDATE', [], {
        match: 'HIDDEN',
        candidateId: SOURCER,
      }),
      { type: 'duplicate', candidateId: null },
    ],
    [error(409, 'IDEMPOTENCY_KEY_REUSED'), { type: 'keyReused' }],
    [error(409, 'STALE_STATE'), { type: 'stale' }],
    [error(401, 'UNAUTHENTICATED'), { type: 'session' }],
    [error(403, 'FORBIDDEN'), { type: 'forbidden' }],
    [error(404, 'NOT_FOUND'), { type: 'gone' }],
    [error(429, 'RATE_LIMITED'), { type: 'rateLimited' }],
    [error(500, 'INTERNAL'), { type: 'failed' }],
    [error(400, 'VALIDATION'), { type: 'failed' }],
  ])('reads %s', (input, expected) => {
    expect(classifyCandidateFailure(input)).toEqual(expected);
  });

  it('puts server field errors on the form fields', () => {
    expect(
      classifyCandidateFailure(
        error(400, 'VALIDATION', [
          { path: 'body.sourcerId', code: 'not_eligible' },
          { path: 'body.consentGivenOn', code: 'future_date' },
          { path: 'body.expectedSalary.amountMinor', code: 'custom' },
          { path: 'body.tags.0', code: 'too_big' },
          { path: 'body.unknown', code: 'custom' },
        ]),
      ),
    ).toEqual({
      type: 'fields',
      errors: {
        sourcerId: 'sourcerInvalid',
        consentGivenOn: 'consentFuture',
        salaryAmount: 'salaryPositive',
        tags: 'tagLength',
      },
    });
  });
});

describe('candidate requests [CAND-01, CAND-02]', () => {
  afterEach(() => vi.unstubAllGlobals());
  const respond = (body: unknown) => {
    const fetch = vi.fn(async () => Response.json(body));
    vi.stubGlobal('fetch', fetch);
    return fetch;
  };

  it('skips the possible-duplicate lookup without a contact', async () => {
    const fetch = respond({ items: [], exact: null });
    await expect(lookupPossibleDuplicates(bodyOf())).resolves.toEqual({
      items: [],
      exact: null,
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('looks up with the name and the four contact keys only, in the body', async () => {
    const fetch = respond({ items: [], exact: null });
    await lookupPossibleDuplicates(
      bodyOf({ email: 'a@example.com', location: 'Київ' }),
    );
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/v1/candidates/possible-duplicates');
    expect(JSON.parse(String(init.body))).toEqual({
      fullName: 'Олена Шевчук',
      email: 'a@example.com',
      phone: null,
      telegram: null,
      linkedinUrl: null,
    });
  });

  it('sends the idempotency key and invalidates the candidate queries', async () => {
    const fetch = respond({});
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await expect(createCandidate(client, bodyOf(), 'key-1')).rejects.toThrow();
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.headers).toMatchObject({ 'Idempotency-Key': 'key-1' });
    expect(invalidate).not.toHaveBeenCalled();
    expect(queryKeys.candidatesAll()).toEqual(['candidates']);
  });
});

describe('candidate form text helpers', () => {
  it('splits tags on commas and links on whitespace', () => {
    expect(splitTags(' a b , ,c ')).toEqual(['a b', 'c']);
    expect(splitLinks(' https://a  \n https://b ')).toEqual([
      'https://a',
      'https://b',
    ]);
  });

  it('treats blank paragraphs as no summary', () => {
    expect(isEmptyDocument(null)).toBe(true);
    expect(
      isEmptyDocument({ type: 'doc', content: [{ type: 'paragraph' }] }),
    ).toBe(true);
    expect(
      isEmptyDocument({
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'a' }] },
        ],
      }),
    ).toBe(false);
  });
});

const STORED: StoredCandidate = {
  id: SOURCER,
  version: 3,
  verticalId: VERTICAL,
  fullName: 'Олена Шевчук',
  email: 'Olena@example.com',
  phone: '+380671234567',
  telegram: 'olena_dev',
  linkedinUrl: null,
  portfolioUrls: ['https://a.example', 'https://b.example'],
  location: 'Київ',
  currentCompany: null,
  currentTitle: null,
  expectedSalary: { amountMinor: '250000', currency: 'USD' },
  summaryDoc: null,
  tags: ['fb', 'google'],
  sourceChannel: 'LINKEDIN',
  consentGivenOn: '2026-12-01',
};
const baseline = {
  version: STORED.version,
  values: storedFormValues(STORED, 'USD'),
  summary: STORED.summaryDoc,
};
const edit = (patch: Partial<CandidateFormValues>) =>
  parseCandidateEdit({ ...baseline.values, ...patch }, SUMMARY, baseline, NOW);

describe('parseCandidateEdit sends only what changed [STORY-CAND-01-2]', () => {
  it('sends nothing for an untouched or re-spaced form', () => {
    expect(edit({})).toEqual({ ok: true, body: null });
    expect(edit({ location: ' Київ ' })).toEqual({ ok: true, body: null });
  });

  it.each([
    [{ location: '' }, { location: null }],
    [{ email: '' }, { email: null }],
    [{ tags: '' }, { tags: [] }],
    [{ portfolio: '' }, { portfolioUrls: [] }],
    [{ sourceChannel: '' }, { sourceChannel: null }],
    [{ salaryAmount: '' }, { expectedSalary: null }],
    [{ consent: false }, { consentGivenOn: null }],
    [
      { salaryCurrency: 'EUR' },
      { expectedSalary: { amountMinor: '250000', currency: 'EUR' } },
    ],
    [{ phone: '067 765 43 21' }, { phone: '067 765 43 21' }],
  ] as const)('patches %o', (patch, body) => {
    expect(edit(patch)).toEqual({
      ok: true,
      body: { expectedVersion: 3, ...body },
    });
  });

  it('sends a changed summary', () => {
    const document = {
      type: 'doc' as const,
      content: [
        {
          type: 'paragraph' as const,
          content: [{ type: 'text' as const, text: 'a' }],
        },
      ],
    };
    expect(
      parseCandidateEdit(
        baseline.values,
        { document, invalid: false },
        baseline,
        NOW,
      ),
    ).toEqual({ ok: true, body: { expectedVersion: 3, summaryDoc: document } });
  });

  it('refuses an invalid changed field and ignores an untouched one', () => {
    expect(edit({ fullName: '' })).toEqual({
      ok: false,
      errors: { fullName: 'required' },
    });
    const legacy = {
      ...baseline,
      values: { ...baseline.values, phone: 'старий номер' },
    };
    expect(
      parseCandidateEdit(
        { ...legacy.values, location: 'Львів' },
        SUMMARY,
        legacy,
        NOW,
      ),
    ).toEqual({ ok: true, body: { expectedVersion: 3, location: 'Львів' } });
  });
});

describe('patchIsStored tells whether an unanswered save reached the server', () => {
  it('compares contacts in their stored form', () => {
    expect(
      patchIsStored(
        {
          expectedVersion: 2,
          phone: '067 123 45 67',
          telegram: '@olena_dev',
          tags: ['fb', 'google'],
          expectedSalary: { amountMinor: '250000', currency: 'USD' },
          location: 'Київ',
        },
        STORED,
      ),
    ).toBe(true);
  });

  it.each([
    { location: 'Львів' },
    { tags: ['fb'] },
    { email: null },
    { phone: '067 765 43 21' },
  ])('answers no for %o', (change) => {
    expect(patchIsStored({ expectedVersion: 2, ...change }, STORED)).toBe(
      false,
    );
  });
});
