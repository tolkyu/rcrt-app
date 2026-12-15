import {
  splitLinks,
  splitTags,
  type CandidateFormErrorCode,
  type CandidateFormErrors,
  type CandidateFormField,
  type CandidateFormValues,
  type CandidateSummaryState,
} from './candidate-form';
import type { RichTextDoc } from './schemas/rich-text';
import { kyivDate } from './kyiv-date';
import { createCandidateSchema } from './schemas/candidate-create';
import { parseSalaryAmount } from './vacancy-salary';

export interface CandidateFormContext {
  readonly sourcer: boolean;
  readonly now: Date;
}

export const PATH_FIELDS: Readonly<Record<string, CandidateFormField>> = {
  verticalId: 'verticalId',
  sourcerId: 'sourcerId',
  fullName: 'fullName',
  email: 'email',
  phone: 'phone',
  telegram: 'telegram',
  linkedinUrl: 'linkedinUrl',
  portfolioUrls: 'portfolio',
  location: 'location',
  currentCompany: 'currentCompany',
  currentTitle: 'currentTitle',
  expectedSalary: 'salaryAmount',
  summaryDoc: 'summary',
  tags: 'tags',
  sourceChannel: 'sourceChannel',
  consentGivenOn: 'consentGivenOn',
};

interface Issue {
  readonly path: readonly PropertyKey[];
  readonly message: string;
}

export function codeFor(
  field: CandidateFormField,
  issue: Issue,
): CandidateFormErrorCode {
  if (issue.message === 'invalid_chars') return 'invalidChars';
  switch (field) {
    case 'verticalId':
      return 'required';
    case 'sourcerId':
      return 'sourcerInvalid';
    case 'fullName':
      return 'nameLength';
    case 'email':
      return 'invalidEmail';
    case 'phone':
      return 'invalidPhone';
    case 'telegram':
      return 'invalidTelegram';
    case 'linkedinUrl':
      return 'invalidLinkedin';
    case 'portfolio':
      return issue.path.length === 1 ? 'portfolioMax' : 'invalidPortfolio';
    case 'tags':
      return issue.path.length === 1 ? 'tagsMax' : 'tagLength';
    case 'location':
    case 'currentCompany':
    case 'currentTitle':
      return 'tooLong';
    case 'salaryAmount':
    case 'salaryCurrency':
      return 'salaryPositive';
    case 'summary':
      return 'summaryInvalid';
    case 'consentGivenOn':
      return 'consentDate';
    case 'sourceChannel':
      return 'invalid';
  }
}

const textOrNull = (text: string) => (text.trim() === '' ? null : text.trim());

function profileBody(
  values: CandidateFormValues,
  summary: CandidateSummaryState,
  amountMinor: string | null,
) {
  return {
    fullName: values.fullName,
    email: textOrNull(values.email),
    phone: textOrNull(values.phone),
    telegram: textOrNull(values.telegram),
    linkedinUrl: textOrNull(values.linkedinUrl),
    portfolioUrls: splitLinks(values.portfolio),
    location: textOrNull(values.location),
    currentCompany: textOrNull(values.currentCompany),
    currentTitle: textOrNull(values.currentTitle),
    expectedSalary:
      amountMinor === null
        ? null
        : { amountMinor, currency: values.salaryCurrency },
    summaryDoc: summary.document,
    tags: splitTags(values.tags),
    sourceChannel: values.sourceChannel || null,
    consentGivenOn: values.consent ? values.consentGivenOn || null : null,
  };
}

export type CandidateProfileBody = ReturnType<typeof profileBody>;

export type CandidateCreateBody = CandidateProfileBody & {
  verticalId: string;
  sourcerId?: string;
};

export type CandidateParse =
  | { readonly ok: true; readonly body: CandidateCreateBody }
  | { readonly ok: false; readonly errors: CandidateFormErrors };

function readCandidateForm(
  values: CandidateFormValues,
  summary: CandidateSummaryState,
  { sourcer, now }: CandidateFormContext,
) {
  const errors: CandidateFormErrors = {};
  const salaryText = values.salaryAmount.trim();
  const salary = salaryText === '' ? null : parseSalaryAmount(salaryText);
  if (salary && !salary.ok) errors.salaryAmount = salary.error;
  if (values.fullName.trim() === '') errors.fullName = 'required';
  if (values.verticalId === '') errors.verticalId = 'required';
  if (sourcer && values.sourcerId === '') errors.sourcerId = 'sourcerRequired';
  if (values.consent && values.consentGivenOn === '')
    errors.consentGivenOn = 'consentRequired';
  else if (values.consent && values.consentGivenOn > kyivDate(now))
    errors.consentGivenOn = 'consentFuture';
  if (summary.invalid) errors.summary = 'summaryInvalid';

  const body: CandidateCreateBody = {
    verticalId: values.verticalId,
    ...(sourcer ? { sourcerId: values.sourcerId } : {}),
    ...profileBody(values, summary, salary?.ok ? salary.minor : null),
  };
  const result = createCandidateSchema.safeParse(body);
  if (!result.success)
    for (const issue of result.error.issues) {
      const field = PATH_FIELDS[String(issue.path[0])];
      if (field) errors[field] ??= codeFor(field, issue);
    }
  return { body, errors };
}

export function parseCandidateForm(
  values: CandidateFormValues,
  summary: CandidateSummaryState,
  context: CandidateFormContext,
): CandidateParse {
  const { body, errors } = readCandidateForm(values, summary, context);
  return Object.keys(errors).length > 0
    ? { ok: false, errors }
    : { ok: true, body };
}

const EDIT_KEYS = {
  fullName: ['fullName'],
  email: ['email'],
  phone: ['phone'],
  telegram: ['telegram'],
  linkedinUrl: ['linkedinUrl'],
  portfolioUrls: ['portfolio'],
  location: ['location'],
  currentCompany: ['currentCompany'],
  currentTitle: ['currentTitle'],
  expectedSalary: ['salaryAmount', 'salaryCurrency'],
  tags: ['tags'],
  sourceChannel: ['sourceChannel'],
  consentGivenOn: ['consent', 'consentGivenOn'],
} as const satisfies Partial<
  Record<keyof CandidateProfileBody, readonly (keyof CandidateFormValues)[]>
>;

export type CandidatePatch = Partial<CandidateProfileBody> & {
  expectedVersion: number;
};

export interface CandidateBaseline {
  readonly version: number;
  readonly values: CandidateFormValues;
  readonly summary: RichTextDoc | null;
}

export type CandidateEditParse =
  | { readonly ok: true; readonly body: CandidatePatch | null }
  | { readonly ok: false; readonly errors: CandidateFormErrors };

const comparable = (value: string | boolean) =>
  typeof value === 'string' ? value.trim() : value;

export function parseCandidateEdit(
  values: CandidateFormValues,
  summary: CandidateSummaryState,
  baseline: CandidateBaseline,
  now: Date,
): CandidateEditParse {
  const read = readCandidateForm(values, summary, { sourcer: false, now });
  const keys: (keyof CandidateProfileBody)[] = [];
  const fields = new Set<string>();
  for (const [key, names] of Object.entries(EDIT_KEYS)) {
    if (
      names.every(
        (name) =>
          comparable(values[name]) === comparable(baseline.values[name]),
      )
    )
      continue;
    keys.push(key as keyof typeof EDIT_KEYS);
    for (const name of names) fields.add(name);
  }
  if (
    summary.invalid ||
    JSON.stringify(summary.document) !== JSON.stringify(baseline.summary)
  ) {
    keys.push('summaryDoc');
    fields.add('summary');
  }
  const errors: CandidateFormErrors = Object.fromEntries(
    Object.entries(read.errors).filter(([field]) => fields.has(field)),
  );
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  if (keys.length === 0) return { ok: true, body: null };
  return {
    ok: true,
    body: {
      expectedVersion: baseline.version,
      ...Object.fromEntries(keys.map((key) => [key, read.body[key]])),
    },
  };
}
