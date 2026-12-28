import { createTranslator } from 'next-intl';
import { expect, it } from 'vitest';
import { appClientMessages } from '@/lib/app-client-messages';
import type { VacancyHistoryEvent } from '@/lib/schemas/vacancy-history-page';
import { describeVacancyHistoryEvent } from '@/lib/vacancy-history-text';
import messages from '@/messages/uk.json';

const dates = {
  startDate: '2026-12-01T22:00:00.000Z',
  endDate: '2027-01-15T22:00:00.000Z',
  previousStartDate: '2026-12-02T22:00:00.000Z',
  previousEndDate: '2027-01-16T22:00:00.000Z',
};

const describeWith = (source: typeof messages, event: object) =>
  describeVacancyHistoryEvent(
    {
      id: '1',
      occurredAt: '2026-12-28T08:00:00.000Z',
      actor: null,
      ...event,
    } as VacancyHistoryEvent,
    {
      t: createTranslator({
        locale: 'uk',
        messages: source,
        namespace: 'vacancies',
      }),
      candidates: createTranslator({
        locale: 'uk',
        messages: source,
        namespace: 'candidates',
      }),
      stages: createTranslator({
        locale: 'uk',
        messages: source,
        namespace: 'candidates.stages',
      }),
      money: (minor, currency) => `${minor} ${currency}`,
    },
  );

it.each([
  { type: 'probation.started', data: dates },
  { type: 'probation.passed', data: dates },
  { type: 'probation.passed', data: { ...dates, early: true } },
  { type: 'probation.passed', data: { ...dates, override: true } },
  { type: 'probation.failed', data: dates },
  { type: 'probation.corrected', data: dates },
  { type: 'probation.reopened', data: dates },
  {
    type: 'application.stage_changed',
    data: { from: 'PROBATION', to: 'REJECTED', noShow: true },
  },
])('the page messages carry the text of $type $data', (event) => {
  const page = appClientMessages(messages) as unknown as typeof messages;
  const shown = describeWith(page, event);
  expect(shown).toEqual(describeWith(messages, event));
  expect(JSON.stringify(shown)).not.toContain('history.');
});
