import { describe, expect, it } from 'vitest';
import { CANDIDATE_EMAIL_TYPES } from '@/lib/interview-options';
import { staffCalendar } from '@/server/integrations/calendar/ics';
import {
  cancellationText,
  candidateLetter,
  candidateLetterText,
} from '@/server/integrations/email/candidate-templates';

const input = {
  to: 'person@fixture.test',
  replyTo: 'recruiter@fixture.test',
  sender: { companyName: 'Фікстура', from: 'jobs@fixture.test' },
  candidateName: 'Дарʼя Тестова',
  startsAt: new Date('2026-12-28T12:30:00Z'),
  durationMinutes: 45,
  meetUrl: 'https://meet.google.com/abc-defg-hij',
  interviewId: '7d0f2f4e-0000-4000-8000-000000000001',
  revision: 3,
  issuedAt: new Date('2026-12-23T08:00:00.123Z'),
};
const when = '28.12.2026 о 14:30 (за Києвом)';
const link = `Посилання: ${input.meetUrl}`;
const invite = (kind: string) =>
  `Добрий день, Дарʼя Тестова! Запрошуємо на ${kind} ${when}, тривалість 45 хв. ${link}. Якщо час не підходить, відповідайте на цей лист.`;
const changed = `Новий час: ${when}. ${link}`;
const remind = `Нагадуємо: співбесіда ${when}. ${link}`;

const newLink = (kind: string) =>
  `Добрий день, Дарʼя Тестова! Для ${kind} ${when} змінилося посилання, час той самий. Нове посилання: ${input.meetUrl}`;

const expected = {
  SCREENING_INVITE: [
    'Запрошення на скринінг-дзвінок · Фікстура',
    invite('скринінг-дзвінок'),
    false,
  ],
  SCREENING_CHANGED: ['Скринінг-дзвінок перенесено · Фікстура', changed, false],
  SCREENING_LINK_CHANGED: [
    'Нове посилання на скринінг-дзвінок · Фікстура',
    newLink('скринінг-дзвінка'),
    false,
  ],
  TL_LINK_CHANGED: [
    'Нове посилання на співбесіду · Фікстура',
    newLink('співбесіди'),
    true,
  ],
  TL_INVITE: [
    'Запрошення на співбесіду · Фікстура',
    invite('співбесіду'),
    true,
  ],
  TL_CHANGED: ['Співбесіду перенесено · Фікстура', changed, true],
  TL_REMINDER_24H: ['Нагадування про співбесіду · Фікстура', remind, false],
  TL_REMINDER_1H: ['Нагадування про співбесіду · Фікстура', remind, false],
} as const;

const decode = (content: string) =>
  Buffer.from(content, 'base64').toString('utf8');
const unfold = (ics: string) => ics.replaceAll('\r\n ', '');
const ics = (overrides: Partial<typeof input> = {}) =>
  decode(
    candidateLetter({ ...input, ...overrides, type: 'TL_INVITE' })
      .attachments![0]!.content,
  );

describe('candidate letters', () => {
  it.each(CANDIDATE_EMAIL_TYPES)('%s has the D200 texts', (type) => {
    const [subject, text, calendar] = expected[type];
    const letter = candidateLetter({ ...input, type });
    expect(letter).toMatchObject({
      to: input.to,
      replyTo: input.replyTo,
      from: { email: 'jobs@fixture.test', name: 'Фікстура · рекрутинг' },
      subject,
      text,
    });
    expect(letter.html).toContain(
      `<a href="${input.meetUrl}">${input.meetUrl}</a>`,
    );
    expect(letter.html.replace(/<[^>]+>/g, '')).toBe(text);
    expect(letter.attachments?.map((file) => file.filename)).toEqual(
      calendar ? ['interview.ics'] : undefined,
    );
  });

  it('adds no link without a meeting address', () => {
    const letter = candidateLetter({
      ...input,
      type: 'TL_REMINDER_1H',
      meetUrl: '',
    });
    expect(letter.html).not.toContain('<a ');
    expect(letter.html.replace(/<[^>]+>/g, '')).toBe(letter.text);
  });

  it('keeps the ready cancellation text', () => {
    expect(cancellationText(input)).toBe(
      `Добрий день, Дарʼя Тестова! Співбесіду ${when} скасовано.`,
    );
  });

  it.each([
    ['2027-03-27T10:00:00Z', '27.03.2027 о 12:00'],
    ['2027-03-28T10:00:00Z', '28.03.2027 о 13:00'],
    ['2027-10-30T10:00:00Z', '30.10.2027 о 13:00'],
    ['2027-10-31T10:00:00Z', '31.10.2027 о 12:00'],
    ['2026-12-31T22:30:00Z', '01.01.2027 о 00:30'],
  ])('shows %s in Kyiv time', (at, shown) => {
    expect(
      candidateLetterText('TL_REMINDER_1H', {
        ...input,
        startsAt: new Date(at),
      }),
    ).toContain(shown);
  });

  it('escapes a hostile name and keeps it on one line', () => {
    const letter = candidateLetter({
      ...input,
      type: 'TL_INVITE',
      candidateName:
        'O\'Brien <img src=x onerror="a()"> & {name}\r\nBcc: x\u2028y',
    });
    expect(letter.html).not.toContain('<img');
    expect(letter.html).toContain(
      'O&#39;Brien &lt;img src=x onerror=&quot;a()&quot;&gt; &amp; {name} Bcc: x y!',
    );
    expect(letter.text).not.toMatch(/[\r\n\u2028]/);
    expect(letter.subject).not.toContain('Brien');
    expect(letter.attachments![0]!.filename).toBe('interview.ics');
    expect(decode(letter.attachments![0]!.content)).not.toContain('Brien');
  });

  it('keeps a long name whole', () => {
    const candidateName = 'Ї'.repeat(200);
    expect(
      candidateLetter({ ...input, type: 'TL_INVITE', candidateName }).text,
    ).toContain(candidateName);
  });
});

describe('calendar file', () => {
  it('is a stable UTC event without personal or vacancy data', () => {
    expect(ics()).toBe(
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Hiring//Interview//UK',
        'CALSCALE:GREGORIAN',
        'BEGIN:VEVENT',
        `UID:${input.interviewId}`,
        'SEQUENCE:3',
        'DTSTAMP:20261223T080000Z',
        'DTSTART:20261228T123000Z',
        'DTEND:20261228T131500Z',
        'SUMMARY:Співбесіда · Фікстура',
        `LOCATION:${input.meetUrl}`,
        `URL:${input.meetUrl}`,
        'END:VEVENT',
        'END:VCALENDAR',
        '',
      ].join('\r\n'),
    );
    expect(ics()).toBe(ics());
  });

  it('escapes text values and cannot be given a new property', () => {
    const file = ics({
      sender: {
        companyName: 'A\\B; C, D\r\nATTENDEE:x',
        from: 'jobs@fixture.test',
      },
    });
    expect(unfold(file)).toContain(
      'SUMMARY:Співбесіда · A\\\\B\\; C\\, D\\nATTENDEE:x\r\n',
    );
    expect(file).not.toMatch(/\r\nATTENDEE/);
  });

  it.each([1, 2, 3, 4])(
    'folds Cyrillic and emoji by octets without splitting a character (shift %i)',
    (shift) => {
      const companyName = 'a'.repeat(shift) + 'Ї😀'.repeat(60);
      const file = ics({ sender: { companyName, from: 'jobs@fixture.test' } });
      for (const line of file.split('\r\n'))
        expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
      expect(file).not.toContain('\uFFFD');
      expect(unfold(file)).toContain(`SUMMARY:Співбесіда · ${companyName}\r\n`);
    },
  );

  it('names the candidate and the vacancy only in the staff file', () => {
    const file = unfold(
      staffCalendar({
        ...input,
        candidateName: 'Дарʼя О’Тест, мол.',
        vacancyTitle: 'Медіабаєр; Facebook',
      }),
    );
    expect(file).toContain(
      'SUMMARY:Співбесіда: Дарʼя О’Тест\\, мол.\\, Медіабаєр\\; Facebook\r\n',
    );
    expect(file).not.toContain('@fixture.test');
  });
});
