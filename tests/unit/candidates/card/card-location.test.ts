import { describe, expect, it } from 'vitest';
import { canonicalCandidateCardLocation } from '@/lib/candidate-card-location';
import { selectApplication } from '@/lib/candidate-card-view';
import { safeNextPath } from '@/server/auth/safe-redirect';

const candidate = 'abcdefab-abcd-4abc-8abc-abcdefabcdef';
const app = '12345678-abcd-4abc-8abc-abcdefabcdef';
const first = { id: '11111111-1111-4111-8111-111111111111' };
const visible = [first, { id: app }];
const base = `/candidates/${candidate}`;
const compose = (original: string) => {
  const accepted = safeNextPath(original, '');
  return accepted ? canonicalCandidateCardLocation(accepted, visible) : null;
};

describe('card location syntax reduction', () => {
  it('literal-query regression: a second question mark keeps the key unknown', () => {
    const original = `${base}??app=${app}`;
    expect(
      new URL(original, 'https://example.org').searchParams.getAll('app'),
    ).toEqual([]);
    expect(safeNextPath(original, '')).toBe(original);
    expect.soft(canonicalCandidateCardLocation(original, visible)).toBe(base);
    expect.soft(compose(original)).toBe(base);
  });
  it('literal-query regression: an unknown question-mark key does not duplicate app', () => {
    const original = `${base}??app=${app}&app=${app}`;
    expect(
      new URL(original, 'https://example.org').searchParams.getAll('app'),
    ).toEqual([app]);
    expect(safeNextPath(original, '')).toBe(original);
    expect
      .soft(canonicalCandidateCardLocation(original, visible))
      .toBe(`${base}?app=${app}`);
    expect.soft(compose(original)).toBe(`${base}?app=${app}`);
  });
  it('normalizes UUID case and the single trailing slash only', () => {
    expect(
      canonicalCandidateCardLocation(
        `/candidates/${candidate.toUpperCase()}/?app=${app.toUpperCase()}`,
        visible,
      ),
    ).toBe(`${base}?app=${app}`);
  });
  it('preserves only one visible app and strips PII, cursor, unknown fields and fragment', () => {
    expect(
      canonicalCandidateCardLocation(
        `${base}?q=private&app=${app}&cursor=secret&tab=files&filter=fields#private`,
        visible,
      ),
    ).toBe(`${base}?app=${app}`);
  });
  it.each([
    '',
    '?app=hidden',
    `?app=${app}&app=${app}`,
    `?app=${app}&app=${first.id}`,
    '?app=22222222-2222-4222-8222-222222222222',
    '?app=%253132345678-abcd-4abc-8abc-abcdefabcdef',
  ])('omits missing, malformed, hidden or duplicate selection %s', (search) => {
    const original = `${base}${search}`;
    const canonical = canonicalCandidateCardLocation(original, visible);
    expect(canonical).toBe(base);
    expect(
      selectApplication(
        visible,
        new URLSearchParams(canonical?.split('?')[1]).getAll('app'),
      ),
    ).toBe(first);
  });
  it('decodes query syntax exactly once', () => {
    expect(
      canonicalCandidateCardLocation(
        `${base}?%61pp=%31${app.slice(1)}`,
        visible,
      ),
    ).toBe(`${base}?app=${app}`);
    expect(
      canonicalCandidateCardLocation(`${base}?%2561pp=${app}`, visible),
    ).toBe(base);
  });
  it('does not treat ambiguous visible membership or an empty list as authorization', () => {
    expect(
      canonicalCandidateCardLocation(`${base}?app=${app}`, [
        ...visible,
        { id: app.toUpperCase() },
      ]),
    ).toBe(base);
    expect(canonicalCandidateCardLocation(`${base}?app=${app}`, [])).toBe(base);
  });
  it.each([
    '/candidates',
    '/candidates/not-a-uuid',
    `${base}/history`,
    `${base}//`,
    `//evil.org${base}`,
    `https://example.org${base}`,
    `/candidates/%61${candidate.slice(1)}`,
    `/candidates/%2561${candidate.slice(1)}`,
    `/other/../candidates/${candidate}`,
    `${base}\\`,
    `${base}\n`,
    `/candidates/${candidate}/..`,
  ])('rejects nonexact path %j', (raw) => {
    expect(canonicalCandidateCardLocation(raw, visible)).toBeNull();
  });
  it('is idempotent without extra tabs or history-filter persistence', () => {
    const result = canonicalCandidateCardLocation(
      `${base}?app=${app}&filter=stages`,
      visible,
    );
    expect(result).toBe(`${base}?app=${app}`);
    expect(canonicalCandidateCardLocation(result ?? '', visible)).toBe(result);
  });
});

describe('original-first server redirect composition', () => {
  it.each([
    `https://evil.org${base}`,
    `//evil.org${base}`,
    `${base}?q=${'x'.repeat(513)}`,
    `${base}?q=private\r\n`,
    `${base}?q=private\\value`,
    '/login?next=/candidates',
  ])('refuses full original before dropping hostile fields %j', (raw) => {
    expect(safeNextPath(raw, '')).toBe('');
    expect(compose(raw)).toBeNull();
  });
  it('keeps validated visible selection without persisting the original payload', () => {
    expect(compose(`${base}?q=private&app=${app}&cursor=secret#private`)).toBe(
      `${base}?app=${app}`,
    );
  });
  it('demonstrates why a reduced short path cannot replace checking the full original', () => {
    const original = `${base}?q=${'x'.repeat(513)}&app=${app}`;
    expect(canonicalCandidateCardLocation(original, visible)).toBe(
      `${base}?app=${app}`,
    );
    expect(compose(original)).toBeNull();
  });
});
