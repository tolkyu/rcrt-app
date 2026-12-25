// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatVacancyMoney } from '@/components/vacancies/money';
import { VacancyOverview } from '@/components/vacancies/vacancy-overview';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import messages from '@/messages/uk.json';

vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children?: ReactNode }) =>
    createElement('a', { href }, children),
}));
vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

const NBSP = ' ';

describe('formatVacancyMoney (uk-UA)', () => {
  it.each([
    ['0', 'USD', `0,00${NBSP}USD`],
    ['5', 'USD', `0,05${NBSP}USD`],
    ['99', 'UAH', `0,99${NBSP}₴`],
    ['100', 'UAH', `1,00${NBSP}₴`],
    ['250000', 'USD', `2${NBSP}500,00${NBSP}USD`],
    ['1234567', 'EUR', `12${NBSP}345,67${NBSP}EUR`],
    ['100000', 'PLN', `1${NBSP}000,00${NBSP}PLN`],
  ])('%s minor %s is %j', (minor, currency, expected) => {
    expect(formatVacancyMoney(minor, currency)).toBe(expected);
  });

  it('keeps every digit of a 15-digit amount', () => {
    expect(formatVacancyMoney('123456789012345', 'USD')).toBe(
      `1${NBSP}234${NBSP}567${NBSP}890${NBSP}123,45${NBSP}USD`,
    );
  });

  it('keeps every digit beyond the float safe range', () => {
    expect(Number.isSafeInteger(Number('9007199254740993123'))).toBe(false);
    expect(formatVacancyMoney('9007199254740993123', 'UAH')).toBe(
      `90${NBSP}071${NBSP}992${NBSP}547${NBSP}409${NBSP}931,23${NBSP}₴`,
    );
  });

  it('prints a zero-decimal currency without a fraction and keeps the whole minor value', () => {
    expect(formatVacancyMoney('150000', 'JPY')).toBe(`150${NBSP}000${NBSP}¥`);
    expect(formatVacancyMoney('123456789012345', 'JPY')).toBe(
      `123${NBSP}456${NBSP}789${NBSP}012${NBSP}345${NBSP}¥`,
    );
  });

  it('pads the fraction of a three-decimal currency', () => {
    expect(formatVacancyMoney('1000', 'KWD')).toBe(`1,000${NBSP}KWD`);
    expect(formatVacancyMoney('1001', 'KWD')).toBe(`1,001${NBSP}KWD`);
  });
});

const detail = (overrides: Partial<VacancyDetail>): VacancyDetail => ({
  id: '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
  number: 'V-0007',
  title: 'Медіабаєр — Facebook',
  vertical: { id: '8b1f5a0e-0c2d-4f6e-9d7a-2b3c4d5e6f70', name: 'Гемблінг' },
  position: null,
  teamLead: null,
  recruiters: [],
  status: 'OPEN',
  priority: 'NORMAL',
  source: 'APP',
  openedAt: '2026-10-22T09:00:00.000Z',
  createdAt: '2026-10-18T09:00:00.000Z',
  updatedAt: '2026-10-22T09:00:00.000Z',
  headcount: 2,
  seniority: null,
  workFormat: null,
  employmentType: null,
  location: null,
  salaryMinMinor: null,
  salaryMaxMinor: null,
  salaryCurrency: null,
  probationDays: 90,
  recruiterInitiated: false,
  version: 3,
  canChangeUrgency: false,
  canSelfAssign: false,
  canAssignRecruiters: false,
  canSetTeamLead: false,
  statusActions: [],
  canDelete: false,
  canProposeFromPool: false,
  canReadRoutingGroup: false,
  needsMfa: false,
  ...overrides,
});

const renderedSalary = (vacancy: VacancyDetail) => {
  render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages,
      onError: (error) => {
        throw error;
      },
      children: createElement(QueryClientProvider, {
        client: new QueryClient({
          defaultOptions: { queries: { staleTime: Infinity, retry: false } },
        }),
        children: createElement(VacancyOverview, { vacancy }),
      }),
    }),
  );
  return screen.getByText(messages.vacancies.fields.salary).nextElementSibling
    ?.textContent;
};

afterEach(cleanup);

describe('salary as the vacancy overview renders it', () => {
  const usd = (min: string | null, max: string | null) =>
    detail({ salaryMinMinor: min, salaryMaxMinor: max, salaryCurrency: 'USD' });

  it.each([
    [
      'equal bounds collapse to one amount',
      usd('250000', '250000'),
      `2${NBSP}500,00${NBSP}USD`,
    ],
    [
      'a range joins both amounts with an en dash',
      usd('250000', '400000'),
      `2${NBSP}500,00${NBSP}USD – 4${NBSP}000,00${NBSP}USD`,
    ],
    [
      'only a minimum reads «від»',
      usd('250000', null),
      `від 2${NBSP}500,00${NBSP}USD`,
    ],
    [
      'only a maximum reads «до»',
      usd(null, '400000'),
      `до 4${NBSP}000,00${NBSP}USD`,
    ],
    [
      'a zero minimum is a bound, not an absent value',
      usd('0', null),
      `від 0,00${NBSP}USD`,
    ],
    [
      'a zero maximum is a bound, not an absent value',
      usd(null, '0'),
      `до 0,00${NBSP}USD`,
    ],
    ['no bounds read «Не вказано»', usd(null, null), 'Не вказано'],
    [
      'bounds without a currency read «Не вказано»',
      detail({ salaryMinMinor: '250000', salaryMaxMinor: '400000' }),
      'Не вказано',
    ],
    [
      'bounds beyond the float safe range stay exact',
      detail({
        salaryMinMinor: '9007199254740993123',
        salaryMaxMinor: '9007199254740993124',
        salaryCurrency: 'UAH',
      }),
      `90${NBSP}071${NBSP}992${NBSP}547${NBSP}409${NBSP}931,23${NBSP}₴ – 90${NBSP}071${NBSP}992${NBSP}547${NBSP}409${NBSP}931,24${NBSP}₴`,
    ],
  ])('%s', (_name, vacancy, expected) => {
    expect(renderedSalary(vacancy)).toBe(expected);
  });
});
