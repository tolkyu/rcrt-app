import { describe, expect, it } from 'vitest';
import {
  oldestFirst,
  restoreDraft,
  splitMentions,
  textProblem,
} from '@/lib/comment-view';

const person = (fullName: string) => ({
  userId: '00000000-0000-4000-8000-000000000001',
  fullName,
});

describe('the text rules of a comment or a note [CAND-04, CAND-07]', () => {
  it.each([
    ['', 'empty'],
    ['  \n\t ', 'empty'],
    ['а'.repeat(10), null],
    [`  ${'а'.repeat(10)}  `, null],
    ['а'.repeat(11), 'long'],
    ['😀'.repeat(10), null],
  ])('%j is %s at a limit of 10', (value, expected) => {
    expect(textProblem(value, 10)).toBe(expected);
  });

  it('returns a failed text before anything typed since', () => {
    expect(restoreDraft('перший', '')).toBe('перший');
    expect(restoreDraft('перший', 'другий')).toBe('перший\nдругий');
  });

  it('shows the pages oldest first and each comment once', () => {
    const page = (...ids: string[]) => ({ items: ids.map((id) => ({ id })) });
    expect(
      oldestFirst([page('5', '4'), page('4', '3')]).map((item) => item.id),
    ).toEqual(['3', '4', '5']);
  });

  it.each([
    ['без згадок', [], ['без згадок']],
    [
      '@Олена Мельник, дивись',
      ['Олена Мельник'],
      ['*@Олена Мельник', ', дивись'],
    ],
    [
      'до @Іван Петренко і @Іван',
      ['Іван', 'Іван Петренко'],
      ['до ', '*@Іван Петренко', ' і ', '*@Іван'],
    ],
    ['@A.B (x)', ['A.B (x)'], ['*@A.B (x)']],
    ['Олена Мельник без знака', ['Олена Мельник'], ['Олена Мельник без знака']],
  ])('marks the mentions of %j', (body, names, expected) => {
    expect(
      splitMentions(body, names.map(person)).map(
        (part) => `${part.mention ? '*' : ''}${part.text}`,
      ),
    ).toEqual(expected);
  });
});
