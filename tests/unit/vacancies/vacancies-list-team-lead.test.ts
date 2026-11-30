// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VacanciesList } from '@/components/vacancies/vacancies-list';
import type { VacancySummary } from '@/lib/schemas/vacancy';
import messages from '@/messages/uk.json';

vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children?: ReactNode }) =>
    createElement('a', { href }, children),
}));

const LEAD = 'Тарас Шевченко';
const column = messages.vacancies.columns.teamLead;
const line = messages.vacancies.teamLeadLine;

const row = (title: string, teamLead: VacancySummary['teamLead']) =>
  ({
    id: crypto.randomUUID(),
    number: 'V-0015',
    title,
    vertical: { id: crypto.randomUUID(), name: 'Гемблінг' },
    position: null,
    teamLead,
    recruiters: [],
    status: 'OPEN',
    priority: 'NORMAL',
    source: 'APP',
    openedAt: '2026-11-16T08:00:00.000Z',
    createdAt: '2026-11-16T08:00:00.000Z',
    updatedAt: '2026-11-16T08:00:00.000Z',
  }) satisfies VacancySummary;

const items = [
  row('Медіабаєр — Facebook', {
    id: crypto.randomUUID(),
    fullName: LEAD,
    isActive: true,
  }),
  row('Без тімліда', null),
];

const mount = (showTeamLead?: boolean) =>
  render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages,
      children: createElement(VacanciesList, {
        items,
        selectedId: undefined,
        wide: true,
        onSelect: vi.fn(),
        onPreviewIntent: vi.fn(),
        canAuthorDrafts: false,
        selfAssignVerticals: [],
        statusGrants: null,
        ...(showTeamLead === undefined ? {} : { showTeamLead }),
      }),
    }),
  ).container;

afterEach(cleanup);

describe('the team lead column of the vacancies list', () => {
  it('leaves the column, the mobile line and every name out of the HTML when hidden', () => {
    const html = mount(false).innerHTML;
    expect(html).not.toContain(column);
    expect(html).not.toContain(line);
    expect(html).not.toContain(LEAD);
    expect(html).toContain('Медіабаєр — Facebook');
  });

  it('renders the desktop column and the mobile line with the name when shown', () => {
    const container = mount(true);
    const head = Array.from(container.querySelectorAll('th')).map(
      (cell) => cell.textContent,
    );
    expect(head).toContain(column);
    const desktop = container.querySelector('table')!.innerHTML;
    const mobile = container.querySelector('ul')!.innerHTML;
    expect(desktop).toContain(LEAD);
    expect(mobile).toContain(LEAD);
    expect(mobile).toContain(line);
  });

  it('shows the team lead by default', () => {
    const container = mount();
    expect(container.innerHTML).toContain(column);
    expect(container.innerHTML).toContain(LEAD);
  });
});
