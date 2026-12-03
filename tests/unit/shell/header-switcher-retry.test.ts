// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { HeaderSwitcher } from '@/components/shell/header-switcher';
import messages from '@/messages/uk.json';

vi.mock('@/components/shell/vacancies-vertical-switcher', () => {
  throw new Error('offline chunk');
});
vi.mock('@/components/shell/vertical-switcher', () => {
  throw new Error('offline dashboard chunk');
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('keeps the dashboard load failure fallback empty without a vacancy retry', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const { container } = render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      messages,
      children: createElement(HeaderSwitcher, {
        kind: 'dashboard',
        verticals: [],
        value: 'all',
        onChange: vi.fn(),
      }),
    }),
  );
  await waitFor(() => expect(error).toHaveBeenCalled());
  await waitFor(() => expect(container.innerHTML).toBe(''));
  expect(screen.queryByRole('button')).toBeNull();
});

it('offers a working retry after the lazy import rejects, with a fresh lazy promise', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      messages,
      children: createElement(HeaderSwitcher, {
        kind: 'vacancies',
        verticals: [],
        value: 'all',
        onChange: vi.fn(),
      }),
    }),
  );
  const retry = await screen.findByRole('button', {
    name: messages.shell.verticalFilterRetry,
  });
  vi.doMock('@/components/shell/vacancies-vertical-switcher', () => ({
    VacanciesVerticalSwitcher: () =>
      createElement('button', null, 'loaded selector'),
  }));
  fireEvent.click(retry);
  expect(
    await screen.findByRole('button', { name: 'loaded selector' }),
  ).toBeTruthy();
  expect(
    screen.queryByRole('button', { name: messages.shell.verticalFilterRetry }),
  ).toBeNull();
});
