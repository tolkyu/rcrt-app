import { offerTemplateToken as token } from './offer-template';
import type { RichTextDoc } from './schemas/rich-text';

type Block = RichTextDoc['content'][number];
type Paragraph = Extract<Block, { type: 'paragraph' }>;

const paragraph = (text: string): Paragraph => ({
  type: 'paragraph',
  content: [{ type: 'text', text }],
});

export const DEFAULT_OFFER_SIGNER_TITLE = 'Керівник HR';

export const DEFAULT_OFFER_BODY: RichTextDoc = {
  type: 'doc',
  content: [
    {
      type: 'heading',
      attrs: { level: 1 },
      content: [{ type: 'text', text: 'Пропозиція про роботу' }],
    },
    paragraph(`Вітаємо, ${token('candidateName')}!`),
    paragraph(`Пропонуємо вам посаду «${token('position')}».`),
    {
      type: 'bulletList',
      content: [
        `Зарплата: ${token('salary')} ${token('currency')} (${token('grossNet')}) за ${token('payPeriod')}`,
        `Дата виходу: ${token('startDate')}`,
        `Випробувальний термін: ${token('probation')}`,
      ].map((text) => ({ type: 'listItem', content: [paragraph(text)] })),
    },
    paragraph(token('additionalTerms')),
    paragraph(
      `Пропозиція від ${token('letterDate')} дійсна до ${token('validThrough')} включно. Будь ласка, повідомте нам про своє рішення до цієї дати.`,
    ),
    paragraph('Будемо раді працювати разом!'),
  ],
};
