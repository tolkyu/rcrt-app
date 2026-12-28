import { describe, expect, it } from 'vitest';
import {
  initialOfferValues,
  offerLineCount,
  readOfferForm,
  refusedOfferFields,
  type OfferFormValues,
} from '../../../components/offer/offer-form';

const valid: OfferFormValues = {
  amount: '2 500,5',
  currency: 'EUR',
  grossNet: 'NET',
  period: 'YEAR',
  startDate: '2027-03-01',
  probationDays: '60',
  additionalTerms: '  Перший рядок\r\nДругий  ',
};
const context = { today: '2027-03-01', probationLocked: undefined };

describe('offer form rules [OFFER-01]', () => {
  it('builds the stored terms, today included', () => {
    expect(readOfferForm(valid, context)).toEqual({
      ok: true,
      terms: {
        amountMinor: '250050',
        currency: 'EUR',
        grossNet: 'NET',
        period: 'YEAR',
        startDate: '2027-03-01',
        probationDays: 60,
        additionalTerms: 'Перший рядок\nДругий',
      },
    });
  });

  it.each([
    [{ amount: '' }, { amount: 'amountRequired' }],
    [{ amount: '0,00' }, { amount: 'amountRequired' }],
    [{ amount: 'сто' }, { amount: 'amountNumber' }],
    [{ amount: '99999999999999' }, { amount: 'amountTooLarge' }],
    [{ startDate: '' }, { startDate: 'startDateRequired' }],
    [{ startDate: '2027-02-28' }, { startDate: 'startDatePast' }],
    [{ probationDays: '29' }, { probationDays: 'probationRange' }],
    [{ probationDays: '91' }, { probationDays: 'probationRange' }],
    [{ probationDays: '' }, { probationDays: 'probationRange' }],
    [{ additionalTerms: 'а'.repeat(2001) }, { additionalTerms: 'tooLong' }],
    [
      { additionalTerms: 'а\n'.repeat(40) + 'а' },
      { additionalTerms: 'tooManyLines' },
    ],
    [{ additionalTerms: 'а\u200bб' }, { additionalTerms: 'invalidChars' }],
  ])('refuses %o', (patch, errors) => {
    expect(readOfferForm({ ...valid, ...patch }, context)).toEqual({
      ok: false,
      errors,
    });
  });

  it('sends the locked probation length without judging it', () => {
    expect(
      readOfferForm(
        { ...valid, probationDays: '' },
        { ...context, probationLocked: 75 },
      ),
    ).toMatchObject({ ok: true, terms: { probationDays: 75 } });
  });

  it('accepts 2000 characters in 40 lines and counts stored lines', () => {
    const text = `${'а\n'.repeat(39)}${'б'.repeat(2000 - 78)}`;
    expect(readOfferForm({ ...valid, additionalTerms: text }, context).ok).toBe(
      true,
    );
    expect(offerLineCount('')).toBe(0);
    expect(offerLineCount('а\n\nб\n')).toBe(3);
  });

  it('starts empty with the vacancy probation length', () => {
    expect(initialOfferValues(undefined, 75)).toMatchObject({
      amount: '',
      currency: 'USD',
      grossNet: 'GROSS',
      period: 'MONTH',
      probationDays: '75',
    });
  });

  it('maps server field errors and leaves other paths alone', () => {
    expect(
      refusedOfferFields([
        { path: 'body.terms.startDate', code: 'date_in_past' },
        { path: 'body.terms.additionalTerms', code: 'too_big' },
        { path: 'body.terms.amountMinor', code: 'invalid_format' },
        { path: 'body.terms', code: 'nothing_changed' },
      ]),
    ).toEqual({
      startDate: 'startDatePast',
      additionalTerms: 'tooLong',
      amount: 'amountRequired',
    });
  });
});
