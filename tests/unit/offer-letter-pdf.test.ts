import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import type { RichTextDoc } from '@/lib/schemas/rich-text';
import {
  TooManyOfferFieldsError,
  UnknownOfferTokenError,
  UnprintableOfferCharacterError,
  findUnprintableCharacters,
  renderOfferLetter,
} from '@/server/integrations/pdf/offer-letter';
import {
  offerLetterValues,
  type OfferLetterData,
} from '@/server/integrations/pdf/offer-values';
import { OFFER_TEMPLATE_MAX_FIELDS } from '@/lib/offer-template';
import { readPdf } from '../support/pdf-text';

const data: OfferLetterData = {
  candidateName: 'Ґандзя Їжакевич-Єрмоленко Мар’яна',
  position: 'Інженер',
  vertical: 'Тестовий напрям',
  amountMinor: '123456750',
  currency: 'UAH',
  grossNet: 'NET',
  period: 'MONTH',
  startDate: '2027-01-11',
  probationDays: 90,
  additionalTerms: 'Обладнання\r\nНавчання за 500 ₴ або 10 €',
  letterDate: '2026-12-28',
  validThrough: '2027-01-02',
  signerName: 'Тетяна Підписант',
  companyName: 'ТОВ «Приклад для тесту»',
};

const line = (text: string) => ({
  type: 'paragraph' as const,
  content: [{ type: 'text' as const, text }],
});

const template: RichTextDoc = {
  type: 'doc',
  content: [
    {
      type: 'heading',
      attrs: { level: 1 },
      content: [{ type: 'text', text: 'Пропозиція від {{назва компанії}}' }],
    },
    line('{{ПІБ кандидата}}: {{посада}}, {{вертикаль}}.'),
    line('{{зарплата}} {{валюта}} {{брутто/нетто}} за {{період}}.'),
    line('Вихід {{дата виходу}}, випробування {{випробувальний термін}}.'),
    line('Лист від {{дата листа}}, дійсна до {{дійсна до}}.'),
    line('{{додаткові умови}}'),
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'жирний ', marks: [{ type: 'bold' }] },
        { type: 'text', text: 'курсив ', marks: [{ type: 'italic' }] },
        {
          type: 'text',
          text: 'обидва',
          marks: [{ type: 'bold' }, { type: 'italic' }],
        },
        { type: 'hardBreak' },
        {
          type: 'text',
          text: 'посилання',
          marks: [{ type: 'link', attrs: { href: 'https://example.com/' } }],
        },
        { type: 'text', text: ' обовʼязки п’ять' },
      ],
    },
    {
      type: 'orderedList',
      attrs: { start: 3 },
      content: [{ type: 'listItem', content: [line('третій')] }],
    },
    {
      type: 'bulletList',
      content: [{ type: 'listItem', content: [line('пункт')] }],
    },
  ],
};

const render = async (
  doc: RichTextDoc = template,
  over: Partial<OfferLetterData> = {},
  extra: { logoPng?: Buffer; watermark?: string; signerTitle?: string } = {},
) =>
  readPdf(
    await renderOfferLetter({
      template: doc,
      values: offerLetterValues({ ...data, ...over }),
      signerTitle: 'Тестова посада підписанта',
      ...extra,
    }),
  );

const squash = (value: string) => value.replace(/\s/g, '');
const NOTO = [
  'NotoSans-Bold',
  'NotoSans-BoldItalic',
  'NotoSans-Italic',
  'NotoSans-Regular',
];

describe('offer letter values', () => {
  it('formats money, dates and terms in uk-UA without floats', () => {
    expect(offerLetterValues(data)).toMatchObject({
      salary: '1\u00a0234\u00a0567,50',
      grossNet: 'нетто',
      payPeriod: 'місяць',
      startDate: '11 січня 2027 р.',
      probation: '90 днів',
      letterDate: '28 грудня 2026 р.',
      validThrough: '2 січня 2027 р.',
      additionalTerms: 'Обладнання\nНавчання за 500 ₴ або 10 €',
    });
    expect(
      offerLetterValues({
        ...data,
        amountMinor: '900719925474099300',
        grossNet: 'GROSS',
        period: 'YEAR',
        probationDays: 31,
      }),
    ).toMatchObject({
      salary: '9\u00a0007\u00a0199\u00a0254\u00a0740\u00a0993',
      grossNet: 'брутто',
      payPeriod: 'рік',
      probation: '31 день',
    });
  });
});

describe('offer letter PDF', () => {
  it('draws Ukrainian text in every style with the committed font only', async () => {
    const pdf = await render();
    const text = squash(pdf.text);
    for (const part of [
      'Пропозиція від ТОВ «Приклад для тесту»',
      'Ґандзя Їжакевич-Єрмоленко Мар’яна: Інженер, Тестовий напрям.',
      '1 234 567,50 UAH нетто за місяць.',
      'Вихід 11 січня 2027 р., випробування 90 днів.',
      'дійсна до 2 січня 2027 р.',
      'Навчання за 500 ₴ або 10 €',
      'жирний курсив обидва',
      'посилання обовʼязки п’ять',
      '3.третій',
      '•пункт',
      'Тестова посада підписантаТетяна Підписант',
    ])
      expect(text).toContain(squash(part));
    expect(pdf.missingGlyphs).toBe(0);
    expect([...pdf.fonts].sort()).toEqual(NOTO);
    expect(pdf.pages).toHaveLength(1);
    expect(pdf.images).toBe(0);
  });

  it('flows long text over several pages without losing any of it', async () => {
    const long = Array.from({ length: 200 }, (_, index) =>
      line(`Умова ${index + 1}: їжак ґава єнот.`),
    );
    const pdf = await render(
      { type: 'doc', content: long },
      {},
      { watermark: 'Зразок' },
    );
    expect(pdf.pages.length).toBeGreaterThan(2);
    for (const index of [1, 100, 200])
      expect(squash(pdf.text)).toContain(`Умова${index}:їжакґаваєнот.`);
    for (const page of pdf.pages) expect(page).toContain('Зразок');
    expect(pdf.pages.at(-1)).toContain('Підписант');
  });

  it('breaks an unbroken run without a hyphen and keeps all of it', async () => {
    const run = 'ї'.repeat(500);
    const pdf = await render({ type: 'doc', content: [line(run)] });
    expect(pdf.text).toContain(run);
  });

  it('renders without optional values', async () => {
    const pdf = await render(
      template,
      { additionalTerms: null, letterDate: null, validThrough: undefined },
      { signerTitle: '' },
    );
    expect(pdf.text).not.toMatch(/undefined|null|\{\{/);
    expect(squash(pdf.text)).toContain('Листвід,дійснадо.');
  });

  it('prints token syntax from a value as plain text', async () => {
    const pdf = await render(template, {
      candidateName: '{{зарплата}}',
      additionalTerms: '{{невідоме}}',
    });
    expect(pdf.text).toContain('{{зарплата}}');
    expect(squash(pdf.text)).toContain('{{невідоме}}');
  });

  it('places a logo given as local bytes', async () => {
    const logoPng = await sharp({
      create: { width: 8, height: 4, channels: 3, background: '#000000' },
    })
      .png()
      .toBuffer();
    expect((await render(template, {}, { logoPng })).images).toBe(1);
  });

  it('refuses a template with an unknown token', async () => {
    await expect(
      render({ type: 'doc', content: [line('{{бонус}}')] }),
    ).rejects.toEqual(new UnknownOfferTokenError(['{{бонус}}']));
  });

  it('finds the characters the committed font cannot print', async () => {
    expect(
      await findUnprintableCharacters(['Ґандзя їжак є ’ ʼ ₴ € № «» —\u00a0\n']),
    ).toEqual([]);
    expect(await findUnprintableCharacters(['a 中 b', '😀 中'])).toEqual([
      '中',
      '😀',
    ]);
  });

  it('refuses unprintable characters in the template and in values', async () => {
    await expect(
      render({ type: 'doc', content: [line('中')] }),
    ).rejects.toEqual(new UnprintableOfferCharacterError(['中']));
    await expect(render(template, { candidateName: '王' })).rejects.toEqual(
      new UnprintableOfferCharacterError(['王']),
    );
    await expect(
      render(template, { additionalTerms: 'Бонус 🎉' }),
    ).rejects.toBeInstanceOf(UnprintableOfferCharacterError);
  });

  it('renders the field limit and refuses one more', async () => {
    const fields = (count: number): RichTextDoc => ({
      type: 'doc',
      content: [line('{{посада}} '.repeat(count))],
    });
    await expect(
      render(fields(OFFER_TEMPLATE_MAX_FIELDS)),
    ).resolves.toMatchObject({ missingGlyphs: 0 });
    await expect(render(fields(OFFER_TEMPLATE_MAX_FIELDS + 1))).rejects.toEqual(
      new TooManyOfferFieldsError(),
    );
  });

  it('keeps the PDF library behind the server-only module', () => {
    const importers = ['app', 'components', 'lib', 'server']
      .flatMap((root) =>
        readdirSync(root, { recursive: true, encoding: 'utf8' }).map((file) =>
          join(root, file).replaceAll('\\', '/'),
        ),
      )
      .filter(
        (file) =>
          /\.tsx?$/.test(file) &&
          readFileSync(file, 'utf8').includes('@react-pdf/'),
      );
    expect(importers).toEqual(['server/integrations/pdf/offer-letter.tsx']);
    expect(readFileSync(importers[0]!, 'utf8')).toMatch(
      /^import 'server-only';/,
    );
  });
});
