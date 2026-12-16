// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { VacanciesVerticalSwitcher } from '@/components/shell/vacancies-vertical-switcher';
import { VerticalSwitcher } from '@/components/shell/vertical-switcher';
import messages from '@/messages/uk.json';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const verticals = [
  { id: '11111111-1111-4111-8111-111111111111', name: 'Гемблінг' },
  { id: '22222222-2222-4222-8222-222222222222', name: 'Крипто' },
];
const unknown = '99999999-9999-4999-8999-999999999999';
const label = (name: string) =>
  messages.shell.verticalFilter.replace('{name}', name);
const renderSwitcher = (options = verticals) => {
  const onChange = vi.fn();
  render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      messages,
      children: createElement(VacanciesVerticalSwitcher, {
        verticals: options,
        onChange,
      }),
    }),
  );
  return onChange;
};
beforeAll(() => import('@/components/shell/vertical-switcher-menu'));
afterEach(cleanup);

describe('the sole vacancy vertical filter [D150, D83]', () => {
  it.each([{ options: verticals }, { options: verticals.slice(0, 1) }])(
    'labels a known URL vertical for its scope (%j)',
    ({ options }) => {
      window.history.replaceState(
        null,
        '',
        `/vacancies?vertical=${verticals[0]!.id}`,
      );
      renderSwitcher(options);
      expect(
        screen.getByRole('button', { name: label('Гемблінг') }),
      ).toBeTruthy();
    },
  );

  it('treats malformed URL input as all, just as the list parser does', () => {
    window.history.replaceState(null, '', '/vacancies?vertical=invalid');
    renderSwitcher();
    expect(
      screen.getByRole('button', { name: label(messages.shell.allVerticals) }),
    ).toBeTruthy();
  });
  it.each([
    { options: verticals },
    { options: verticals.slice(0, 1) },
    { options: [] },
  ])(
    'keeps an unknown URL vertical visible without its foreign name (%j)',
    ({ options }) => {
      window.history.replaceState(null, '', `/vacancies?vertical=${unknown}`);
      renderSwitcher(options);
      expect(
        screen.getByRole('button', {
          name: label(messages.vacancies.unknownVertical),
        }),
      ).toBeTruthy();
      expect(screen.queryByText(messages.shell.allVerticals)).toBeNull();
    },
  );

  it('clears only vertical and resets result cursor and selection', async () => {
    window.history.replaceState(
      null,
      '',
      `/vacancies?vertical=${unknown}&q=buyer&status=OPEN&urgency=URGENT&limit=50&cursor=10&vacancy=${verticals[0]!.id}`,
    );
    const onChange = renderSwitcher(verticals.slice(0, 1));
    fireEvent.keyDown(screen.getByRole('button'), { key: 'Enter' });
    fireEvent.click(
      await screen.findByRole('menuitemradio', {
        name: messages.shell.allVerticals,
      }),
    );
    expect(
      Object.fromEntries(new URLSearchParams(window.location.search)),
    ).toEqual({
      vertical: 'all',
      q: 'buyer',
      status: 'OPEN',
      urgency: 'URGENT',
      limit: '50',
    });
    expect(onChange).toHaveBeenCalledExactlyOnceWith('all');
  });

  it.each([{ options: verticals.slice(0, 1) }, { options: [] }])(
    'does not expose a dashboard selector with fewer than two verticals (%j)',
    ({ options }) => {
      render(
        createElement(NextIntlClientProvider, {
          locale: 'uk',
          messages,
          children: createElement(VerticalSwitcher, {
            verticals: options,
            value: 'all',
            onChange: vi.fn(),
          }),
        }),
      );
      expect(screen.queryByRole('button')).toBeNull();
    },
  );
});
