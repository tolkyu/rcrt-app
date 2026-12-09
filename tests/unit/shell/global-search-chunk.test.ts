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
  fireEvent.pointerDown(opener());
  await waitFor(() => expect(imports).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByRole('button', { name: messages.common.close }));
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.click(opener());
  expect(await screen.findByRole('combobox')).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
});
