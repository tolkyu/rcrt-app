import {
  candidatePageUrlSearch,
  parseCandidatePageFilters,
} from './candidate-filters';

/** Callers run safeNextPath on the full original first; this only reduces an accepted target. */
export function canonicalCandidateReturnPath(value: string): string | null {
  const fragment = value.indexOf('#');
  const target = fragment === -1 ? value : value.slice(0, fragment);
  const question = target.indexOf('?');
  const pathname = question === -1 ? target : target.slice(0, question);
  if (pathname !== '/candidates' && pathname !== '/candidates/') return null;

  const search = candidatePageUrlSearch(
    parseCandidatePageFilters(
      new URLSearchParams(question === -1 ? '' : target.slice(question)),
    ),
  );
  return search ? `/candidates?${search}` : '/candidates';
}
