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
