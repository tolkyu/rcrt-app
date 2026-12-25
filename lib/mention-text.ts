export interface MentionPick {
  readonly userId: string;
  readonly fullName: string;
  readonly start: number | null;
}

export interface MentionTerm {
  readonly anchor: number;
  readonly query: string;
}

const TERM = /(?:^|\s)@((?:[^\s@]+(?: [^\s@]*)?)?)$/u;
const NAME_END = "(?![\\p{L}\\p{N}]|[-'’ʼ]\\p{L})";

const escapeRegExp = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function findTerm(text: string, caret: number): MentionTerm | null {
  const match = TERM.exec(text.slice(0, caret));
  if (!match) return null;
  const typed = match[1] ?? '';
  return { anchor: caret - typed.length - 1, query: typed.trim() };
}

export function shiftPicks(
  previous: string,
  next: string,
  picks: readonly MentionPick[],
  caret: number,
): MentionPick[] {
  const max = Math.min(previous.length, next.length);
  let suffix = 0;
  const tail = next.slice(caret);
  if (previous.endsWith(tail)) suffix = tail.length;
  else
    while (suffix < max && previous.at(-1 - suffix) === next.at(-1 - suffix))
      suffix += 1;
  let prefix = 0;
  while (prefix < max - suffix && previous[prefix] === next[prefix])
    prefix += 1;
  return picks.map((pick) => {
    if (pick.start === null) return pick;
    if (pick.start + pick.fullName.length + 1 <= prefix) return pick;
    return {
      ...pick,
      start:
        pick.start >= previous.length - suffix
          ? pick.start + next.length - previous.length
          : null,
    };
  });
}

export function presentMentions(
  text: string,
  picks: readonly MentionPick[],
): MentionPick[] {
  if (!picks.length) return [];
  const names = [...new Set(picks.map((pick) => pick.fullName))].sort(
    (left, right) => right.length - left.length,
  );
  const pattern = new RegExp(
    `@(${names.map(escapeRegExp).join('|')})${NAME_END}`,
    'gu',
  );
  const free = new Map<number, string>();
  for (const match of text.matchAll(pattern)) free.set(match.index, match[1]!);
  const taken = picks.map((pick) => {
    if (pick.start === null || free.get(pick.start) !== pick.fullName)
      return null;
    free.delete(pick.start);
    return pick;
  });
  return picks.flatMap((pick, index) => {
    const held = taken[index];
    if (held) return [held];
    const found = [...free].find(([, name]) => name === pick.fullName);
    if (!found) return [];
    free.delete(found[0]);
    return [{ ...pick, start: found[0] }];
  });
}

export const uniqueMentions = (
  picks: readonly MentionPick[],
): MentionPick[] => [
  ...new Map(picks.map((pick) => [pick.userId, pick])).values(),
];

export const mentionIdsOf = (
  text: string,
  picks: readonly MentionPick[],
): string[] =>
  uniqueMentions(presentMentions(text, picks)).map((pick) => pick.userId);

export function insertMention(
  text: string,
  caret: number,
  anchor: number,
  person: { readonly userId: string; readonly fullName: string },
  picks: readonly MentionPick[],
): { text: string; caret: number; picks: MentionPick[] } {
  const rest = text.slice(caret);
  const mention = `@${person.fullName}`;
  const space = /^\s/u.test(rest) ? '' : ' ';
  const next = `${text.slice(0, anchor)}${mention}${space}${rest}`;
  const position = anchor + mention.length + 1;
  return {
    text: next,
    caret: position,
    picks: [
      ...shiftPicks(text, next, picks, position),
      { userId: person.userId, fullName: person.fullName, start: anchor },
    ],
  };
}

export const picksOfStored = (
  body: string,
  mentions: readonly { readonly userId: string; readonly fullName: string }[],
): MentionPick[] =>
  presentMentions(
    body,
    mentions.map((mention) => ({ ...mention, start: null })),
  );

export const appendPicks = (
  failed: readonly MentionPick[],
  failedText: string,
  typedSince: readonly MentionPick[],
  typed: string,
): MentionPick[] =>
  typed
    ? [
        ...failed,
        ...typedSince.map((pick) => ({
          ...pick,
          start:
            pick.start === null ? null : pick.start + failedText.length + 1,
        })),
      ]
    : [...failed];
