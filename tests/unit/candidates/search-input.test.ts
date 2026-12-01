import { describe, expect, it } from 'vitest';
import {
  candidateSearchKey,
  classifyCandidateSearchInput,
} from '@/lib/candidate-search-input';
import { queryKeys } from '@/lib/query-keys';

describe('classifyCandidateSearchInput: D143 minimums come from the server parser', () => {
  it.each([
    ['', 'NONE'],
    ['   ', 'NONE'],
    ['Ме', 'TOO_SHORT'],
    ['@a', 'TOO_SHORT'],
    ['12 34', 'TOO_SHORT'],
    ['+380 4', 'TOO_SHORT'],
    ['a\u0000bc', 'TOO_SHORT'],
  ] as const)('%j is %s', (text, kind) => {
    expect(classifyCandidateSearchInput(text).kind).toBe(kind);
  });

  it.each(['Мел', '  Мельник ', '@vasyl', '12345', '+38 (067) 123-45-67'])(
    '%j is ready and trimmed',
    (text) => {
      expect(classifyCandidateSearchInput(text)).toEqual({
        kind: 'READY',
        q: text.trim(),
      });
    },
  );
});

describe('candidateSearchKey: the text stays out of every cache key (ADR-021 B-6)', () => {
  it('is stable, distinct per text and never contains the text', () => {
    const texts = ['Мельник', 'мельник', 'Мельни', '0671234567', 'Мельник '];
    const keys = texts.map(candidateSearchKey);
    expect(new Set(keys).size).toBe(texts.length);
    expect(candidateSearchKey('Мельник')).toBe(keys[0]);
    for (const [index, key] of keys.entries())
      expect(key).not.toContain(texts[index]?.trim() ?? '');
  });

  it('builds a search key from filters and the hash only', () => {
    const key = queryKeys.candidateSearch({}, candidateSearchKey('0671234567'));
    expect(JSON.stringify(key)).not.toContain('0671234567');
    expect(key.slice(0, 2)).toEqual(['candidates', 'search']);
  });
});
