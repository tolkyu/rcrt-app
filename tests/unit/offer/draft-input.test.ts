import { Font } from '@react-pdf/renderer';
import { describe, expect, it } from 'vitest';
import {
  createOfferVersionSchema,
  updateOfferDraftSchema,
} from '@/lib/schemas/offer';
import {
  findUnprintableCharacters,
  fontFile,
} from '@/server/integrations/pdf/font-coverage';

const terms = {
  amountMinor: '250000',
  currency: 'USD',
  grossNet: 'NET',
  period: 'MONTH',
  startDate: '2027-01-11',
  probationDays: 60,
};
const offerId = '6f1c0c4e-6f5a-4f57-9a39-6a3f3c9f7a11';

describe('offer draft input [OFFER-01]', () => {
  it('accepts a first draft, a copy and an edit', () => {
    for (const body of [
      { expectedVersion: 1, terms },
      { expectedVersion: 1 },
      { expectedVersion: 1, comment: 'Коментар' },
    ])
      expect(createOfferVersionSchema.safeParse(body).success).toBe(true);
    expect(
      updateOfferDraftSchema.safeParse({ expectedVersion: 1, offerId, terms })
        .success,
    ).toBe(true);
  });

  it.each([
    { terms: { ...terms, amountMinor: 250000 } },
    { terms: { ...terms, amountMinor: '2500.5' } },
    { terms: { ...terms, amountMinor: '-1' } },
    { terms: { ...terms, currency: 'PLN' } },
    { terms: { ...terms, startDate: '2027-02-30' } },
    { terms: { ...terms, probationDays: 60.5 } },
    { terms: { ...terms, additionalTerms: 'a'.repeat(2001) } },
    { terms: { ...terms, additionalTerms: 'a\u200bb' } },
    { terms: { ...terms, extra: true } },
    { terms, comment: 'a'.repeat(501) },
    { terms, comment: 'a\u200bb' },
  ])('refuses %j', (body) => {
    expect(
      createOfferVersionSchema.safeParse({ expectedVersion: 1, ...body })
        .success,
    ).toBe(false);
  });
});

describe('letter font coverage [OFFER-02]', () => {
  it('agrees with the glyph table of the PDF library', async () => {
    const fonts = await Promise.all(
      ['Regular', 'Bold', 'Italic', 'BoldItalic'].map(async (style) => {
        Font.register({ family: style, src: fontFile(style) });
        await Font.load({ fontFamily: style });
        return Font.getFont({ fontFamily: style })!.data!;
      }),
    );
    const points = [
      ...Array.from({ length: 0xd800 }, (_, index) => index),
      ...Array.from({ length: 0x2000 }, (_, index) => 0xe000 + index),
      ...Array.from({ length: 0x800 }, (_, index) => 0x1f000 + index),
    ].filter((point) => point !== 10);
    const unprintable = new Set(
      await findUnprintableCharacters([
        points.map((point) => String.fromCodePoint(point)).join(''),
      ]),
    );
    const differing = points.filter(
      (point) =>
        fonts.every((font) => font.hasGlyphForCodePoint(point)) ===
        unprintable.has(String.fromCodePoint(point)),
    );
    expect(differing).toEqual([]);
    expect(
      await findUnprintableCharacters(['Ґандзя їжак є ’ ₴ € № «»\n']),
    ).toEqual([]);
  });
});
