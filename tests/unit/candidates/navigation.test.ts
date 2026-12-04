// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { navigateCandidates } from '@/lib/candidate-navigation';

const OWNER = 'abcdefab-abcd-4abc-8abc-abcdefabcdef';

beforeEach(() => {
  window.history.replaceState(null, '', '/candidates?stage=NEW');
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe('candidate navigation [STORY-CAND-04-1, ADR-021 B-6]', () => {
  it('reads live filters between rapid updates and replaces by default', () => {
    const length = window.history.length;
    navigateCandidates((current) => ({ ...current, ownerId: OWNER }));
    navigateCandidates((current) => ({ ...current, source: 'DJINNI' }));
    expect(window.location.search).toBe(
      `?stage=NEW&owner=${OWNER}&source=DJINNI`,
    );
    expect(window.history.length).toBe(length);
    expect(window.history.state).toBeNull();
  });

  it('drops search, cursor, selection and fragment on a filter change', () => {
    window.history.replaceState(
      { q: 'synthetic@example.com' },
      '',
      '/candidates?stage=NEW&q=synthetic%40example.com&cursor=sealed&app=hidden&candidate=selected#private',
    );
    navigateCandidates((current) => ({ ...current, source: 'OTHER' }));
    expect(window.location.href).toBe(
      `${window.location.origin}/candidates?stage=NEW&source=OTHER`,
    );
    expect(window.history.state).toBeNull();
    expect(window.localStorage.length + window.sessionStorage.length).toBe(0);
  });

  it.each(['synthetic@example.com', '+380001234567', 'Тестовий Кандидат'])(
    'refuses personal text passed as a selected id',
    (value) => {
      navigateCandidates(() => ({
        ownerId: value,
        vacancyId: value,
        verticalId: value,
      }));
      expect(window.location.pathname + window.location.search).toBe(
        '/candidates',
      );
      expect(window.history.state).toBeNull();
    },
  );

  it('preserves an unknown well-formed id without looking it up', () => {
    navigateCandidates(() => ({ ownerId: OWNER.toUpperCase() }));
    expect(window.location.search).toBe(`?owner=${OWNER}`);
    navigateCandidates(() => ({}));
    expect(window.location.pathname + window.location.search).toBe(
      '/candidates',
    );
  });

  it('restores prior filters with actual browser Back after push navigation', async () => {
    navigateCandidates(
      (current) => ({ ...current, source: 'OTHER' }),
      'pushState',
    );
    navigateCandidates(
      (current) => ({ ...current, stage: 'OFFER' }),
      'pushState',
    );
    const restored = new Promise<void>((resolve) => {
      window.addEventListener('popstate', () => resolve(), { once: true });
    });
    window.history.back();
    await restored;
    expect(window.location.search).toBe('?stage=NEW&source=OTHER');
    expect(window.history.state).toBeNull();
  });
});
