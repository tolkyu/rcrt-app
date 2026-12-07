import { describe, expect, it } from 'vitest';
import {
  parseEmail,
  parseLinkedin,
  parsePhone,
  parsePortfolioUrl,
  parseTelegram,
} from '@/lib/candidate-contacts';

describe('candidate email [CAND-01, CAND-02]', () => {
  it('trims, keeps the typed case for display and lower-cases the key', () => {
    expect(parseEmail(' Olena.Shevchuk@Example.com ')).toEqual({
      value: 'Olena.Shevchuk@Example.com',
      key: 'olena.shevchuk@example.com',
    });
  });
  it.each(['', 'olena', 'olena@', '@example.com', 'a b@example.com'])(
    'refuses %j',
    (raw) => expect(parseEmail(raw)).toBeNull(),
  );
});

describe('candidate phone to E.164, Ukraine by default [D140]', () => {
  it.each([
    ['067 123 45 67', '+380671234567'],
    ['0671234567', '+380671234567'],
    ['+38 (067) 123-45-67', '+380671234567'],
    ['380671234567', '+380671234567'],
    ['80671234567', '+380671234567'],
    ['671234567', '+380671234567'],
    ['00380671234567', '+380671234567'],
    ['+48 601 234 567', '+48601234567'],
    ['0048601234567', '+48601234567'],
  ])('%s -> %s', (raw, e164) =>
    expect(parsePhone(raw)).toEqual({ value: e164, key: e164 }),
  );
  it.each([
    '',
    '123',
    '48601234567',
    '+38067123456',
    '+3800671234567',
    '+380 67 123 45 67 89',
    '067-abc-45-67',
    '067 123 45 67 ext 2',
    '+0123456789',
    '++380671234567',
    '+1234567890123456',
  ])('refuses %j', (raw) => expect(parsePhone(raw)).toBeNull());
});

describe('candidate Telegram handle [CAND-01]', () => {
  it.each([
    ['@Olena_Sh', '@Olena_Sh', 'olena_sh'],
    ['olena_sh', '@olena_sh', 'olena_sh'],
    ['t.me/Olena_Sh', '@Olena_Sh', 'olena_sh'],
    ['https://t.me/Olena_Sh/', '@Olena_Sh', 'olena_sh'],
    ['http://www.telegram.me/Olena_Sh?start=1', '@Olena_Sh', 'olena_sh'],
  ])('%s', (raw, value, key) =>
    expect(parseTelegram(raw)).toEqual({ value, key }),
  );
  it.each([
    '',
    '@abcd',
    `@${'a'.repeat(33)}`,
    '@olena sh',
    '@олена_ш',
    't.me/+invitecode',
    't.me/olena/extra',
    'https://example.com/olena_sh',
  ])('refuses %j', (raw) => expect(parseTelegram(raw)).toBeNull());
});

describe('candidate LinkedIn URL [CAND-01, CAND-02]', () => {
  const key = 'linkedin.com/in/olena-shevchuk';
  it.each([
    'https://linkedin.com/in/olena-shevchuk',
    'https://www.linkedin.com/in/Olena-Shevchuk/',
    'https://ua.linkedin.com/in/olena-shevchuk?trk=public',
    ' https://www.linkedin.com/in/olena-shevchuk#about ',
  ])('%s shares one key', (raw) => expect(parseLinkedin(raw)?.key).toBe(key));
  it('stores the canonical https URL and keeps the typed slug case', () =>
    expect(
      parseLinkedin('https://ua.linkedin.com/in/Olena-Shevchuk/?a=1'),
    ).toEqual({
      value: 'https://www.linkedin.com/in/Olena-Shevchuk',
      key,
    }));
  it('accepts a non-Latin slug and keeps it percent-encoded for display', () => {
    const parsed = parseLinkedin('https://www.linkedin.com/in/Олена-Шевчук');
    expect(parsed?.key).toBe('linkedin.com/in/олена-шевчук');
    expect(parsed?.value).toBe(
      `https://www.linkedin.com/in/${encodeURIComponent('Олена-Шевчук')}`,
    );
  });
  it.each([
    '',
    'linkedin.com/in/olena-shevchuk',
    'http://www.linkedin.com/in/olena-shevchuk',
    'https://evil-linkedin.com/in/olena-shevchuk',
    'https://linkedin.com.evil.test/in/olena-shevchuk',
    'https://user:pw@www.linkedin.com/in/olena-shevchuk',
    'https://www.linkedin.com/company/acme',
    'https://www.linkedin.com/in/',
    'https://www.linkedin.com/in/ab',
    'https://www.linkedin.com/in/olena-shevchuk/details/experience',
    'https://www.linkedin.com/in/%E0%A4%A',
    'https://www.linkedin.com/in/olena shevchuk',
    'javascript:alert(1)',
  ])('refuses %j', (raw) => expect(parseLinkedin(raw)).toBeNull());
});

describe('candidate portfolio URL [CAND-01]', () => {
  it('keeps the parsed https href', () => {
    expect(parsePortfolioUrl(' https://olena.dev/work?x=1 ')).toBe(
      'https://olena.dev/work?x=1',
    );
  });
  it.each([
    'http://olena.dev',
    'ftp://olena.dev',
    'javascript:alert(1)',
    'https://localhost',
    'https://u:p@olena.dev',
    'https://olena.dev/a b',
    `https://olena.dev/${'a'.repeat(2048)}`,
  ])('refuses %j', (raw) => expect(parsePortfolioUrl(raw)).toBeNull());
});
