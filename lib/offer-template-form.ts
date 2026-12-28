import type { ApiFieldError } from './api-client';
import { OFFER_TEMPLATE_LINE_MAX } from './offer-options';
import {
  hasTooManyOfferFields,
  offerTemplateRuns,
  unknownOfferTokens,
  usesOfferField,
} from './offer-template';
import type { EditorDocumentResult } from './rich-text-editor-document';
import { serverTextLength } from './text-length';
import { hasOnlyVisibleChars, hasVisibleChar } from './visible-text';

export const OFFER_TEMPLATE_FORM_FIELDS = [
  'body',
  'companyName',
  'signerTitle',
] as const;
export type OfferTemplateFormField =
  (typeof OFFER_TEMPLATE_FORM_FIELDS)[number];

export type OfferTemplateProblem =
  | 'required'
  | 'tooLong'
  | 'invalidChars'
  | 'unknownField'
  | 'tooManyFields'
  | 'bodyTooLarge'
  | 'invalidLink'
  | 'invalid';

export type OfferTemplateProblems = Partial<
  Record<OfferTemplateFormField, OfferTemplateProblem>
>;

const SERVER_CODES: Readonly<Record<string, OfferTemplateProblem>> = {
  required: 'required',
  too_small: 'required',
  too_big: 'tooLong',
  too_large: 'bodyTooLarge',
  invalid_chars: 'invalidChars',
  unsupported_char: 'invalidChars',
  invalid_link: 'invalidLink',
  unknown_field: 'unknownField',
  too_many_fields: 'tooManyFields',
};

export function offerLineProblem(value: string): OfferTemplateProblem | null {
  if (!hasOnlyVisibleChars(value)) return 'invalidChars';
  const length = serverTextLength(value);
  if (length === 0) return 'required';
  return length > OFFER_TEMPLATE_LINE_MAX ? 'tooLong' : null;
}

export function offerCompanyProblem(
  value: string,
  body: EditorDocumentResult,
): OfferTemplateProblem | null {
  const problem = offerLineProblem(value);
  if (problem !== 'required') return problem;
  return body.kind === 'valid' && usesOfferField(body.document, 'companyName')
    ? 'required'
    : null;
}

export function offerBodyProblem(
  body: EditorDocumentResult,
): OfferTemplateProblem | null {
  if (body.kind === 'invalid') {
    const codes = body.issues.map((issue) => SERVER_CODES[issue.message]);
    return codes.find(Boolean) ?? 'invalid';
  }
  if (!offerTemplateRuns(body.document).some(hasVisibleChar)) return 'required';
  if (unknownOfferTokens(body.document).length) return 'unknownField';
  return hasTooManyOfferFields(body.document) ? 'tooManyFields' : null;
}

export function offerTemplateProblems(values: {
  body: EditorDocumentResult;
  companyName: string;
  signerTitle: string;
}): OfferTemplateProblems {
  const found = {
    body: offerBodyProblem(values.body),
    companyName: offerCompanyProblem(values.companyName, values.body),
    signerTitle: offerLineProblem(values.signerTitle),
  };
  return Object.fromEntries(
    Object.entries(found).filter(([, problem]) => problem),
  );
}

export function serverTemplateProblems(
  errors: readonly ApiFieldError[],
): OfferTemplateProblems {
  const problems: OfferTemplateProblems = {};
  for (const { path, code } of errors) {
    const [, name] = path.split('.');
    const field = OFFER_TEMPLATE_FORM_FIELDS.find((item) => item === name);
    if (field) problems[field] ??= SERVER_CODES[code] ?? 'invalid';
  }
  return problems;
}
