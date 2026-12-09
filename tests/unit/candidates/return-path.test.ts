import { describe, expect, it } from 'vitest';
import { canonicalCandidateReturnPath } from '@/lib/candidate-return-path';
import {
  candidatePageUrlSearch,
  parseCandidatePageFilters,
  withoutHiddenPoolFilter,
} from '@/lib/candidate-filters';
import { safeNextPath } from '@/server/auth/safe-redirect';

const ID = 'abcdefab-abcd-4abc-8abc-abcdefabcdef';
const OTHER_ID = '11111111-1111-4111-8111-111111111111';

function compose(
  original: string | null | undefined,
  fallback: string,
): string {
  const accepted = safeNextPath(original, '');
  return accepted
    ? (canonicalCandidateReturnPath(accepted) ?? accepted)
    : fallback;
}

describe('C0 canonical list syntax [CAND-04, ADR-021 B-6]', () => {
  it.each([
    { id: 'C01 bare', input: '/candidates', expected: '/candidates' },
    { id: 'C02 slash', input: '/candidates/', expected: '/candidates' },
    { id: 'C03 empty query', input: '/candidates?', expected: '/candidates' },
    {
      id: 'C04 all filters and UUID case',
      input: `/candidates/?pool=1&source=DJINNI&owner=${ID.toUpperCase()}&vertical=${OTHER_ID}&vacancy=${ID}&stage=NEW`,
      expected: `/candidates?stage=NEW&vacancy=${ID}&vertical=${OTHER_ID}&owner=${ID}&source=DJINNI&pool=1`,
    },
    {
      id: 'C05 discarded state',
      input:
        '/candidates?source=OTHER&q=transient&cursor=opaque&tags=a&next=%2Fprofile&selection=a&x=1#transient',
      expected: '/candidates?source=OTHER',
    },
    {
      id: 'C06 fragment precedes query',
      input: '/candidates#transient?stage=NEW',
      expected: '/candidates',
    },
    {
      id: 'C07 literal fragment',
      input: '/candidates?stage=NEW#transient?source=OTHER',
      expected: '/candidates?stage=NEW',
    },
    {
      id: 'C08 encoded fragment is value data',
      input: '/candidates?stage=NEW%23transient&source=OTHER',
      expected: '/candidates?source=OTHER',
    },
    {
      id: 'C09 query decoded once',
      input: '/candidates?%73tage=%4eEW&%71=transient',
      expected: '/candidates?stage=NEW',
    },
    {
      id: 'C10 decoded key collision',
      input: '/candidates?stage=NEW&%73tage=OFFER&source=OTHER',
      expected: '/candidates?source=OTHER',
    },
    {
      id: 'C11 no recursive decoding',
      input:
        '/candidates?%2573tage=NEW&%2571=transient&stage=%254eEW&source=OTHER&next=%252Fcandidates%253Fq%253Dtransient',
      expected: '/candidates?source=OTHER',
    },
    {
      id: 'C12 first question mark only',
      input: '/candidates?stage=NEW?source=DJINNI&pool=1',
      expected: '/candidates?pool=1',
    },
    {
      id: 'C13 malformed encoding',
      input: '/candidates?stage=%&source=OTHER&%ZZ=transient',
      expected: '/candidates?source=OTHER',
    },
    {
      id: 'C14 second leading question mark belongs to the key',
      input: '/candidates??stage=NEW&source=OTHER',
      expected: '/candidates?source=OTHER',
    },
  ])('$id', ({ input, expected }) => {
    expect(canonicalCandidateReturnPath(input)).toBe(expected);
    expect(canonicalCandidateReturnPath(expected)).toBe(expected);
  });

  it.each([
    { key: 'stage', value: 'new', retained: 'source=OTHER' },
    { key: 'vacancy', value: 'bad', retained: 'stage=NEW' },
    { key: 'vertical', value: 'bad', retained: 'stage=NEW' },
    { key: 'owner', value: 'bad', retained: 'stage=NEW' },
    { key: 'source', value: 'FAX', retained: 'stage=NEW' },
    { key: 'pool', value: 'true', retained: 'stage=NEW' },
  ])('M01 malformed $key retains other filters', ({ key, value, retained }) => {
    expect(
      canonicalCandidateReturnPath(`/candidates?${key}=${value}&${retained}`),
    ).toBe(`/candidates?${retained}`);
    expect(
      canonicalCandidateReturnPath(`/candidates?${key}=&${retained}`),
    ).toBe(`/candidates?${retained}`);
  });

  it.each([
    { key: 'stage', value: 'NEW', other: 'OFFER', retained: 'source=OTHER' },
    { key: 'vacancy', value: ID, other: OTHER_ID, retained: 'stage=NEW' },
    { key: 'vertical', value: ID, other: OTHER_ID, retained: 'stage=NEW' },
    { key: 'owner', value: ID, other: OTHER_ID, retained: 'stage=NEW' },
    { key: 'source', value: 'OTHER', other: 'DJINNI', retained: 'stage=NEW' },
    { key: 'pool', value: '1', other: 'true', retained: 'stage=NEW' },
  ])(
    'D01 duplicate $key drops the whole filter',
    ({ key, value, other, retained }) => {
      for (const repeated of [value, other]) {
        expect(
          canonicalCandidateReturnPath(
            `/candidates?${key}=${value}&${key}=${repeated}&${retained}`,
          ),
        ).toBe(`/candidates?${retained}`);
      }
    },
  );

  it.each([
    { id: 'N01 empty', input: '' },
    { id: 'N02 profile', input: '/profile?stage=NEW' },
    { id: 'N03 card', input: `/candidates/${ID}?q=transient` },
    { id: 'N04 create', input: '/candidates/new' },
    { id: 'N05 repeated slash', input: '/candidates//' },
    { id: 'N06 case variant', input: '/Candidates' },
    { id: 'N07 encoded route', input: '/%63andidates' },
    { id: 'N08 encoded slash', input: '/candidates%2F' },
    { id: 'N09 double encoded route', input: '/%2563andidates' },
    { id: 'N10 dot segment', input: '/x/../candidates?stage=NEW' },
    { id: 'N11 encoded dot segment', input: '/x/%2e%2e/candidates' },
    { id: 'N12 profile traversal', input: '/candidates/../profile' },
    { id: 'N13 external', input: 'https://evil.test/candidates?q=transient' },
    { id: 'N14 protocol relative', input: '//evil.test/candidates' },
    { id: 'N15 no root', input: 'candidates' },
    { id: 'N16 prefix', input: '/candidates-other' },
    { id: 'N17 outer login', input: '/login?next=%2Fcandidates' },
    { id: 'N18 backslash', input: '/candidates\\' },
    { id: 'N19 Cyrillic lookalike', input: '/сandidates' },
    { id: 'N20 fullwidth letter', input: '/ｃandidates' },
    { id: 'N21 fullwidth solidus', input: '／candidates' },
    { id: 'N22 trailing newline', input: '/candidates\n' },
    { id: 'N23 path parameter', input: '/candidates;x' },
    { id: 'N24 trailing dot segment', input: '/candidates/.' },
    { id: 'N25 javascript scheme', input: 'javascript:alert(1)' },
    { id: 'N26 data scheme', input: 'data:text/html,x' },
  ])('$id stays outside scope', ({ input }) => {
    expect(canonicalCandidateReturnPath(input)).toBeNull();
  });

  it('P01 retains pre-auth syntax independently of later scope reduction', () => {
    const canonical = canonicalCandidateReturnPath(
      '/candidates?pool=1&stage=NEW',
    );
    expect(canonical).toBe('/candidates?stage=NEW&pool=1');
    const filters = parseCandidatePageFilters(
      new URLSearchParams('stage=NEW&pool=1'),
    );
    expect(
      candidatePageUrlSearch(withoutHiddenPoolFilter(filters, false)),
    ).toBe('stage=NEW');
    expect(candidatePageUrlSearch(withoutHiddenPoolFilter(filters, true))).toBe(
      'stage=NEW&pool=1',
    );
    expect(filters).toEqual({ stage: 'NEW', poolOnly: true });
  });
});

describe('C0 original-first composition model, not caller wiring', () => {
  it.each([
    { id: 'A01 absent', input: undefined },
    { id: 'A02 null', input: null },
    { id: 'A03 empty', input: '' },
    { id: 'A04 external', input: 'https://evil.test/candidates?q=transient' },
    { id: 'A05 protocol relative', input: '//evil.test/candidates' },
    { id: 'A06 backslash before query', input: '/candidates?q=\\transient' },
    { id: 'A07 tab', input: '/candidates?q=\ttransient' },
    { id: 'A08 null control', input: '/candidates?q=\u0000transient' },
    { id: 'A09 auth', input: '/login?next=%2Fcandidates' },
    { id: 'A10 confirm', input: '/auth/confirm' },
    { id: 'A11 MFA traversal', input: '/x/../mfa/verify' },
    { id: 'A12 protocol traversal', input: '/a/..//evil.test' },
    { id: 'A13 encoded protocol traversal', input: '/%2e%2e//evil.test' },
    { id: 'A14 overlength', input: `/candidates?q=${'x'.repeat(512)}` },
  ])('$id preserves the existing fallback', ({ input }) => {
    expect(safeNextPath(input, '')).toBe('');
    for (const fallback of ['', '/fallback', '/candidates/?q=fallback#keep']) {
      expect(compose(input, fallback)).toBe(fallback);
    }
  });

  it.each([
    {
      id: 'A15 normalized candidate',
      input: '/x/../candidates?stage=NEW&q=transient',
      expected: '/candidates?stage=NEW',
    },
    {
      id: 'A16 normalized profile',
      input: '/candidates/../profile?x=1',
      expected: '/profile?x=1',
    },
    {
      id: 'A17 other accepted target',
      input: '/vacancies?status=open',
      expected: '/vacancies?status=open',
    },
    {
      id: 'A18 opaque encoded route',
      input: '/%2F%2Fevil.test',
      expected: '/%2F%2Fevil.test',
    },
  ])('$id keeps validator normalization', ({ input, expected }) => {
    expect(compose(input, '/fallback')).toBe(expected);
  });

  it('A19 shortening cannot rescue a rejected candidate target', () => {
    const original = `/candidates?q=${'x'.repeat(512)}`;
    expect(canonicalCandidateReturnPath(original)).toBe('/candidates');
    expect(compose(original, '/fallback')).toBe('/fallback');
    const boundary = `/candidates?q=${'x'.repeat(512 - '/candidates?q='.length)}`;
    expect(compose(boundary, '/fallback')).toBe('/candidates');
  });

  it('A20 extracts an outer next once without recursively decoding', () => {
    const target = '/candidates?stage=NEW&q=transient';
    const once = new URLSearchParams(`next=${encodeURIComponent(target)}`).get(
      'next',
    );
    const twice = new URLSearchParams(
      `next=${encodeURIComponent(encodeURIComponent(target))}`,
    ).get('next');
    expect(compose(once, '/fallback')).toBe('/candidates?stage=NEW');
    expect(compose(twice, '/fallback')).toBe('/fallback');
  });
});
