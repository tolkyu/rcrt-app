import { describe, expect, it } from 'vitest';
import {
  offerBodyProblem,
  offerLineProblem,
  offerTemplateProblems,
  serverTemplateProblems,
} from '@/lib/offer-template-form';
import { parseEditorDocument } from '@/lib/rich-text-editor-document';

const body = (text: string) =>
  parseEditorDocument({
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: text ? [{ type: 'text', text }] : undefined,
      },
    ],
  });

describe('offer template form problems [OFFER-02]', () => {
  it.each([
    ['', 'required'],
    ['   ', 'required'],
    ['Вітаємо, {{ПІБ кандидата}}', null],
    ['{{оклад}}', 'unknownField'],
    ['{{посада', 'unknownField'],
    ['{{посада}}'.repeat(30), null],
    ['{{посада}}'.repeat(31), 'tooManyFields'],
    ['a\u0007b', 'invalidChars'],
  ])('body %j', (text, problem) => {
    expect(offerBodyProblem(body(text))).toBe(problem);
  });

  it.each([
    ['', 'required'],
    ['  ', 'required'],
    ['Компанія', null],
    ['a'.repeat(200), null],
    ['a'.repeat(201), 'tooLong'],
    ['a\u0007', 'invalidChars'],
  ])('line %j', (value, problem) => {
    expect(offerLineProblem(value)).toBe(problem);
  });

  it('keys problems by field and keeps only the failing ones', () => {
    expect(
      offerTemplateProblems({
        body: body('{{назва компанії}}'),
        companyName: '',
        signerTitle: 'Керівник',
      }),
    ).toEqual({ companyName: 'required' });
  });

  it('requires the company name only while the text uses it', () => {
    const values = { companyName: ' ', signerTitle: 'Керівник' };
    expect(offerTemplateProblems({ ...values, body: body('Текст') })).toEqual(
      {},
    );
    expect(
      offerTemplateProblems({ ...values, body: body('{{назва компанії}}') }),
    ).toEqual({ companyName: 'required' });
  });

  it('maps server field errors and ignores unknown paths', () => {
    expect(
      serverTemplateProblems([
        { path: 'body.body', code: 'unknown_field' },
        { path: 'body.body', code: 'too_many_fields' },
        { path: 'body.companyName', code: 'unsupported_char' },
        { path: 'body.signerTitle', code: 'too_big' },
        { path: 'body.expectedVersion', code: 'invalid_type' },
      ]),
    ).toEqual({
      body: 'unknownField',
      companyName: 'invalidChars',
      signerTitle: 'tooLong',
    });
  });
});
