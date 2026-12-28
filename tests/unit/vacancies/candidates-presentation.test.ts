import { createElement, act, type ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  VacancyApplicationRow,
  VacancyApplicationRowSkeleton,
} from '@/components/vacancies/vacancy-application-row';
import { VacancyCandidatesFrame } from '@/components/vacancies/vacancy-candidates-frame';
import {
  VacancyFunnel,
  VacancyFunnelError,
  VacancyFunnelSkeleton,
} from '@/components/vacancies/vacancy-funnel';
import {
  APPLICATION_ROW_CLASS,
  FUNNEL_GRID_CLASS,
  FUNNEL_STAGE_COUNT,
} from '@/components/vacancies/vacancy-candidates-geometry';
import {
  vacancyApplicationItemSchema,
  vacancyStageCountsSchema,
  type VacancyApplicationItem,
} from '@/lib/schemas/vacancy-application';
import { ACTIVE_APPLICATION_STAGES } from '@/lib/candidate-options';
import messages from '@/messages/uk.json';

const text = messages.vacancies.candidates;
const item = vacancyApplicationItemSchema.parse({
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  candidate: {
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    number: '157',
    fullName: 'Олена Ковальчук',
  },
  stage: 'PROBATION',
  owner: {
    id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    fullName: 'Ірина Коваль',
    isActive: false,
  },
  lastActivityAt: '2026-12-12T22:30:00.000Z',
  probation: { day: 20, length: 90, daysLeft: 70, phase: 'RUNNING' },
});
const row = (value: VacancyApplicationItem = item) =>
  createElement(
    'ul',
    {},
    createElement(VacancyApplicationRow, { item: value }),
  );
const tree = (children: ReactNode) =>
  createElement(NextIntlClientProvider, {
    locale: 'uk',
    timeZone: 'UTC',
    messages,
    now: new Date('2026-12-13T12:00:00Z'),
    onError: (error) => {
      throw error;
    },
    children,
  });
const counts = (value: number, closed = 0) =>
  vacancyStageCountsSchema.parse({
    stages: ACTIVE_APPLICATION_STAGES.map((stage) => ({ stage, count: value })),
    closed,
  });
afterEach(cleanup);

it('renders the scoped candidate link and application, shared stage, inactive owner and Kyiv day without contacts or photos', () => {
  const { container } = render(tree(row()));
  const link = screen.getByRole('link', {
    name: item.candidate.fullName ?? '',
  });
  expect(link.getAttribute('href')).toBe(
    `/candidates/${item.candidate.id}?app=${item.id}`,
  );
  expect(container.querySelector('[data-stage="PROBATION"]')?.textContent).toBe(
    messages.candidates.stages.PROBATION,
  );
  expect(
    container
      .querySelector('[data-stage="PROBATION"] svg')
      ?.getAttribute('aria-hidden'),
  ).toBe('true');
  expect(screen.getByText('День 20 з 90 · Залишилось 70 дн.')).toBeTruthy();
  expect(screen.getByText(/Ірина Коваль/).textContent).toContain(text.inactive);
  expect(container.querySelector('time')?.getAttribute('dateTime')).toBe(
    item.lastActivityAt,
  );
  expect(container.querySelector('time')?.textContent).toBe('13.12.2026');
  expect(container.querySelector('img,[role="button"],[tabindex]')).toBeNull();
  expect(container.querySelector('[title]')).toBeNull();
});

it.each([
  [90, 0, 'LAST_DAY', 'День 90 з 90 · Останній день'],
  [93, 0, 'OVERDUE', 'Термін минув, чекає підтвердження'],
] as const)(
  'shows day %s of the probation in the row as %s days left, %s',
  (day, daysLeft, phase, expected) => {
    render(
      tree(row({ ...item, probation: { day, length: 90, daysLeft, phase } })),
    );
    expect(screen.getByText(expected)).toBeTruthy();
  },
);

it('shows no probation progress for a row without a probation', () => {
  const { probation, ...rest } = item;
  expect(probation).toBeDefined();
  const { container } = render(tree(row({ ...rest, stage: 'OFFER' })));
  expect(container.querySelector('[data-probation-phase]')).toBeNull();
});

it.each([null, 'Читабельне імʼя без права переходу'])(
  'renders a null candidate id as non-actionable text with fallback %s',
  (fullName) => {
    const value = vacancyApplicationItemSchema.parse({
      ...item,
      candidate: { ...item.candidate, id: null, fullName },
    });
    const { container } = render(tree(row(value)));
    expect(screen.queryByRole('link')).toBeNull();
    expect(
      container.querySelector('[tabindex],button,a,[role="button"]'),
    ).toBeNull();
    expect(
      screen.getByText(fullName ?? 'Кандидат #157 (видалено)'),
    ).toBeTruthy();
  },
);

it('preserves long escaped identity/owner text and wrap/focus structure without hidden contact metadata', () => {
  const name =
    '<img src=x onerror=alert(1)>' + 'ДовгеНеподільнеІмʼя'.repeat(20);
  const owner = 'НадзвичайноДовгеПрізвище'.repeat(20);
  const value = vacancyApplicationItemSchema.parse({
    ...item,
    candidate: { ...item.candidate, fullName: name },
    owner: { ...item.owner, fullName: owner, isActive: true },
  });
  const { container } = render(tree(row(value)));
  expect(screen.getByRole('link', { name }).textContent).toBe(name);
  expect(screen.getByText(owner).textContent).toContain(owner);
  expect(container.querySelector('img,script,[title]')).toBeNull();
  expect(container.textContent).not.toContain(text.inactive);
  expect(container.querySelector('a')?.className).toContain('after:inset-0');
  expect(container.querySelector('a')?.className).toContain(
    'focus-visible:after:ring-2',
  );
  expect(container.querySelector('a')?.className).toContain(
    '[overflow-wrap:anywhere]',
  );
  expect(container.querySelector('a')?.className).not.toContain('truncate');
});

it('normalizes readable UUIDs and does not invent a probation marker for another stage', () => {
  const value = vacancyApplicationItemSchema.parse({
    ...item,
    id: item.id.toUpperCase(),
    candidate: { ...item.candidate, id: item.candidate.id?.toUpperCase() },
    stage: 'NEW',
    probation: undefined,
  });
  render(tree(row(value)));
  expect(screen.getByRole('link').getAttribute('href')).toBe(
    `/candidates/${item.candidate.id}?app=${item.id}`,
  );
  expect(screen.queryByText('День 20 з 90')).toBeNull();
  expect(screen.getByText(messages.candidates.stages.NEW)).toBeTruthy();
});

it('uses the same row geometry for passive skeletons without live regions or keyboard actions', () => {
  const { container } = render(
    tree(
      createElement(
        'ul',
        {},
        createElement(VacancyApplicationRowSkeleton),
        createElement(VacancyApplicationRow, { item }),
      ),
    ),
  );
  const rows = container.querySelectorAll('li');
  expect(rows[0]?.getAttribute('aria-hidden')).toBe('true');
  expect(rows[0]?.firstElementChild?.className).toBe(APPLICATION_ROW_CLASS);
  expect(rows[1]?.firstElementChild?.className).toBe(APPLICATION_ROW_CLASS);
  expect(rows[0]?.querySelectorAll('[data-slot="skeleton"]').length).toBe(4);
  expect(
    rows[0]?.querySelector('[aria-live],[role="status"],a,button,[tabindex]'),
  ).toBeNull();
});

it('keeps every canonical stage and shows zero for every stage when no scoped active applications exist', () => {
  render(tree(createElement(VacancyFunnel, { counts: counts(0, 987) })));
  const list = screen.getByRole('list', { name: text.funnelLabel });
  expect(within(list).getAllByRole('listitem')).toHaveLength(
    ACTIVE_APPLICATION_STAGES.length,
  );
  expect(list.querySelectorAll('[data-slot="stage-chip"]').length).toBe(
    FUNNEL_STAGE_COUNT,
  );
  for (const stage of ACTIVE_APPLICATION_STAGES)
    expect(
      within(list).getByText(messages.candidates.stages[stage]),
    ).toBeTruthy();
  expect(within(list).getAllByText('0')).toHaveLength(
    ACTIVE_APPLICATION_STAGES.length,
  );
  expect(list.textContent).not.toContain('987');
});

it('shows only supplied scoped numbers, never closed or an inferred hidden total', () => {
  const value = counts(2, 999);
  render(tree(createElement(VacancyFunnel, { counts: value })));
  const list = screen.getByRole('list', { name: text.funnelLabel });
  expect(within(list).getAllByText('2')).toHaveLength(
    ACTIVE_APPLICATION_STAGES.length,
  );
  expect(list.textContent).not.toContain('999');
  expect(
    within(list).queryByText(String(ACTIVE_APPLICATION_STAGES.length * 2)),
  ).toBeNull();
});

it('keeps funnel skeleton geometry passive and does not fabricate missing counts', () => {
  const { container } = render(tree(createElement(VacancyFunnelSkeleton)));
  expect(container.firstElementChild?.className).toBe(FUNNEL_GRID_CLASS);
  expect(container.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
  expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBe(
    ACTIVE_APPLICATION_STAGES.length,
  );
  expect(screen.queryByRole('list')).toBeNull();
  expect(
    container.querySelector('[aria-live],[role="status"],a,button'),
  ).toBeNull();
});

it('renders a meaningful failure and controls retry without zeros or an enabled busy action', () => {
  const retry = vi.fn();
  const view = render(
    tree(
      createElement(VacancyFunnelError, { onRetry: retry, retrying: false }),
    ),
  );
  expect(screen.getByRole('alert').textContent).toContain(text.funnelRetry);
  fireEvent.click(screen.getByRole('button', { name: messages.common.retry }));
  expect(retry).toHaveBeenCalledTimes(1);
  view.rerender(
    tree(createElement(VacancyFunnelError, { onRetry: retry, retrying: true })),
  );
  const button = screen.getByRole('button', { name: messages.common.retry });
  expect(button.hasAttribute('disabled')).toBe(true);
  expect(button.getAttribute('aria-busy')).toBe('true');
  fireEvent.click(button);
  expect(retry).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('list')).toBeNull();
  expect(screen.queryByText('0')).toBeNull();
});

it('labels multiple frames with unique real heading ids', () => {
  render(
    tree(
      createElement(
        'div',
        {},
        createElement(VacancyCandidatesFrame, { children: 'Перший' }),
        createElement(VacancyCandidatesFrame, { children: 'Другий' }),
      ),
    ),
  );
  const regions = screen.getAllByRole('region', { name: text.title });
  const ids = regions.map((region) => region.getAttribute('aria-labelledby'));
  expect(new Set(ids).size).toBe(2);
  for (const id of ids)
    expect(id && document.getElementById(id)?.textContent).toBe(text.title);
});

it('hydrates escaped row and unique frames without markup or translation errors', async () => {
  const element = tree(
    createElement(VacancyCandidatesFrame, { children: row() }),
  );
  const container = document.createElement('div');
  container.innerHTML = renderToString(element);
  document.body.append(container);
  const titleId = container.querySelector('h2')?.id;
  const errors = vi.fn();
  const root = hydrateRoot(container, element, { onRecoverableError: errors });
  await act(async () => {
    await Promise.resolve();
  });
  expect(errors).not.toHaveBeenCalled();
  expect(container.querySelector('h2')?.id).toBe(titleId);
  expect(container.querySelector('time')?.textContent).toBe('13.12.2026');
  await act(async () => root.unmount());
  container.remove();
});
