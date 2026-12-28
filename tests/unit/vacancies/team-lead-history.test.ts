import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { vacancyHistoryEventSchema } from '@/lib/schemas/vacancy-history-page';
import { VACANCY_HISTORY_EVENT_TYPES } from '@/lib/vacancy-history-types';
import { describeVacancyHistoryEvent } from '@/lib/vacancy-history-text';
import messages from '@/messages/uk.json';

const base = { id: '1', occurredAt: '2026-12-21T08:00:00.000Z', actor: null };
const translators = {
  t: createTranslator({ locale: 'uk', messages, namespace: 'vacancies' }),
  candidates: createTranslator({
    locale: 'uk',
    namespace: 'candidates',
    messages,
  }),
  stages: createTranslator({
    locale: 'uk',
    messages,
    namespace: 'candidates.stages',
  }),
  money: (minor: string) => minor,
};

describe('D189 vacancy Team Lead history', () => {
  it.each([
    [
      { from: 'Василь', to: 'Тарас', removed: false },
      'Тімліда змінено: Василь → Тарас',
    ],
    [{ from: 'Василь', to: null, removed: true }, 'Тімліда знято: Василь'],
    [
      { from: null, to: null, removed: false },
      'Тімліда змінено: Користувач недоступний → Користувач недоступний',
    ],
    [undefined, 'Тімліда змінено'],
  ])('renders names and unavailable users safely', (data, sentence) => {
    const event = vacancyHistoryEventSchema.parse({
      ...base,
      type: 'vacancy.team_lead_changed',
      data,
    });
    expect(describeVacancyHistoryEvent(event, translators)).toEqual({
      sentence,
      details: [],
    });
  });

  it('keeps application Team Lead changes out of vacancy history', () => {
    expect(VACANCY_HISTORY_EVENT_TYPES).not.toContain(
      'application.team_lead_changed',
    );
    expect(
      vacancyHistoryEventSchema.safeParse({
        ...base,
        type: 'application.team_lead_changed',
      }).success,
    ).toBe(false);
  });
});
