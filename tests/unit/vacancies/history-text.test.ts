import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import type { VacancyHistoryEvent } from '@/lib/schemas/vacancy-history-page';
import { describeVacancyHistoryEvent } from '@/lib/vacancy-history-text';
import messages from '@/messages/uk.json';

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
  money: (minor: string, currency: string) => `${minor} ${currency}`,
};
const base = {
  id: '1',
  occurredAt: '2026-11-20T08:00:00.000Z',
  actor: null,
};
const POSITION = '00000000-0000-4000-8000-000000000001';
const describeEvent = (event: object) =>
  describeVacancyHistoryEvent(
    { ...base, ...event } as VacancyHistoryEvent,
    translators,
  );

describe('vacancy history sentences [STORY-VAC-04-5, HIST-01, D137]', () => {
  it.each([
    [{ type: 'vacancy.created' }, 'Вакансію створено'],
    [{ type: 'vacancy.deleted' }, 'Вакансію видалено'],
    [{ type: 'vacancy.updated' }, 'Вакансію змінено'],
    [
      {
        type: 'vacancy.updated',
        data: { fields: ['descriptionDoc', 'unheard'] },
      },
      'Змінено: Опис, Інше поле',
    ],
    [
      { type: 'vacancy.status_changed', data: { from: 'DRAFT', to: 'OPEN' } },
      'Вакансію опубліковано',
    ],
    [
      { type: 'vacancy.status_changed', data: { from: 'OPEN', to: 'ON_HOLD' } },
      'Вакансію призупинено',
    ],
    [
      { type: 'vacancy.status_changed', data: { from: 'ON_HOLD', to: 'OPEN' } },
      'Вакансію відновлено',
    ],
    [
      { type: 'vacancy.status_changed', data: { from: 'FILLED', to: 'OPEN' } },
      'Вакансію відкрито знову',
    ],
    [
      { type: 'vacancy.status_changed', data: { from: 'OPEN', to: 'FILLED' } },
      'Вакансію заповнено',
    ],
    [{ type: 'vacancy.status_changed' }, 'Статус вакансії змінено'],
    [
      {
        type: 'vacancy.urgency_changed',
        data: { from: 'NORMAL', to: 'URGENT' },
      },
      'Терміновість змінено: Звичайна → Термінова',
    ],
    [{ type: 'vacancy.urgency_changed' }, 'Терміновість змінено'],
    [
      { type: 'vacancy.team_lead_assigned', data: { user: 'Василь' } },
      'Тімліда призначено: Василь',
    ],
    [{ type: 'vacancy.team_lead_assigned' }, 'Тімліда призначено'],
    [
      { type: 'vacancy.recruiter_assigned', data: { user: 'А', how: 'SELF' } },
      'Вакансію взято в роботу: А',
    ],
    [
      {
        type: 'vacancy.recruiter_assigned',
        data: { user: 'А', how: 'MANAGER' },
      },
      'Рекрутера призначено: А',
    ],
    [
      {
        type: 'vacancy.recruiter_assigned',
        data: { user: 'А', how: 'CREATOR' },
      },
      'Рекрутера призначено при створенні: А',
    ],
    [{ type: 'vacancy.recruiter_assigned' }, 'Рекрутера призначено'],
    [
      { type: 'vacancy.recruiter_unassigned', data: { user: 'А' } },
      'Рекрутера прибрано: А',
    ],
    [{ type: 'vacancy.recruiter_unassigned' }, 'Рекрутера прибрано'],
    [
      { type: 'application.created', candidate: null },
      'Кандидата додано до вакансії',
    ],
    [
      {
        type: 'application.stage_changed',
        candidate: null,
        data: { from: 'NEW', to: 'REJECTED' },
      },
      'Етап змінено: Новий → Відмова',
    ],
    [
      { type: 'application.stage_changed', candidate: null },
      'Етап кандидатури змінено',
    ],
    [
      { type: 'application.owner_reassigned', candidate: null },
      'Змінено відповідального за кандидатуру',
    ],
  ])('%o', (event, sentence) => {
    expect(describeEvent(event).sentence).toBe(sentence);
  });

  it('shows old and new values, with words for empty and unreadable ones', () => {
    const salary = (minMinor: string | null, maxMinor: string | null) => ({
      minMinor,
      maxMinor,
      currency: 'USD',
    });
    expect(
      describeEvent({
        type: 'vacancy.updated',
        data: {
          fields: ['positionId', 'workFormat', 'salary', 'probationDays'],
          positions: { [POSITION]: 'Медіабаєр' },
          changes: [
            { field: 'positionId', old: null, new: POSITION },
            { field: 'workFormat', old: 'REMOTE', new: null },
            {
              field: 'salary',
              old: salary('100', null),
              new: salary('100', '200'),
            },
            { field: 'probationDays', old: 30, new: 90 },
          ],
        },
      }).details,
    ).toEqual([
      'Посада: Не задано → Медіабаєр',
      'Формат роботи: Віддалено → Не задано',
      'Зарплата: від 100 USD → 100 USD – 200 USD',
      'Випробувальний термін: 30 днів → 90 днів',
    ]);
    expect(
      describeEvent({
        type: 'vacancy.updated',
        data: {
          fields: ['positionId'],
          changes: [{ field: 'positionId', old: POSITION, new: null }],
        },
      }).details,
    ).toEqual(['Посада: Посада недоступна → Не задано']);
  });

  it('adds the cancel reason on its own line', () => {
    expect(
      describeEvent({
        type: 'vacancy.status_changed',
        data: { from: 'OPEN', to: 'CANCELLED', reason: 'Дублікат' },
      }),
    ).toEqual({
      sentence: 'Вакансію скасовано',
      details: ['Причина: «Дублікат»'],
    });
  });
});
