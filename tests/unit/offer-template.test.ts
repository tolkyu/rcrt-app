import { describe, expect, it } from 'vitest';
import {
  OFFER_TEMPLATE_FIELDS,
  OFFER_TEMPLATE_MAX_FIELDS,
  hasTooManyOfferFields,
  fillOfferTemplate,
  offerTemplateToken,
  unknownOfferTokens,
  type OfferTemplateField,
  type OfferTemplateValues,
} from '@/lib/offer-template';
import type { RichTextDoc } from '@/lib/schemas/rich-text';

const fields = Object.keys(OFFER_TEMPLATE_FIELDS) as OfferTemplateField[];
const values = Object.fromEntries(
  fields.map((field) => [field, `<${field}>`]),
) as OfferTemplateValues;

const paragraph = (...texts: string[]): RichTextDoc => ({
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      content: texts.map((text) => ({ type: 'text', text })),
    },
  ],
});
const filled = (doc: RichTextDoc, data: OfferTemplateValues = values) =>
  JSON.stringify(fillOfferTemplate(doc, data));

describe('offer template tokens', () => {
  it.each(fields)('fills %s', (field) => {
    const doc = paragraph(`a ${offerTemplateToken(field)} b`);
    expect(unknownOfferTokens(doc)).toEqual([]);
    expect(fillOfferTemplate(doc, values)).toEqual(paragraph(`a <${field}> b`));
  });

  it('accepts typed spaces inside a token, no-break ones included', () => {
    const doc = paragraph('{{ дата\u00a0 виходу }}');
    expect(unknownOfferTokens(doc)).toEqual([]);
    expect(fillOfferTemplate(doc, values)).toEqual(paragraph('<startDate>'));
  });

  it('fills a token split over marked nodes with the first mark', () => {
    const doc: RichTextDoc = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Для {{ПІБ ', marks: [{ type: 'bold' }] },
            { type: 'text', text: 'канди' },
            { type: 'text', text: 'дата}}, {{посада}}' },
          ],
        },
      ],
    };
    expect(unknownOfferTokens(doc)).toEqual([]);
    expect(fillOfferTemplate(doc, values).content[0]).toEqual({
      type: 'paragraph',
      content: [
        {
          type: 'text',
          text: 'Для <candidateName>',
          marks: [{ type: 'bold' }],
        },
        { type: 'text', text: ', <position>' },
      ],
    });
  });

  it('fills headings and both list kinds', () => {
    const inner = {
      type: 'paragraph' as const,
      content: [{ type: 'text' as const, text: '{{посада}}' }],
    };
    const item = { type: 'listItem' as const, content: [inner] };
    const out = filled({
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: inner.content },
        { type: 'bulletList', content: [item] },
        { type: 'orderedList', content: [item] },
      ],
    });
    expect(out.match(/<position>/g)).toHaveLength(3);
  });

  it('never expands token syntax that arrives in a value', () => {
    const out = fillOfferTemplate(
      paragraph('{{ПІБ кандидата}}, {{зарплата}}'),
      {
        ...values,
        candidateName: '{{зарплата}} {{невідоме}} $& $1',
        salary: '100',
      },
    );
    expect(out).toEqual(paragraph('{{зарплата}} {{невідоме}} $& $1, 100'));
  });

  it('drops a node left empty by a missing optional value', () => {
    const out = fillOfferTemplate(paragraph('{{додаткові умови}}'), {
      ...values,
      additionalTerms: '',
    });
    expect(out.content[0]).toEqual({ type: 'paragraph', content: [] });
  });

  it.each([
    ['{{бонус}}', ['{{бонус}}']],
    ['{{}}', ['{{}}']],
    ['{{Посада}}', ['{{Посада}}']],
    ['{{constructor}}', ['{{constructor}}']],
    ['{{посада}', ['{{']],
    ['посада}}', ['}}']],
    ['{{ {{посада}} }}', ['{{', '}}']],
  ])('refuses %s', (text, unknown) => {
    expect(unknownOfferTokens(paragraph(text))).toEqual(unknown);
  });

  it('refuses a token broken by a line break', () => {
    expect(
      unknownOfferTokens({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: '{{поса' },
              { type: 'hardBreak' },
              { type: 'text', text: 'да}}' },
            ],
          },
        ],
      }),
    ).toEqual(['{{', '}}']);
  });
});

describe('offer template field limit', () => {
  const repeated = (count: number) =>
    paragraph(offerTemplateToken('additionalTerms').repeat(count));

  it('accepts the limit and refuses one more', () => {
    expect(hasTooManyOfferFields(repeated(OFFER_TEMPLATE_MAX_FIELDS))).toBe(
      false,
    );
    expect(hasTooManyOfferFields(repeated(OFFER_TEMPLATE_MAX_FIELDS + 1))).toBe(
      true,
    );
  });

  it('counts fields across blocks and lists', () => {
    const token = offerTemplateToken('salary');
    const line = repeated(1).content[0] as Extract<
      RichTextDoc['content'][number],
      { type: 'paragraph' }
    >;
    const items = Array.from({ length: OFFER_TEMPLATE_MAX_FIELDS }, () => ({
      type: 'listItem' as const,
      content: [line],
    }));
    const doc: RichTextDoc = {
      type: 'doc',
      content: [{ type: 'bulletList', content: items }],
    };
    expect(hasTooManyOfferFields(doc)).toBe(false);
    doc.content.push(...paragraph(token).content);
    expect(hasTooManyOfferFields(doc)).toBe(true);
  });
});
