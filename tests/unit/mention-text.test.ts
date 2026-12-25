import { describe, expect, it } from 'vitest';
import {
  appendPicks,
  findTerm,
  insertMention,
  mentionIdsOf,
  picksOfStored,
  presentMentions,
  shiftPicks,
  type MentionPick,
} from '@/lib/mention-text';

const pick = (
  userId: string,
  fullName: string,
  start: number | null = null,
): MentionPick => ({ userId, fullName, start });

describe('findTerm [CAND-04]', () => {
  it.each([
    ['@', 1, { anchor: 0, query: '' }],
    ['Привіт @Ол', 10, { anchor: 7, query: 'Ол' }],
    ['@Олена Мел', 10, { anchor: 0, query: 'Олена Мел' }],
    ['@Олена ', 7, { anchor: 0, query: 'Олена' }],
    ['рядок\n@В', 8, { anchor: 6, query: 'В' }],
    ['пошта@dom', 9, null],
    ['@Олена Мельник дякую', 20, null],
    ['@ ', 2, null],
    ['без знака', 9, null],
  ])('reads %j at %i', (text, caret, expected) => {
    expect(findTerm(text, caret)).toEqual(expected);
  });
});

describe('the mentions that stay in the text [CAND-04]', () => {
  const vasyl = pick('1', 'Василь Мороз');
  const ivan = pick('2', 'Іван');
  const full = pick('3', 'Іван Петренко');

  it.each([
    ['@Василь Мороз, глянь', [vasyl], ['1']],
    ['@Василь Мороз-молодший', [vasyl], []],
    ['@Василь Морозко', [vasyl], []],
    ['Василь Мороз', [vasyl], []],
    ['@Іван Петренко тут', [ivan, full], ['3']],
    ['@Іван Петренко і @Іван', [full, ivan], ['3', '2']],
    ['@Іванна', [ivan], []],
    ['@Василь Мороз і @Василь Мороз', [vasyl, vasyl], ['1']],
  ])('in %j', (text, picks, ids) => {
    expect(mentionIdsOf(text, picks)).toEqual(ids);
  });

  const first = pick('a', 'Олег Коваль', 0);
  const second = pick('b', 'Олег Коваль', 13);
  const both = '@Олег Коваль @Олег Коваль ';

  it('keeps the person whose own occurrence stays among two namesakes', () => {
    const next = '@Олег Коваль ';
    const picks = shiftPicks(both, next, [first, second], 0);
    expect(mentionIdsOf(next, picks)).toEqual(['b']);
    const tail = shiftPicks(both, next, [first, second], next.length);
    expect(mentionIdsOf(next, tail)).toEqual(['a']);
  });

  it('moves positions with text typed before them', () => {
    const next = `Ось ${both}`;
    const picks = shiftPicks(both, next, [first, second], 4);
    expect(presentMentions(next, picks).map((item) => item.start)).toEqual([
      4, 17,
    ]);
  });

  it('brings a mention back when its name returns to the text', () => {
    const broken = shiftPicks('@Іван ', '@Іва ', [pick('2', 'Іван', 0)], 4);
    expect(mentionIdsOf('@Іва ', broken)).toEqual([]);
    expect(mentionIdsOf('@Іван ', broken)).toEqual(['2']);
  });

  it('inserts the name at the caret with one space', () => {
    expect(insertMention('Гей @Ва далі', 7, 4, vasyl, [])).toEqual({
      text: 'Гей @Василь Мороз далі',
      caret: 18,
      picks: [pick('1', 'Василь Мороз', 4)],
    });
    expect(insertMention('@', 1, 0, ivan, []).text).toBe('@Іван ');
  });

  it('reads the stored mentions of a comment', () => {
    expect(
      picksOfStored('@Іван, привіт', [{ userId: '2', fullName: 'Іван' }]),
    ).toEqual([pick('2', 'Іван', 0)]);
    expect(
      picksOfStored('без імені', [{ userId: '2', fullName: 'Іван' }]),
    ).toEqual([]);
  });

  it('keeps positions when a failed text returns before new typing', () => {
    expect(
      appendPicks([pick('1', 'А', 0)], '@А x', [pick('2', 'Б', 0)], '@Б').map(
        (item) => item.start,
      ),
    ).toEqual([0, 5]);
    expect(appendPicks([pick('1', 'А', 0)], '@А', [], '')).toHaveLength(1);
  });
});
