import {
  candidatePageUrlSearch,
  parseCandidatePageFilters,
  type CandidatePageFilters,
} from './candidate-filters';

export function candidateCardHref(
  candidateId: string,
  filters: CandidatePageFilters,
): string {
  const search = candidatePageUrlSearch(filters);
  const base = `/candidates/${candidateId.toLowerCase()}`;
  return search ? `${base}?${search}` : base;
}

export function candidateListHref(source: URLSearchParams): string {
  const search = candidatePageUrlSearch(parseCandidatePageFilters(source));
  return search ? `/candidates?${search}` : '/candidates';
}
