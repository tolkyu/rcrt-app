import type { RichTextDoc } from './schemas/rich-text';

export const CANDIDATE_FORM_FIELDS = [
  'verticalId',
  'sourcerId',
  'fullName',
  'sourceChannel',
  'tags',
  'email',
  'phone',
  'telegram',
  'linkedinUrl',
  'portfolio',
  'location',
  'currentCompany',
  'currentTitle',
  'salaryAmount',
  'salaryCurrency',
  'summary',
  'consentGivenOn',
] as const;
export type CandidateFormField = (typeof CANDIDATE_FORM_FIELDS)[number];

export interface CandidateFormValues {
  verticalId: string;
  sourcerId: string;
  fullName: string;
  sourceChannel: string;
  tags: string;
  email: string;
  phone: string;
  telegram: string;
  linkedinUrl: string;
  portfolio: string;
  location: string;
  currentCompany: string;
  currentTitle: string;
  salaryAmount: string;
  salaryCurrency: string;
  consent: boolean;
  consentGivenOn: string;
}

export interface CandidateSummaryState {
  readonly document: RichTextDoc | null;
  readonly invalid: boolean;
}

export type CandidateFormErrorCode =
  | 'required'
  | 'nameLength'
  | 'invalidChars'
  | 'tooLong'
  | 'invalidEmail'
  | 'invalidPhone'
  | 'invalidTelegram'
  | 'invalidLinkedin'
  | 'invalidPortfolio'
  | 'portfolioMax'
  | 'tagLength'
  | 'tagsMax'
  | 'salaryNumber'
  | 'salaryTooLarge'
  | 'salaryPositive'
  | 'consentRequired'
  | 'consentDate'
  | 'consentFuture'
  | 'sourcerRequired'
  | 'sourcerInvalid'
  | 'summaryInvalid'
  | 'invalid';

export type CandidateFormErrors = Partial<
  Record<CandidateFormField, CandidateFormErrorCode>
>;

export const candidateFieldId = (field: CandidateFormField) =>
  `candidate-${field}`;

export function emptyCandidateForm(
  verticalId: string,
  salaryCurrency: string,
): CandidateFormValues {
  return {
    verticalId,
    sourcerId: '',
    fullName: '',
    sourceChannel: '',
    tags: '',
    email: '',
    phone: '',
    telegram: '',
    linkedinUrl: '',
    portfolio: '',
    location: '',
    currentCompany: '',
    currentTitle: '',
    salaryAmount: '',
    salaryCurrency,
    consent: false,
    consentGivenOn: '',
  };
}

export const splitTags = (text: string) =>
  text
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);

export const splitLinks = (text: string) => text.split(/\s+/).filter(Boolean);

export function isEmptyDocument(document: RichTextDoc | null): boolean {
  return (
    document === null ||
    document.content.every(
      (node) => node.type === 'paragraph' && !node.content?.length,
    )
  );
}

export interface StoredCandidate {
  readonly id: string;
  readonly version: number;
  readonly verticalId: string;
  readonly fullName: string;
  readonly email: string | null;
  readonly phone: string | null;
  readonly telegram: string | null;
  readonly linkedinUrl: string | null;
  readonly portfolioUrls: readonly string[];
  readonly location: string | null;
  readonly currentCompany: string | null;
  readonly currentTitle: string | null;
  readonly expectedSalary: {
    readonly amountMinor: string;
    readonly currency: string;
  } | null;
  readonly summaryDoc: RichTextDoc | null;
  readonly tags: readonly string[];
  readonly sourceChannel: string | null;
  readonly consentGivenOn: string | null;
}
