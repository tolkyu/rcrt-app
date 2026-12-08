import { CANDIDATE_SEARCH_MAX, parseCandidateSearch } from './candidate-search';
import { hasNoNul } from './no-nul';

export type CandidateSearchInput =
  | { readonly kind: 'NONE' }
  | { readonly kind: 'TOO_SHORT' }
  | { readonly kind: 'TOO_LONG' }
  | { readonly kind: 'READY'; readonly q: string };

export function classifyCandidateSearchInput(
  text: string,
): CandidateSearchInput {
  const q = text.trim();
  if (!q) return { kind: 'NONE' };
  if (Array.from(q).length > CANDIDATE_SEARCH_MAX) return { kind: 'TOO_LONG' };
  if (!hasNoNul(q) || parseCandidateSearch(q).kind === 'TOO_SHORT')
    return { kind: 'TOO_SHORT' };
  return { kind: 'READY', q };
}

export function candidateSearchKey(q: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (const char of q) {
    const code = char.codePointAt(0) ?? 0;
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
