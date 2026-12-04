import {
  candidatePageUrlSearch,
  parseCandidatePageFilters,
  type CandidatePageFilters,
} from './candidate-filters';

/** Reads the live URL so two quick filter changes never overwrite each other. */
export function navigateCandidates(
  update: (current: CandidatePageFilters) => CandidatePageFilters,
  mode: 'pushState' | 'replaceState' = 'replaceState',
): void {
  const next = candidatePageUrlSearch(
    update(
      parseCandidatePageFilters(new URLSearchParams(window.location.search)),
    ),
  );
  window.history[mode](null, '', next ? `?${next}` : window.location.pathname);
}
