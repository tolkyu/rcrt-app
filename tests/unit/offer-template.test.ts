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
  usesOfferField,
} from '@/lib/offer-template';
import {
  DEFAULT_OFFER_BODY,
  DEFAULT_OFFER_SIGNER_TITLE,
} from '@/lib/offer-template-default';
import { richTextDocSchema } from '@/lib/schemas/rich-text';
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
    const out = fillOfferTemplate(paragraph('{{дата листа}}'), {
      ...values,
      letterDate: '',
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

describe('blank additional terms leave no gap [OFFER-02]', () => {
  const token = offerTemplateToken('additionalTerms');
  const text = (value: string) => ({
    type: 'paragraph' as const,
    content: [{ type: 'text' as const, text: value }],
  });
  const doc: RichTextDoc = {
    type: 'doc',
    content: [
      text('до'),
      text(` ${token} `),
      {
        type: 'bulletList',
        content: [{ type: 'listItem', content: [text(token)] }],
      },
      text(`Умови: ${token}`),
      {
        type: 'bulletList',
        content: [
          { type: 'listItem', content: [text('пункт')] },
          { type: 'listItem', content: [text(token)] },
        ],
      },
    ],
  };
  const blank = { ...values, additionalTerms: ' ' };

  it('drops paragraphs, list items and lists that hold only the empty field', () => {
    expect(fillOfferTemplate(doc, blank).content).toEqual([
      text('до'),
      text('Умови:  '),
      {
        type: 'bulletList',
        content: [{ type: 'listItem', content: [text('пункт')] }],
      },
    ]);
  });

  it('keeps every block when the terms have a value', () => {
    expect(fillOfferTemplate(doc, values).content).toHaveLength(5);
  });
});

describe('approved default letter [OFFER-02]', () => {
  it('is a savable document with known fields and no company name', () => {
    expect(richTextDocSchema.parse(DEFAULT_OFFER_BODY)).toEqual(
      DEFAULT_OFFER_BODY,
    );
    expect(unknownOfferTokens(DEFAULT_OFFER_BODY)).toEqual([]);
    expect(hasTooManyOfferFields(DEFAULT_OFFER_BODY)).toBe(false);
    expect(usesOfferField(DEFAULT_OFFER_BODY, 'companyName')).toBe(false);
    expect(usesOfferField(DEFAULT_OFFER_BODY, 'additionalTerms')).toBe(true);
    expect(DEFAULT_OFFER_SIGNER_TITLE).toBe('Керівник HR');
  });
});
