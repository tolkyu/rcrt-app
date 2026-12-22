import {
  QueryClient,
  QueryClientProvider,
  queryOptions,
} from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MyTasks } from '@/components/home/my-tasks';
import type { MyTasks as MyTasksData, TaskItem } from '@/lib/schemas/tasks';
import messages from '@/messages/uk.json';

const source = vi.hoisted(() => ({
  load: (): Promise<unknown> => Promise.resolve(null),
}));
vi.mock('@/lib/queries/tasks', () => ({
  myTasksQuery: () =>
    queryOptions({
      queryKey: ['tasks', 'me'],
      queryFn: () => source.load(),
      retry: false,
    }),
}));

const t = messages.dashboard.tasks;

const base = (n: number) => ({
  applicationId: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  candidateId: `11111111-0000-4000-8000-${String(n).padStart(12, '0')}`,
  candidateName: `Кандидат ${n}`,
  vacancyId: '22222222-0000-4000-8000-000000000001',
  vacancyTitle: 'Медіабаєр — Facebook',
  source: 'SYSTEM' as const,
  at: '2026-11-13T10:00:00.000Z',
});

const serve = (items: TaskItem[], total = items.length) => {
  const data: MyTasksData = { items, total };
  source.load = () => Promise.resolve(data);
};

function show() {
  return render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      timeZone: 'Europe/Kyiv',
      messages,
      children: createElement(QueryClientProvider, {
        client: new QueryClient(),
        children: createElement(MyTasks),
      }),
    }),
  );
}

afterEach(cleanup);

describe('My tasks block [STORY-UI-01-3, D196]', () => {
  it('renders every kind with its copy, date and a link to the candidate card', async () => {
    serve([
      {
        ...base(1),
        kind: 'TL_DECISION',
        overdue: true,
        recruiterName: 'Олена Коваль',
        recruiterSummary: 'Три роки у Facebook Ads, готовий до відряджень.',
      },
      {
        ...base(2),
        kind: 'TL_RECORDED',
        outcome: 'ACCEPTED',
        actorName: 'Ірина Мельник',
      },
      { ...base(3), kind: 'START_SCREENING' },
      { ...base(4), kind: 'HAND_OVER', meetMissing: true },
      { ...base(5), kind: 'TL_SILENT', teamLeadName: 'Василь Шевченко' },
    ]);
    show();
    const list = await screen.findByRole('list');
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(5);
    const text = rows.map((row) => row.textContent ?? '');
    expect(text[0]).toContain(t.kind.TL_DECISION);
    expect(text[0]).toContain(t.overdue);
    expect(text[0]).toContain('Рекрутер: Олена Коваль');
    expect(text[0]).toContain(
      'Три роки у Facebook Ads, готовий до відряджень.',
    );
    expect(screen.getByText(/Три роки/).className).toContain('md:hidden');
    expect(screen.getByText(/Три роки/).className).toContain('line-clamp-2');
    expect(text[1]).toContain(t.kind.TL_RECORDED);
    expect(text[1]).toContain('Прийнято · Ірина Мельник');
    expect(text[1]).toContain('13.11.2026');
    expect(text[2]).toContain(t.kind.START_SCREENING);
    expect(text[2]).toContain('З 13.11.2026');
    expect(text[3]).toContain(t.noMeet);
    expect(text[4]).toContain('Тімлід Василь Шевченко не відповів');
    expect(text[0]).toContain('Кандидат 1 · Медіабаєр — Facebook');
    const hrefs = screen
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'));
    expect(hrefs[0]).toBe(
      '/candidates/11111111-0000-4000-8000-000000000001?app=00000000-0000-4000-8000-000000000001',
    );
    expect(hrefs).toHaveLength(5);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('shows no date for a handover without a screening time', async () => {
    serve([{ ...base(1), at: null, kind: 'HAND_OVER', meetMissing: true }]);
    show();
    const row = (await screen.findByRole('listitem')).textContent ?? '';
    expect(row).toContain(t.noMeet);
    expect(row).not.toMatch(/\d{2}\.\d{2}\.\d{4}/);
  });

  it('shows the declined outcome and a task without names', async () => {
    serve([
      {
        ...base(1),
        candidateName: null,
        kind: 'TL_RECORDED',
        outcome: 'DECLINED',
        actorName: null,
      },
      { ...base(2), kind: 'TL_SILENT', teamLeadName: null },
    ]);
    show();
    await screen.findByRole('list');
    expect(screen.getByText(/Відхилено/).textContent).toBe('Відхилено');
    expect(screen.getByText(/Кандидат без імені/).textContent).toContain(
      t.noName,
    );
    expect(screen.getByText(t.kind.TL_SILENT)).toBeTruthy();
  });

  it('shows the count in the heading, five rows first and ten more on «Показати ще»', async () => {
    serve(
      Array.from({ length: 17 }, (_, index) => ({
        ...base(index + 1),
        kind: 'START_SCREENING' as const,
      })),
    );
    show();
    const heading = await screen.findByRole('heading', {
      name: 'Мої задачі (17)',
    });
    expect(heading.getAttribute('tabindex')).toBe('-1');
    expect(screen.getAllByRole('listitem')).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: t.showMore }));
    expect(screen.getAllByRole('listitem')).toHaveLength(15);
    fireEvent.click(screen.getByRole('button', { name: t.showMore }));
    expect(screen.getAllByRole('listitem')).toHaveLength(17);
    expect(screen.queryByRole('button', { name: t.showMore })).toBeNull();
  });

  it('caps the badge at 99+ with a spoken label', async () => {
    serve(
      Array.from({ length: 6 }, (_, index) => ({
        ...base(index + 1),
        kind: 'START_SCREENING' as const,
      })),
      99,
    );
    show();
    const heading = await screen.findByRole('heading', {
      name: t.overflowLabel,
    });
    expect(heading.textContent).toBe('Мої задачі (99+)');
  });

  it('shows the empty state without a number in the heading', async () => {
    serve([]);
    show();
    expect(await screen.findByText(t.empty)).toBeTruthy();
    expect(screen.getByRole('heading', { name: t.title })).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('shows loading first, then an error with a retry that reloads the block only', async () => {
    source.load = () => Promise.reject(new Error('down'));
    show();
    expect(screen.getAllByRole('status').length).toBeGreaterThan(0);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(t.failedTitle);
    serve([{ ...base(1), kind: 'START_SCREENING' }]);
    fireEvent.click(
      screen.getByRole('button', { name: messages.common.retry }),
    );
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(await screen.findByRole('list')).toBeTruthy();
  });
});
