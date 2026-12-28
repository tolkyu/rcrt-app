import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import messages from '@/messages/uk.json';
import {
  HISTORY_EVENT_TYPES,
  type HistoryEventType,
} from '@/lib/candidate-history';
import { APPLICATION_STAGES } from '@/lib/candidate-options';
import { describeHistoryEvent } from '@/lib/candidate-history-text';
import { historyActorText } from '@/lib/history-actor';
import { candidateHistoryEventSchema } from '@/lib/schemas/candidate-card';

const t = createTranslator({
  locale: 'uk',
  namespace: 'candidates',
  messages,
  onError(error) {
    throw error;
  },
});
const base = {
  id: '9007199254740993',
  occurredAt: '2026-12-07T10:00:00.000Z',
  actor: null,
  applicationId: null,
};
const event = (type: HistoryEventType, data?: unknown) =>
  candidateHistoryEventSchema.parse({ ...base, type, data });

const sentences = [
  ['polygraph.assigned', 'Призначено HR-менеджера на поліграф'],
  ['polygraph.scheduled', 'Поліграф заплановано'],
  ['polygraph.rescheduled', 'Час або місце поліграфа змінено'],
  ['polygraph.no_show', 'Кандидат не зʼявився на поліграф'],
  ['polygraph.result_recorded', 'Висновок поліграфа завантажено'],
  ['polygraph.result_returned', 'Результат поліграфа повернуто на виправлення'],
  ['polygraph.reviewed', 'Результат поліграфа перевірено'],
  ['polygraph.retake_requested', 'Призначено новий поліграф'],
  ['polygraph.cancelled', 'Поліграф скасовано'],

  ['offer.drafted', 'Створено чернетку оферу'],
  ['offer.updated', 'Чернетку оферу змінено'],
  ['offer.letter_prepared', 'Лист-офер сформовано'],
  ['offer.sent', 'Офер надіслано вручну'],
  ['offer.accepted', 'Офер прийнято'],
  ['offer.declined', 'Офер відхилено'],
  ['offer.expired', 'Термін дії оферу минув'],
  ['offer.superseded', 'Версію оферу замінено'],
  ['application.created', 'Створено кандидатуру'],
  ['application.stage_changed', 'Змінено етап кандидатури'],
  ['application.force_moved', 'Примусове переміщення кандидатури'],
  ['candidate.updated', 'Оновлено профіль кандидата'],
  ['candidate.flag_set', 'Додано позначку кандидата'],
  ['candidate.flag_cleared', 'Знято позначку кандидата'],
  ['candidate.file_uploaded', 'Завантажено файл'],
  ['candidate.file_removed', 'Видалено файл'],
  ['candidate.created', 'Створено кандидата'],
  ['candidate.merged', 'Обʼєднано профілі кандидатів'],
  ['candidate.vertical_transferred', 'Кандидата перенесено до іншої вертикалі'],
  ['candidate.deleted', 'Видалено кандидата'],
  ['candidate.photo_set', 'Оновлено фото кандидата'],
  ['candidate.photo_removed', 'Видалено фото кандидата'],
  ['application.owner_reassigned', 'Змінено відповідального за кандидатуру'],
  ['comment.added', 'Додано коментар'],
  ['interview.scheduled', 'Заплановано співбесіду'],
  ['interview.completed', 'Співбесіду проведено'],
  ['application.tl_accepted', 'Тімлід прийняв кандидата'],
  ['application.team_lead_changed', 'Тімліда змінено'],
  ['application.vacancy_changed', 'Переведено на іншу вакансію'],
  ['application.handed_over', 'Відмову тімліда передано далі'],
  ['application.handover_revoked', 'Передачу відмови скасовано'],
  ['application.reactivated', 'Повернено в роботу'],
  ['interview.updated', 'Дані зустрічі змінено'],
  [
    'interview.reschedule_answered',
    'Запит на перенесення закрито без відповіді',
  ],
  ['interview.result_recorded', 'Співбесіду проведено'],
  ['interview.reschedule_requested', 'Запит на перенесення'],
  ['interview.reschedule_escalated', 'Тімлід повторно переносить співбесіду'],
  ['interview.no_show', 'Подія кандидата'],
  ['probation.started', 'Перший робочий день підтверджено'],
  ['probation.passed', 'Випробування пройдено'],
  ['probation.failed', 'Випробувальний термін не пройдено'],
  ['probation.corrected', 'Дату початку виправлено'],
  ['probation.reopened', 'Завершення випробування скасовано'],
] satisfies readonly (readonly [HistoryEventType, string])[];

describe('projected history sentences with real Ukrainian translations', () => {
  it('covers every current allowed event variant', () => {
    expect(sentences.map(([type]) => type).sort()).toEqual(
      [...HISTORY_EVENT_TYPES].sort(),
    );
  });
  it.each(sentences)(
    '%s has a safe sentence without optional payload',
    (type, expected) => {
      expect(describeHistoryEvent(event(type), t)).toBe(expected);
    },
  );
  it.each([
    ['DIRECT', 'Кандидатуру створено напряму'],
    ['POSITION', 'Кандидатуру створено з позиції'],
    ['ROUTED', 'Кандидатуру створено після перенаправлення'],
  ])('uses supplied application source %s', (sourceType, expected) => {
    expect(
      describeHistoryEvent(event('application.created', { sourceType }), t),
    ).toBe(expected);
  });
  it.each([
    [true, 'Час співбесіди змінено'],
    [false, 'Дані зустрічі змінено'],
  ])(
    'names a time change only when the time changed: %s',
    (timeChanged, text) => {
      expect(
        describeHistoryEvent(event('interview.updated', { timeChanged }), t),
      ).toBe(text);
    },
  );
  it('formats a scheduled polygraph in Kyiv time without protected details', () => {
    expect(
      describeHistoryEvent(
        event('polygraph.scheduled', {
          attemptNo: 2,
          scheduledAt: '2026-12-07T10:00:00.000Z',
          outcome: 'PASS',
          comment: 'private',
          fileId: 'private',
        }),
        t,
      ),
    ).toBe(
      t('history.events.polygraphScheduled', { time: '07.12.2026, 12:00' }),
    );
  });
  it('uses existing stage labels and never discloses a supplied reason', () => {
    expect(
      describeHistoryEvent(
        event('application.stage_changed', {
          from: 'POLYGRAPH',
          to: 'REJECTED',
          reasonCode: 'private-person@example.org',
        }),
        t,
      ),
    ).toBe('Змінено етап: Поліграф → Відмова');
  });
  it.each([
    [{ via: 'START_SCREENING' }, 'Розпочато скринінг'],
    [{ via: 'SUBMIT_TO_TL' }, 'Передано тімліду'],
    [{ via: 'TL_DECLINE' }, 'Тімлід відхилив кандидата'],
    [
      { via: 'TL_DECLINE', onBehalf: true },
      'Відмову тімліда зафіксовано за нього',
    ],
    [{ via: 'UNDO_REJECT', window: '7D' }, 'Відмову скасовано, етап: Поліграф'],
  ])('words the pipeline step %j', (extra, expected) => {
    const text = describeHistoryEvent(
      event('application.stage_changed', {
        from: 'REJECTED',
        to: 'POLYGRAPH',
        reasonCode: 'SALARY_MISMATCH',
        ...extra,
      }),
      t,
    );
    expect(text).toBe(expected);
    expect(text).not.toContain('SALARY_MISMATCH');
  });
  it.each([
    ['SUBMITTED_TO_TL', 'IN_WORK', 'Повернуто в роботу рекрутера'],
    ['TL_INTERVIEW', 'SUBMITTED_TO_TL', 'Змінено етап: Співбесіда → У тімліда'],
    ['POLYGRAPH', 'TL_INTERVIEW', 'Змінено етап: Поліграф → Співбесіда'],
  ])('words a move back from %s to %s', (from, to, expected) => {
    expect(
      describeHistoryEvent(
        event('application.stage_changed', { from, to, via: 'MOVE_BACK' }),
        t,
      ),
    ).toBe(expected);
  });
  it.each([
    ['interview.scheduled', 'Заплановано скринінг'],
    ['interview.completed', 'Скринінг проведено'],
  ] as const)('%s names the screening', (type, expected) => {
    expect(describeHistoryEvent(event(type, { kind: 'SCREENING' }), t)).toBe(
      expected,
    );
  });
  it.each([
    [true, 'Прийняття тімлідом зафіксовано за нього'],
    [false, 'Тімлід прийняв кандидата'],
  ])('tl_accepted onBehalf=%s', (onBehalf, expected) => {
    expect(
      describeHistoryEvent(event('application.tl_accepted', { onBehalf }), t),
    ).toBe(expected);
  });
  it('names both Team Leads and falls back for an unreadable name', () => {
    expect(
      describeHistoryEvent(
        event('application.team_lead_changed', {
          from: 'Василь Мороз',
          to: 'Тарас Лисенко',
        }),
        t,
      ),
    ).toBe('Тімліда змінено: Василь Мороз → Тарас Лисенко');
    expect(
      describeHistoryEvent(
        event('application.team_lead_changed', { from: null, to: 'Тарас' }),
        t,
      ),
    ).toBe('Тімліда змінено: Користувач недоступний → Тарас');
  });
  it.each(APPLICATION_STAGES)('supports actual supplied stage %s', (stage) => {
    const text = describeHistoryEvent(
      event('application.stage_changed', { from: stage, to: stage }),
      t,
    );
    expect(text).toBe(
      `Змінено етап: ${t(`stages.${stage}`)} → ${t(`stages.${stage}`)}`,
    );
  });
  it.each([
    ['fullName', 'Імʼя та прізвище'],
    ['email', 'Електронна пошта'],
    ['phone', 'Телефон'],
    ['telegram', 'Telegram'],
    ['linkedinUrl', 'LinkedIn'],
    ['portfolioUrls', 'Портфоліо'],
    ['location', 'Місце перебування'],
    ['currentCompany', 'Поточна компанія'],
    ['currentTitle', 'Поточна посада'],
    ['expectedSalary', 'Зарплатні очікування'],
    ['tags', 'Теги'],
    ['sourceChannel', 'Джерело'],
    ['summary', 'Опис'],
  ])('names known field %s without a field value', (field, label) => {
    expect(
      describeHistoryEvent(event('candidate.updated', { fields: [field] }), t),
    ).toBe(`Змінено: ${label}`);
  });
  it('deduplicates known and unknown labels without echoing any unknown code or values', () => {
    const parsed = event('candidate.updated', {
      fields: ['phone', 'PrivateName', 'phone', 'PrivateEmail'],
      old: 'private-person@example.org',
      new: '<img src=x onerror=alert(1)>',
      changes: { phone: '+380671234567' },
    });
    expect(parsed).not.toHaveProperty('data.old');
    expect(parsed).not.toHaveProperty('data.new');
    expect(describeHistoryEvent(parsed, t)).toBe('Змінено: Телефон, Інше поле');
  });
  it('uses a neutral profile update for an empty field list', () => {
    expect(
      describeHistoryEvent(event('candidate.updated', { fields: [] }), t),
    ).toBe('Оновлено профіль кандидата');
  });
  it.each(['candidate.flag_set', 'candidate.flag_cleared'] as const)(
    'names only the supplied known flag for %s',
    (type) => {
      expect(
        describeHistoryEvent(event(type, { flag: 'FORMER_EMPLOYEE' }), t),
      ).toBe(
        type === 'candidate.flag_set'
          ? 'Додано позначку «Колишній працівник»'
          : 'Знято позначку «Колишній працівник»',
      );
    },
  );
  it.each([
    ['candidate.file_uploaded', 'CV', 'Завантажено резюме'],
    ['candidate.file_uploaded', 'OTHER', 'Завантажено файл'],
    ['candidate.file_removed', 'CV', 'Видалено файл: Резюме'],
    ['candidate.file_removed', 'OTHER', 'Видалено файл: Інший файл'],
    ['candidate.file_uploaded', 'PRIVATE_SECRET', 'Завантажено файл'],
    ['candidate.file_removed', 'PRIVATE_SECRET', 'Видалено файл'],
  ] satisfies [HistoryEventType, string, string][])(
    'uses only trusted file labels for %s %s',
    (type, kind, expected) => {
      expect(
        describeHistoryEvent(
          event(type, { kind, filename: 'private-person@example.org' }),
          t,
        ),
      ).toBe(expected);
    },
  );
});

describe('schema and server omission boundary', () => {
  it.each([
    ['application.created', { sourceType: '<script>secret</script>' }],
    ['application.stage_changed', { from: 'NEW', to: 'PRIVATE' }],
    ['candidate.updated', { fields: ['<img src=x>'] }],
    ['candidate.updated', { fields: 'private-person@example.org' }],
    ['candidate.flag_set', { flag: 'PRIVATE_SECRET' }],
    ['candidate.flag_cleared', { flag: 'PRIVATE_SECRET' }],
    ['candidate.file_uploaded', { kind: '<script>secret</script>' }],
    ['candidate.file_removed', { kind: 'private-person@example.org' }],
  ] satisfies [HistoryEventType, unknown][])(
    'rejects malformed %s data and renders its omitted-data projection safely',
    (type, data) => {
      expect(
        candidateHistoryEventSchema.safeParse({ ...base, type, data }).success,
      ).toBe(false);
      const expected = sentences.find(([known]) => known === type)?.[1];
      expect(expected).toBeDefined();
      expect(describeHistoryEvent(event(type), t)).toBe(expected);
    },
  );
  it.each([
    undefined,
    null,
    {
      ...base,
      type: 'candidate.futurePrivateEvent',
      data: { secret: 'private-person@example.org' },
    },
  ])('renders rejected or absent DTO input without echoing it', (input) => {
    const parsed = candidateHistoryEventSchema.safeParse(input);
    expect(parsed.success).toBe(false);
    expect(
      describeHistoryEvent(parsed.success ? parsed.data : undefined, t),
    ).toBe('Подія кандидата');
  });
  it('omits unrelated payload on a bare event without inventing details', () => {
    const parsed = event('candidate.vertical_transferred', {
      from: 'SecretVertical',
      to: 'PrivateVertical',
    });
    expect(parsed).not.toHaveProperty('data');
    expect(describeHistoryEvent(parsed, t)).toBe(
      'Кандидата перенесено до іншої вертикалі',
    );
  });
});

describe('actor labels and read-only card copy', () => {
  it('distinguishes null System from an unavailable actor and marks only explicit inactivity', () => {
    const actor = {
      id: '12345678-abcd-4abc-8abc-abcdefabcdef',
      fullName: 'Ірина Коваль',
      isActive: true,
    };
    expect(historyActorText(null, t)).toBe('Система');
    expect(historyActorText(undefined, t)).toBe('Автор недоступний');
    expect(historyActorText(actor, t)).toBe('Ірина Коваль');
    expect(historyActorText({ ...actor, isActive: false }, t)).toBe(
      'Ірина Коваль (неактивний)',
    );
  });
  it('interpolates supplied probation facts without calculating dates', () => {
    expect(t('card.probation', { day: 35, length: 90 })).toBe('День 35 з 90');
    expect(
      t('card.applicationOption', { number: 'V-0001', title: 'Медіабаєр' }),
    ).toBe('V-0001 · Медіабаєр');
  });
  it.each([
    [1, 'Показано 1 подію'],
    [2, 'Показано 2 події'],
    [5, 'Показано 5 подій'],
    [21, 'Показано 21 подію'],
  ])('uses Ukrainian ICU plural for %s loaded events', (count, expected) => {
    expect(t('history.shown', { count })).toBe(expected);
  });
  it('distinguishes pool, no visible applications, fresh-empty, filtered-empty and separate errors', () => {
    expect(t('card.pool.empty')).toBe('Без вакансії (резерв)');
    expect(t('card.noApplications')).toBe('Немає доступних кандидатур');
    expect(t('history.empty')).toBe('Подій ще немає.');
    expect(t('history.filteredEmpty')).toBe('Подій за цим фільтром немає.');
    expect(
      new Set([t('card.error'), t('history.error'), t('history.pageError')])
        .size,
    ).toBe(3);
    expect(t('card.unavailable')).toBe('Кандидат недоступний');
  });
});

describe('interview history sentences [PIPE-08, RESCH-04, D200]', () => {
  const at = '2027-01-12T13:00:00.000Z';
  it.each([
    [
      'interview.scheduled',
      { kind: 'TL_INTERVIEW', scheduledAt: at },
      'Співбесіду призначено на 12.01.2027, 15:00',
    ],
    ['interview.scheduled', { kind: 'SCREENING' }, 'Заплановано скринінг'],
    [
      'interview.result_recorded',
      { result: 'PASS', onBehalf: false },
      'Співбесіду пройдено',
    ],
    [
      'interview.result_recorded',
      { result: 'REJECT', onBehalf: true },
      'Співбесіду не пройдено від імені тімліда',
    ],
    [
      'interview.reschedule_answered',
      { outcome: 'COUNTERED' },
      'Запропоновано інший час',
    ],
    [
      'interview.reschedule_answered',
      { outcome: 'CLOSED_BY_NO_SHOW' },
      'Запит на перенесення закрито без відповіді',
    ],
    ['interview.no_show', { who: 'CANDIDATE' }, 'Кандидат не зʼявився'],
    ['interview.no_show', { who: 'TL' }, 'Тімлід не зʼявився'],
  ] as const)('%s %j', (type, data, text) => {
    expect(describeHistoryEvent(event(type, data), t)).toBe(text);
  });

  it.each(['SCHEDULE_TL_INTERVIEW', 'TL_INTERVIEW_PASS'] as const)(
    'a %s stage row stays the plain stage change',
    (via) => {
      expect(
        describeHistoryEvent(
          event('application.stage_changed', {
            from: 'TL_INTERVIEW',
            to: 'POLYGRAPH',
            via,
          }),
          t,
        ),
      ).toBe('Змінено етап: Співбесіда → Поліграф');
    },
  );

  it('never carries the Team Lead feedback or ids', () => {
    const parsed = event('interview.result_recorded', {
      result: 'REJECT',
      onBehalf: false,
      interviewId: 'x',
      feedback: 'private',
    });
    expect(JSON.stringify(parsed)).not.toContain('private');
    expect(JSON.stringify(parsed)).not.toContain('interviewId');
  });
});
