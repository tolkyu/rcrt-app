const APOSTROPHES = /[ʼ‘’`´]/g;

/** Fold shared by writes, seeds and queries; SQL `lower()` depends on the database `LC_CTYPE` (SEC-POS-01). */
export const foldSearch = (value: string): string =>
  value
    .normalize('NFC')
    .toLocaleLowerCase('uk')
    .replace(APOSTROPHES, "'")
    .replace(/\s+/g, ' ')
    .trim();

export const searchDigits = (value: string): string => value.replace(/\D/g, '');

export interface CandidateSearchSource {
  fullName: string | null;
  emailNormalized: string | null;
  phoneE164: string | null;
  telegramNormalized: string | null;
}

export function candidateSearchKeys(source: CandidateSearchSource): {
  searchName: string;
  searchContacts: string;
} {
  return {
    searchName: foldSearch(source.fullName ?? ''),
    searchContacts: [
      foldSearch(source.emailNormalized ?? ''),
      searchDigits(source.phoneE164 ?? ''),
      foldSearch(source.telegramNormalized ?? ''),
    ]
      .filter(Boolean)
      .join(' '),
  };
}

/** `LIKE` pattern with the default `\` escape (T-X07); `value` is already folded. */
export const containsPattern = (value: string): string =>
  `%${value.replace(/[\\%_]/g, '\\$&')}%`;

export const CANDIDATE_SEARCH_MAX = 100;
export const CANDIDATE_NAME_MIN = 3;
export const CANDIDATE_PHONE_MIN = 5;
const PHONE_QUERY = /^[\d\s+()-]+$/;

export type ParsedCandidateSearch =
  | { readonly kind: 'TEXT'; readonly text: string }
  | { readonly kind: 'PHONE'; readonly digits: string }
  | { readonly kind: 'TOO_SHORT' };

/** D143 minimums: a name or contact text needs 3 characters, a phone 5 digits; one leading `@` is dropped because Telegram handles are stored without it. */
export function parseCandidateSearch(q: string): ParsedCandidateSearch {
  const trimmed = q.trim();
  if (PHONE_QUERY.test(trimmed)) {
    const digits = searchDigits(trimmed);
    return digits.length >= CANDIDATE_PHONE_MIN
      ? { kind: 'PHONE', digits }
      : { kind: 'TOO_SHORT' };
  }
  const text = foldSearch(trimmed.replace(/^@/, ''));
  return Array.from(text).length >= CANDIDATE_NAME_MIN
    ? { kind: 'TEXT', text }
    : { kind: 'TOO_SHORT' };
}
