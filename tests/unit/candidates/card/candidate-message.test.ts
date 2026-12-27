import { createTranslator } from 'use-intl/core';
import { describe, expect, it } from 'vitest';
import {
  candidateMessage,
  polygraphMessage,
  type CandidateMessageInput,
} from '@/lib/candidate-message';
import messages from '../../../../messages/uk.json' with { type: 'json' };

const t = createTranslator({
  locale: 'uk',
  messages,
  namespace: 'applications.pipeline.message',
  timeZone: 'Europe/Kyiv',
});
const URL = 'https://meet.google.com/abc-defg-hij';
const NOW = new Date('2026-12-24T09:00:00Z');
const input: CandidateMessageInput = {
  kind: 'TL_INTERVIEW',
  change: 'invite',
  startsAt: '2026-12-28T13:00:00.000Z',
  durationMinutes: 45,
  meetUrl: URL,
};
const AT = '28.12.2026 о 15:00 (за Києвом)';
const TAIL = `Посилання: ${URL}\nЯкщо час не підходить, напишіть мені.`;

describe('ready message for the candidate [D211]', () => {
  it.each([
    [
      'TL_INTERVIEW',
      'invite',
      `Добрий день! Запрошуємо на співбесіду ${AT}, тривалість 45 хв. ${TAIL}`,
    ],
    [
      'TL_INTERVIEW',
      'moved',
      `Добрий день! Співбесіду перенесено на ${AT}, тривалість 45 хв. ${TAIL}`,
    ],
    [
      'TL_INTERVIEW',
      'link',
      `Добрий день! Для співбесіди ${AT} змінилося посилання, час той самий. Нове посилання: ${URL}`,
    ],
    [
      'SCREENING',
      'invite',
      `Добрий день! Запрошуємо на скринінг-дзвінок ${AT}. ${TAIL}`,
    ],
    [
      'SCREENING',
      'moved',
      `Добрий день! Скринінг-дзвінок перенесено на ${AT}. ${TAIL}`,
    ],
    [
      'SCREENING',
      'link',
      `Добрий день! Для скринінг-дзвінка ${AT} змінилося посилання, час той самий. Нове посилання: ${URL}`,
    ],
  ] as const)('%s %s', (kind, change, expected) => {
    expect(candidateMessage(t, { ...input, kind, change }, NOW)).toBe(expected);
  });

  it('keeps Kyiv time in summer', () => {
    expect(
      candidateMessage(
        t,
        { ...input, startsAt: '2027-07-05T12:00:00.000Z' },
        NOW,
      ),
    ).toContain('05.07.2027 о 15:00');
  });

  it.each([
    ['there is no link', { meetUrl: null }],
    ['the link is empty', { meetUrl: '' }],
    ['the time is past', { startsAt: '2026-12-24T08:59:00.000Z' }],
    ['the call starts now', { startsAt: NOW.toISOString() }],
    ['the time is not a date', { startsAt: 'later' }],
  ])('is absent when %s', (_name, change) => {
    expect(candidateMessage(t, { ...input, ...change }, NOW)).toBeNull();
  });
});

describe('polygraph ready message [POLY-02, D244, D258]', () => {
  const session = {
    kind: 'INVITATION' as const,
    scheduledAt: '2026-12-28T13:00:00.000Z',
    city: 'Київ',
    address: 'вул. Тестова, 1',
    directions: null,
  };
  const END = '\nЯкщо час не підходить, напишіть мені.';
  const PLACE = 'Місце: Київ, вул. Тестова, 1';

  it.each([
    [
      'INVITATION',
      null,
      `Добрий день! Запрошуємо на поліграф ${AT}. ${PLACE}${END}`,
    ],
    [
      'INVITATION',
      'Вхід праворуч',
      `Добрий день! Запрошуємо на поліграф ${AT}. ${PLACE}\nЯк знайти: Вхід праворуч${END}`,
    ],
    [
      'RESCHEDULED',
      null,
      `Добрий день! Поліграф перенесено. Новий час: ${AT}. ${PLACE}${END}`,
    ],
    [
      'RESCHEDULED',
      "Ліфт {3}, 'ліве' крило",
      `Добрий день! Поліграф перенесено. Новий час: ${AT}. ${PLACE}\nЯк знайти: Ліфт {3}, 'ліве' крило${END}`,
    ],
  ] as const)('%s with directions %s', (kind, directions, expected) => {
    expect(polygraphMessage(t, { ...session, kind, directions }, NOW)).toBe(
      expected,
    );
  });

  it.each([
    ['the start has passed', '2026-12-24T08:59:00.000Z'],
    ['the session starts now', NOW.toISOString()],
    ['the time is not a date', 'later'],
  ])('is absent when %s', (_name, scheduledAt) => {
    expect(polygraphMessage(t, { ...session, scheduledAt }, NOW)).toBeNull();
  });
});
