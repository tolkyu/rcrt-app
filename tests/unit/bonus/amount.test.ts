import { describe, expect, it } from 'vitest';
import {
  formatBonusDollars,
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
});
