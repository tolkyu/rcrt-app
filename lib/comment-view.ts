import { hasOnlyReasonChars, normalizeReason } from './reason-text';
import { reasonLength } from './reason-length';
import type { CommentDto } from './schemas/comment';

export type TextProblem = 'empty' | 'chars' | 'long';

export function textProblem(value: string, max: number): TextProblem | null {
  if (!normalizeReason(value)) return 'empty';
  if (!hasOnlyReasonChars(value)) return 'chars';
  return reasonLength(value) > max ? 'long' : null;
}

export const restoreDraft = (failed: string, typedSince: string): string =>
  typedSince ? `${failed}\n${typedSince}` : failed;

export function oldestFirst<T extends { id: string }>(
  pages: readonly { readonly items: readonly T[] }[],
): T[] {
  const seen = new Set<string>();
  const newestFirst = pages
    .flatMap((page) => page.items)
    .filter((item) => !seen.has(item.id) && seen.add(item.id));
  return newestFirst.reverse();
}

export interface TextPart {
  readonly text: string;
  readonly mention: boolean;
}

export function splitMentions(
  body: string,
  mentions: Readonly<CommentDto['mentions']>,
): TextPart[] {
  const names = [...new Set(mentions.map((item) => `@${item.fullName}`))].sort(
    (left, right) => right.length - left.length,
  );
  if (!names.length) return [{ text: body, mention: false }];
  const pattern = new RegExp(
    `(${names.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`,
    'u',
  );
  return body
    .split(pattern)
    .map((text, index) => ({ text, mention: index % 2 === 1 }))
    .filter((part) => part.text);
}
