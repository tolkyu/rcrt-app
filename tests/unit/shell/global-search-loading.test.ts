import { QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GlobalSearch } from '@/components/search/global-search';
import type * as PaletteModule from '@/components/search/search-palette';
import { makeQueryClient } from '@/lib/query-client';
import type { Me } from '@/lib/schemas/me';
import messages from '@/messages/uk.json';

const location = vi.hoisted(() => ({ pathname: '/profile' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => location.pathname,
}));
const text = messages.shell.search;
const chunkPath = '@/components/search/search-palette';
const holdImport = () => {
  let release: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, resolve: () => release() };
};
let gate: ReturnType<typeof holdImport>;
let outside: HTMLButtonElement;
let client: ReturnType<typeof makeQueryClient>;
const tree = (grants: Me['grants'] = []) =>
  createElement(NextIntlClientProvider, {
    locale: 'uk',
    timeZone: 'Europe/Kyiv',
    messages,
    children: createElement(QueryClientProvider, {
      client,
      children: createElement(GlobalSearch, { grants }),
    }),
  });
const trigger = () => screen.getAllByRole('button', { name: text.open })[0]!;
const release = async () => {
  await act(async () => {
    gate.resolve();
    await import('@/components/search/search-palette');
  });
};

const busy = () => trigger().getAttribute('aria-busy');
const announced = () =>
  document.querySelector('[aria-live="polite"].sr-only')?.textContent;

beforeEach(() => {
  location.pathname = '/profile';
  client = makeQueryClient(null);
  gate = holdImport();
  vi.doMock(chunkPath, async () => {
    await gate.promise;
    return vi.importActual<typeof PaletteModule>(chunkPath);
  });
  outside = document.createElement('button');
  outside.textContent = 'Background action';
  document.body.append(outside);
  HTMLElement.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ candidates: [], vacancies: [] })),
  );
});
afterEach(async () => {
  cleanup();
  await release();
  client.clear();
  outside.remove();
  vi.doUnmock(chunkPath);
  vi.unstubAllGlobals();
});

const expectIdle = () => {
  expect(busy()).toBe('false');
  expect(announced()).toBe('');
};

it('shows the pending chunk on the trigger itself without opening any modal or isolating the page', async () => {
  render(tree());
  const opener = trigger();
  outside.focus();
  fireEvent.click(opener);
  expect(busy()).toBe('true');
  expect(announced()).toBe(text.loading);
  expect(opener.querySelector('.animate-spin')).not.toBeNull();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(document.activeElement).toBe(outside);
  expect(outside.closest('[aria-hidden="true"]')).toBeNull();
  expect(document.body.style.pointerEvents).toBe('');
});

it('cancels the pending request with Escape, keeps focus on the opener and does not open when the chunk later arrives', async () => {
  const user = userEvent.setup();
  render(tree());
  const opener = trigger();
  fireEvent.click(opener);
  await user.keyboard('{Escape}');
  expectIdle();
  expect(document.activeElement).toBe(opener);
  await release();
  expect(screen.queryByRole('combobox')).toBeNull();
  fireEvent.click(opener);
  expect(await screen.findByRole('combobox')).toBeTruthy();
});

it('cancels the pending request on a press elsewhere without taking focus back', async () => {
  const user = userEvent.setup();
  render(tree());
  fireEvent.click(trigger());
  await user.click(outside);
  expectIdle();
  expect(document.activeElement).toBe(outside);
  await release();
  expect(screen.queryByRole('combobox')).toBeNull();
});

it('opens the real palette once from the keyboard and returns focus to the original opener', async () => {
  const user = userEvent.setup();
  render(tree());
  outside.focus();
  fireEvent.keyDown(window, { code: 'KeyK', ctrlKey: true });
  fireEvent.keyDown(window, { code: 'KeyK', ctrlKey: true });
  expect(busy()).toBe('true');
  await release();
  const input = await screen.findByRole('combobox');
  await waitFor(() => expect(document.activeElement).toBe(input));
  fireEvent.keyDown(window, { code: 'KeyK', ctrlKey: true });
  expect(screen.getAllByRole('dialog', { name: text.title })).toHaveLength(1);
  await user.tab({ shift: true });
  expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(
    true,
  );
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(outside));
  expectIdle();
});

it('does not open over another modal that appeared while the chunk was pending', async () => {
  render(tree());
  fireEvent.click(trigger());
  const foreign = document.createElement('div');
  foreign.setAttribute('role', 'alertdialog');
  document.body.append(foreign);
  await release();
  await waitFor(expectIdle);
  expect(screen.queryByRole('combobox')).toBeNull();
  foreign.remove();
});

it.each(['scope', 'route', 'unmount'])(
  'drops the pending request on %s change and ignores the late chunk',
  async (action) => {
    const view = render(tree());
    fireEvent.click(trigger());
    expect(busy()).toBe('true');
    if (action === 'scope')
      view.rerender(
        tree([
          {
            permission: 'candidate.read',
            scope: 'GLOBAL',
            verticalIds: null,
            stage: null,
          },
        ]),
      );
    else if (action === 'route') {
      location.pathname = '/vacancies';
      view.rerender(tree());
    } else view.unmount();
    if (action !== 'unmount') expectIdle();
    await release();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
    outside.focus();
    expect(document.activeElement).toBe(outside);
  },
);
