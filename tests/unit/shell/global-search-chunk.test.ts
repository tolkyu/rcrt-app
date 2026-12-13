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

it('shows a short message with reload and close when the palette chunk cannot load; a press preloads and a fresh open uses the recovered chunk [STORY-UI-03-1]', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  renderSearch();
  fireEvent.click(opener());
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toContain(messages.shell.search.error);
  expect(
    screen.getByRole('button', { name: messages.shell.search.reload }),
  ).toBeTruthy();
  expect(screen.queryByRole('combobox')).toBeNull();

  const imports = vi.fn();
  vi.doMock('@/components/search/search-palette', () => {
    imports();
    return {
      SearchPalette: () => createElement('input', { role: 'combobox' }),
    };
  });
  fireEvent.click(screen.getByRole('button', { name: messages.common.close }));
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.pointerDown(opener());
  await waitFor(() => expect(imports).toHaveBeenCalledTimes(1));
  fireEvent.click(opener());
  expect(await screen.findByRole('combobox')).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('keeps the failed chunk in a named modal, contains keyboard focus and restores its opener', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const user = userEvent.setup();
  renderSearch();
  const trigger = opener();
  await user.click(trigger);
  await screen.findByRole('alert');
  const dialog = screen.getByRole('dialog', {
    name: messages.shell.search.title,
  });
  const reload = screen.getByRole('button', {
    name: messages.shell.search.reload,
  });
  const close = screen.getByRole('button', { name: messages.common.close });
  expect(dialog.getAttribute('aria-modal')).toBe('true');
  expect(document.activeElement).toBe(reload);
  await user.tab({ shift: true });
  expect(document.activeElement).toBe(close);
  await user.tab();
  expect(document.activeElement).toBe(reload);
  trigger.focus();
  expect(dialog.contains(document.activeElement)).toBe(true);
  fireEvent.keyDown(window, { code: 'KeyK', ctrlKey: true });
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(trigger));
});
