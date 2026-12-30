import { describe, expect, it } from 'vitest';
import {
  formatBonusDollars,
  formatBonusMoney,
  parseBonusDollars,
} from '../../../lib/bonus-amount';

describe('bonus amount field and display [BONUS-01, D301]', () => {
  it.each<[string, string | null]>([
    ['1', '100'],
    ['1000', '100000'],
    ['1 000', '100000'],
    [' 1 000 000 ', '100000000'],
    ['0100', '10000'],
    ['', null],
    ['0', null],
    ['-5', null],
    ['10.5', null],
    ['10,5', null],
    ['1e3', null],
    ['abc', null],
    ['1000001', null],
    ['99999999999', null],
  ])('reads %j as %s cents', (text, expected) => {
    expect(parseBonusDollars(text)).toBe(expected);
  });

  it('shows whole dollars in uk-UA grouping', () => {
    expect(formatBonusDollars('100000')).toBe(
      new Intl.NumberFormat('uk-UA').format(1000),
    );
    expect(formatBonusDollars('100')).toBe('1');
  });
  it.each([
    ['0', '0'],
    ['30', '0,30'],
    ['70', '0,70'],
    ['101', '1,01'],
    ['30030', `${new Intl.NumberFormat('uk-UA').format(300)},30`],
    ['100000', new Intl.NumberFormat('uk-UA').format(1000)],
    [
      '123456789012345678901',
      `${new Intl.NumberFormat('uk-UA').format(1234567890123456789n)},01`,
    ],
  ])('shows exact minor amount %s as %s', (minor, expected) => {
    expect(formatBonusMoney(minor)).toBe(expected);
  });
});
