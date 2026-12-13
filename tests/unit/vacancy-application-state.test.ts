import { describe, expect, it } from 'vitest';
import {
  applicationStateSearch,
  parseApplicationState,
} from '@/lib/vacancy-application-state';
import { activeApplicationTotal } from '@/lib/vacancy-application-counts';
import { ACTIVE_APPLICATION_STAGES } from '@/lib/candidate-options';

describe('vacancy application URL state and scoped counts', () => {
  it.each([
    undefined,
    null,
    '',
    'active',
    'invalid',
    ['closed', 'closed'],
    ['closed', 'active'],
  ])('defaults malformed/ambiguous state %s to active', (value) =>
    expect(parseApplicationState(value)).toBe('active'),
  );
  it('accepts exactly one closed value from server or client params', () => {
    expect(parseApplicationState('closed')).toBe('closed');
    expect(
      parseApplicationState(
        new URLSearchParams('applications=closed').getAll('applications'),
      ),
    ).toBe('closed');
  });
  it('canonicalizes tab, resets cursor, removes search/contact fields and preserves unrelated params without mutating input', () => {
    const params = new URLSearchParams(
      'view=history&tag=a&tag=b&applications=closed&applications=active&cursor=opaque&q=secret&phone=123&email=x&search=name',
    );
    expect(applicationStateSearch(params, 'closed')).toBe(
      '?view=history&tag=a&tag=b&applications=closed',
    );
    expect(applicationStateSearch(params, 'active')).toBe(
      '?view=history&tag=a&tag=b',
    );
    expect(params.get('q')).toBe('secret');
    expect(applicationStateSearch(new URLSearchParams(), 'active')).toBe('');
  });
  it('sums only returned scoped active stages, never closed/hidden applications', () => {
    expect(
      activeApplicationTotal({
        stages: ACTIVE_APPLICATION_STAGES.map((stage, i) => ({
          stage,
          count: i + 1,
        })),
        closed: 900,
      }),
    ).toBe(
      (ACTIVE_APPLICATION_STAGES.length *
        (ACTIVE_APPLICATION_STAGES.length + 1)) /
        2,
    );
  });
});
