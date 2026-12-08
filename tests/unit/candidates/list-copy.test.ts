import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import messages from '../../../messages/uk.json' with { type: 'json' };

const t = createTranslator({
  locale: 'uk',
  messages: { candidates: messages.candidates },
  namespace: 'candidates.list',
});

describe('candidate list copy [C1-R2-F]', () => {
  it.each([
    [0, 'Показано: 0 кандидатів'],
    [1, 'Показано: 1 кандидат'],
    [2, 'Показано: 2 кандидати'],
    [4, 'Показано: 4 кандидати'],
    [5, 'Показано: 5 кандидатів'],
    [11, 'Показано: 11 кандидатів'],
    [21, 'Показано: 21 кандидат'],
    [22, 'Показано: 22 кандидати'],
    [25, 'Показано: 25 кандидатів'],
    [101, 'Показано: 101 кандидат'],
  ])('counts %i shown candidates in correct Ukrainian', (count, expected) => {
    expect(t('shown', { count })).toBe(expected);
  });

  it.each([
    [1, '1 символ'],
    [3, '3 символи'],
    [5, '5 символів'],
  ])('declines the search minimum for %i', (nameMin, expected) => {
    expect(t('searchTooShort', { nameMin, phoneMin: 5 })).toContain(
      `щонайменше ${expected},`,
    );
  });

  it.each([
    [1, '1 цифру'],
    [2, '2 цифри'],
    [5, '5 цифр'],
  ])('declines the phone minimum for %i', (phoneMin, expected) => {
    expect(t('searchTooShort', { nameMin: 3, phoneMin })).toContain(
      `для телефону — ${expected}.`,
    );
  });

  it('counts the applied filters in the phone button', () => {
    expect(t('filtersButtonCount', { count: 2 })).toBe('Фільтри (2)');
  });
});
