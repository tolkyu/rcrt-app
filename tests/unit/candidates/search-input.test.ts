// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import type { CandidateListFilters } from '@/lib/candidate-filters';
import { CANDIDATE_SEARCH_MAX } from '@/lib/candidate-search';
import { useCandidateSearch } from '@/components/candidates/use-candidate-search';
import {
  candidateSearchKey,
  classifyCandidateSearchInput,
} from '@/lib/candidate-search-input';
import { queryKeys } from '@/lib/query-keys';
import { candidateSearchBodySchema } from '@/lib/schemas/candidate';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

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

  it.each(['а', '😀'])(
    'mirrors the body maximum for %s, after trimming',
    (char) => {
      const atLimit = char.repeat(CANDIDATE_SEARCH_MAX);
      expect(classifyCandidateSearchInput(` ${atLimit} `).kind).toBe('READY');
      const overLimit = atLimit + char;
      expect(
        candidateSearchBodySchema.safeParse({ q: overLimit }).success,
      ).toBe(false);
      expect(classifyCandidateSearchInput(overLimit).kind).toBe('TOO_LONG');
    },
  );
});

it('debounces locally for 300ms, clears, and forgets text on unmount', () => {
  vi.useFakeTimers();
  window.history.replaceState(null, '', '/candidates');
  window.localStorage.clear();
  window.sessionStorage.clear();
  const { result, unmount } = renderHook(useCandidateSearch);
  act(() => result.current.setText('Мельник'));
  act(() => vi.advanceTimersByTime(299));
  expect(result.current.input).toEqual({ kind: 'NONE' });
  act(() => result.current.setText('Коваль'));
  act(() => vi.advanceTimersByTime(300));
  expect(result.current.input).toEqual({ kind: 'READY', q: 'Коваль' });
  expect(window.location.pathname + window.location.search).toBe('/candidates');
  expect(window.localStorage.length + window.sessionStorage.length).toBe(0);
  act(() => result.current.clear());
  expect(result.current).toMatchObject({ text: '', input: { kind: 'NONE' } });
  act(() => result.current.setText('Мельник'));
  unmount();
  expect(vi.getTimerCount()).toBe(0);
  expect(renderHook(useCandidateSearch).result.current.text).toBe('');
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
    expectTypeOf<
      Parameters<typeof queryKeys.candidates>[0]
    >().toEqualTypeOf<CandidateListFilters>();
    expectTypeOf<
      Parameters<typeof queryKeys.candidateSearch>[0]
    >().toEqualTypeOf<CandidateListFilters>();
    const key = queryKeys.candidateSearch({}, candidateSearchKey('0671234567'));
    expect(JSON.stringify(key)).not.toContain('0671234567');
    expect(key.slice(0, 2)).toEqual(['candidates', 'search']);
  });
});
