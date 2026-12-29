import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { vacancyHistoryPageSchema } from '@/lib/schemas/vacancy-history-page';
import { describeVacancyHistoryEvent } from '@/lib/vacancy-history-text';
import messages from '@/messages/uk.json';

const translators = {
  t: createTranslator({ locale: 'uk', messages, namespace: 'vacancies' }),
  stages: createTranslator({
    locale: 'uk',
    messages,
    namespace: 'candidates.stages',
  }),
  candidates: createTranslator({
    locale: 'uk',
    messages,
    namespace: 'candidates',
  }),
  money: (minor: string) => minor,
};

const inherited = { override: false, amountMinor: null };
const removed = { override: true, amountMinor: null };
const own = { override: true, amountMinor: '150000' };

const describeChange = (data: unknown) => {
  const [event] = vacancyHistoryPageSchema.parse({
    items: [
      {
        id: '1',
        occurredAt: '2026-12-29T10:00:00.000Z',
        actor: null,
        type: 'vacancy.bonus_changed',
        data,
      },
    ],
    nextCursor: null,
  }).items;
  return describeVacancyHistoryEvent(event!, translators);
};

describe('vacancy bonus history row [BONUS-16]', () => {
  it.each([
    [inherited, own, 'Бонус: Як у посади → 1 500 USD'],
    [own, removed, 'Бонус: 1 500 USD → Без бонусу'],
    [removed, inherited, 'Бонус: Без бонусу → Як у посади'],
  ])('shows %o to %o', (from, to, line) => {
    const { sentence, details } = describeChange({
      from,
      to,
      reason: 'Терміново',
    });
    expect(sentence).toBe('Змінено бонус вакансії');
    expect(details.map((text) => text.replace(/\s/g, ' '))).toEqual([
      line,
      'Причина: «Терміново»',
    ]);
  });

  it('keeps the sentence without data', () => {
    expect(describeChange(undefined)).toEqual({
      sentence: 'Змінено бонус вакансії',
      details: [],
    });
  });
});
