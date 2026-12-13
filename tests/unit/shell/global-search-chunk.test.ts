import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { GlobalSearch } from '@/components/search/global-search';
import messages from '@/messages/uk.json';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => '/profile',
}));
vi.mock('@/components/search/search-palette', () => {
  throw new Error('offline chunk');
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const renderSearch = () =>
  render(
    createElement(NextIntlClientProvider, {
      locale: 'uk',
      messages,
      children: createElement(GlobalSearch),
    }),
  );

const opener = () =>
  screen.getAllByRole('button', { name: messages.shell.search.open })[0]!;

it('closes the failure message with Escape [STORY-UI-03-1]', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  renderSearch();
  fireEvent.click(opener());
  await screen.findByRole('alert');
  fireEvent.keyDown(document, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
});

it('shows a small non-modal alert with reload when the palette chunk cannot load and restores the opener on close', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const user = userEvent.setup();
  renderSearch();
  const trigger = opener();
  fireEvent.click(trigger);
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toBe(messages.shell.search.error);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(trigger.getAttribute('aria-busy')).toBe('false');
  expect(document.body.style.pointerEvents).toBe('');
  expect(
    screen.getByRole('button', { name: messages.shell.search.reload }),
  ).toBeTruthy();
  await user.click(screen.getByRole('button', { name: messages.common.close }));
  expect(screen.queryByRole('alert')).toBeNull();
  await waitFor(() => expect(document.activeElement).toBe(trigger));
});

it('dismisses the failure alert on a press elsewhere', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const user = userEvent.setup();
  renderSearch();
  fireEvent.click(opener());
  await screen.findByRole('alert');
  await user.click(document.body);
  expect(screen.queryByRole('alert')).toBeNull();
});

it('retries the failed chunk on the next press of the trigger [STORY-UI-03-1]', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  renderSearch();
  fireEvent.click(opener());
  await screen.findByRole('alert');

  const imports = vi.fn();
  vi.doMock('@/components/search/search-palette', () => {
    imports();
    return {
      SearchPalette: () => createElement('input', { role: 'combobox' }),
    };
  });
  fireEvent.click(opener());
  expect(await screen.findByRole('combobox')).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(imports).toHaveBeenCalledTimes(1);
});
