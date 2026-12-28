import { cleanup, render, screen } from '@testing-library/react';
import { createTranslator, NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { CandidateHistoryRow } from '@/components/candidates/candidate-history-row';
import {
  describeHistoryEvent,
  historyEventDetails,
} from '@/lib/candidate-history-text';
import { candidateHistoryEventSchema } from '@/lib/schemas/candidate-card';
import { vacancyHistoryEventSchema } from '@/lib/schemas/vacancy-history-page';
import { describeVacancyHistoryEvent } from '@/lib/vacancy-history-text';
import messages from '@/messages/uk.json';

const t = createTranslator({
  locale: 'uk',
  namespace: 'candidates',
  messages,
  onError(error) {
    throw error;
  },
});
const base = {
  id: '1',
  occurredAt: '2026-12-07T10:00:00.000Z',
  actor: null,
};
const event = (type: string, extra: object = {}) =>
  candidateHistoryEventSchema.parse({
    ...base,
    applicationId: null,
    type,
    ...extra,
  });
const vacancyText = (type: string, data?: object) =>
  describeVacancyHistoryEvent(
    vacancyHistoryEventSchema.parse({
      ...base,
      type,
      candidate: null,
      data,
    }),
    {
      t: createTranslator({ locale: 'uk', namespace: 'vacancies', messages }),
      stages: createTranslator({
        locale: 'uk',
        namespace: 'candidates.stages',
        messages,
      }),
      candidates: t,
      money: () => '',
    },
  );

const dates = { startDate: '2026-12-01', endDate: '2027-02-28' };
const COMMENT = 'Добре показав себе';

afterEach(cleanup);

describe('probation history texts [HIST-02, D289, D291]', () => {
  it.each([
    ['probation.started', {}, 'Перший робочий день підтверджено'],
    ['probation.passed', {}, 'Випробування пройдено'],
    ['probation.passed', { early: true }, 'Випробування пройдено достроково'],
    [
      'probation.passed',
      { early: true, override: true },
      'Достроково з винятком',
    ],
    ['probation.failed', {}, 'Випробувальний термін не пройдено'],
    ['probation.corrected', {}, 'Дату початку виправлено'],
    ['probation.reopened', {}, 'Завершення випробування скасовано'],
  ])('%s %j', (type, data, sentence) => {
    expect(describeHistoryEvent(event(type, { data }), t)).toBe(sentence);
    expect(vacancyText(type, data).sentence).toBe(sentence);
  });

  it('names a no-show on the stage row', () => {
    const data = {
      from: 'OFFER',
      to: 'REJECTED',
      via: 'FIRST_DAY_NO_SHOW',
    };
    const row = event('application.stage_changed', { data, comment: COMMENT });
    expect(describeHistoryEvent(row, t)).toBe('Не вийшов на роботу');
    expect(historyEventDetails(row, t)).toEqual([`Коментар: ${COMMENT}`]);
    expect(
      vacancyText('application.stage_changed', {
        from: 'OFFER',
        to: 'REJECTED',
        noShow: true,
      }).sentence,
    ).toBe('Не вийшов на роботу');
  });

  it('lists dates, reason and comment', () => {
    const failed = event('probation.failed', {
      data: dates,
      reason: 'Інше',
      comment: COMMENT,
    });
    expect(historyEventDetails(failed, t)).toEqual([
      'Початок: 01.12.2026',
      'Кінець: 28.02.2027',
      'Причина: Інше',
      `Коментар: ${COMMENT}`,
    ]);
    expect(vacancyText('probation.failed', dates).details).toEqual([
      'Початок: 01.12.2026',
      'Кінець: 28.02.2027',
    ]);
  });

  it('keeps both values of a correction', () => {
    const corrected = event('probation.corrected', {
      data: {
        ...dates,
        previousStartDate: '2026-12-02',
        previousEndDate: '2027-03-01',
      },
    });
    expect(historyEventDetails(corrected, t)).toEqual([
      'Початок: 02.12.2026 → 01.12.2026',
      'Кінець: 01.03.2027 → 28.02.2027',
    ]);
  });

  it('renders the comment under the row', () => {
    render(
      createElement(NextIntlClientProvider, {
        locale: 'uk',
        timeZone: 'Europe/Kyiv',
        messages: { candidates: messages.candidates },
        children: createElement(
          'ul',
          null,
          createElement(CandidateHistoryRow, {
            event: event('probation.passed', { comment: COMMENT }),
          }),
        ),
      }),
    );
    expect(screen.getByText(`Коментар: ${COMMENT}`)).toBeTruthy();
  });

  it('names a filled vacancy', () => {
    expect(
      vacancyText('vacancy.status_changed', { from: 'OPEN', to: 'FILLED' })
        .sentence,
    ).toBe('Вакансію заповнено');
  });
});
