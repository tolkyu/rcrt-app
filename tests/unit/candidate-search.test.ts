import { describe, expect, it } from 'vitest';
import {
  candidateSearchKeys,
  containsPattern,
  foldSearch,
  parseCandidateSearch,
  searchDigits,
} from '@/lib/candidate-search';

describe('candidate search folding [CAND-04, D20, D143, SEC-POS-01]', () => {
  it.each([
    ['Ігор Бондаренко', 'ігор бондаренко'],
    ['ЇЖАК Ґалаґан Єва', 'їжак ґалаґан єва'],
    ['  Олена \t\n Шевчук ', 'олена шевчук'],
    ['Марʼяна', "мар'яна"],
    ['Мар’яна', "мар'яна"],
    ['Мар‘яна', "мар'яна"],
    ['Мар`яна', "мар'яна"],
    ['Мар´яна', "мар'яна"],
    ["Мар'яна", "мар'яна"],
    ['Йосип', 'йосип'],
    ['Їжак', 'їжак'],
    ['Anna-Maria O’Neil', "anna-maria o'neil"],
    ['', ''],
    [' \n ', ''],
  ])('folds %j to %j and is idempotent', (input, expected) => {
    expect(foldSearch(input)).toBe(expected);
    expect(foldSearch(expected)).toBe(expected);
  });

  it.each([
    ['+38 (067) 000-00-01', '380670000001'],
    ['067', '067'],
    ['без цифр', ''],
  ])('keeps the digits of %j', (input, expected) => {
    expect(searchDigits(input)).toBe(expected);
  });

  it.each([
    ['100%', '%100\\%%'],
    ['a_b', '%a\\_b%'],
    ['a\\b', '%a\\\\b%'],
    ['%%%', '%\\%\\%\\%%'],
    ['олена', '%олена%'],
  ])('escapes LIKE wildcards in %j [T-X07]', (input, expected) => {
    expect(containsPattern(input)).toBe(expected);
  });

  const empty = {
    fullName: null,
    emailNormalized: null,
    phoneE164: null,
    telegramNormalized: null,
  };
  it.each([
    [
      {
        fullName: 'Мар’яна Їжак',
        emailNormalized: 'm@example.com',
        phoneE164: '+380670000001',
        telegramNormalized: 'demo_cand_0001',
      },
      "мар'яна їжак",
      'm@example.com 380670000001 demo_cand_0001',
    ],
    [
      { ...empty, fullName: 'Олена', telegramNormalized: 'demo_cand_0002' },
      'олена',
      'demo_cand_0002',
    ],
    [empty, '', ''],
  ])(
    'builds both keys and skips missing contacts (%#)',
    (source, searchName, searchContacts) => {
      expect(candidateSearchKeys(source)).toEqual({
        searchName,
        searchContacts,
      });
    },
  );
});

describe('search query classes [D143, ADR-021 §Search]', () => {
  it.each([
    ['Ігор', { kind: 'TEXT', text: 'ігор' }],
    ['  ІГОР  Бондаренко ', { kind: 'TEXT', text: 'ігор бондаренко' }],
    ['@demo_cand', { kind: 'TEXT', text: 'demo_cand' }],
    ['Мар’я', { kind: 'TEXT', text: "мар'я" }],
    ['ab1', { kind: 'TEXT', text: 'ab1' }],
    ['+38 (050) 123-45-67', { kind: 'PHONE', digits: '380501234567' }],
    ['12345', { kind: 'PHONE', digits: '12345' }],
    ['Іг', { kind: 'TOO_SHORT' }],
    ['@ab', { kind: 'TOO_SHORT' }],
    ['', { kind: 'TOO_SHORT' }],
    ['   ', { kind: 'TOO_SHORT' }],
    ['1234', { kind: 'TOO_SHORT' }],
    ['+38 (0', { kind: 'TOO_SHORT' }],
    ['---', { kind: 'TOO_SHORT' }],
  ])('classifies %j', (q, expected) => {
    expect(parseCandidateSearch(q)).toEqual(expected);
  });
});
