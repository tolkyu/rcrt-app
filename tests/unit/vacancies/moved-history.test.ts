import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { describeHistoryEvent } from '@/lib/candidate-history-text';
import { candidateHistoryEventSchema } from '@/lib/schemas/candidate-card';
import { vacancyHistoryEventSchema } from '@/lib/schemas/vacancy-history-page';
import { describeVacancyHistoryEvent } from '@/lib/vacancy-history-text';
import messages from '@/messages/uk.json';

const base = { id: '1', occurredAt: '2026-12-21T08:00:00.000Z', actor: null };
const vacancy = {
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
const candidate = createTranslator({
  locale: 'uk',
  messages,
  namespace: 'candidates',
});

describe('history of a moved application [ADR-024 §19.1]', () => {
  it.each([
    [
      { from: 'V-0001', to: 'V-0002' },
      'Переведено з вакансії V-0001 на вакансію V-0002',
    ],
    [{ from: 'V-0001', to: null }, 'Переведено з вакансії V-0001'],
    [{ from: null, to: 'V-0002' }, 'Переведено на вакансію V-0002'],
    [{ from: null, to: null }, 'Переведено на іншу вакансію'],
    [undefined, 'Переведено на іншу вакансію'],
  ])('reads %j in both timelines', (data, sentence) => {
    expect(
      describeHistoryEvent(
        candidateHistoryEventSchema.parse({
          ...base,
          applicationId: null,
          type: 'application.vacancy_changed',
          data,
        }),
        candidate,
      ),
    ).toBe(sentence);
    expect(
      describeVacancyHistoryEvent(
        vacancyHistoryEventSchema.parse({
          ...base,
          type: 'application.vacancy_changed',
          candidate: null,
          data,
        }),
        vacancy,
      ),
    ).toEqual({ sentence, details: [] });
  });

  it('never accepts ids or titles in the data', () => {
    expect(
      candidateHistoryEventSchema.safeParse({
        ...base,
        applicationId: null,
        type: 'application.vacancy_changed',
        data: { from: '10000000-0000-4000-8000-000000000001', to: null },
      }).success,
    ).toBe(false);
  });
});
