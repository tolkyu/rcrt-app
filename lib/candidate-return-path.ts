import {
  candidatePageUrlSearch,
  parseCandidatePageFilters,
} from './candidate-filters';

/** Validate the original target before reduction so stripping cannot bypass redirect rejection. */
export function canonicalCandidateReturnPath(value: string): string | null {
  const fragment = value.indexOf('#');
  const target = fragment === -1 ? value : value.slice(0, fragment);
  const question = target.indexOf('?');
  const pathname = question === -1 ? target : target.slice(0, question);
  if (pathname !== '/candidates' && pathname !== '/candidates/') return null;

  const search = candidatePageUrlSearch(
    parseCandidatePageFilters(
      new URLSearchParams(question === -1 ? '' : target.slice(question + 1)),
    ),
  );
  return search ? `/candidates?${search}` : '/candidates';
}
