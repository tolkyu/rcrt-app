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

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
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

beforeEach(() => {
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

it('makes the genuinely pending chunk a named modal with contained Tab and Shift+Tab and an isolated background', async () => {
  const user = userEvent.setup();
  render(tree());
  const opener = trigger();
  await user.click(opener);
  await screen.findByRole('status');
  expect(screen.queryByRole('combobox')).toBeNull();
  const dialog = screen.getByRole('dialog', { name: text.title });
  const close = screen.getByRole('button', { name: messages.common.close });
  expect(dialog.getAttribute('aria-modal')).toBe('true');
  expect(document.activeElement).toBe(close);
  expect(outside.closest('[aria-hidden="true"]')).not.toBeNull();
  expect(document.body.style.pointerEvents).toBe('none');
  await user.tab();
  expect(document.activeElement).toBe(close);
  await user.tab({ shift: true });
  expect(document.activeElement).toBe(close);
  outside.focus();
  expect(dialog.contains(document.activeElement)).toBe(true);
  fireEvent.keyDown(window, { code: 'KeyK', ctrlKey: true });
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
});

it.each(['Escape', 'close'])(
  'closes the held import with %s, restores focus and does not reopen when it later resolves',
  async (action) => {
    const user = userEvent.setup();
    render(tree());
    const opener = trigger();
    await user.click(opener);
    await screen.findByRole('status');
    expect(screen.getByRole('dialog', { name: text.title })).toBeTruthy();
    if (action === 'Escape') await user.keyboard('{Escape}');
    else
      await user.click(
        screen.getByRole('button', { name: messages.common.close }),
      );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
    expect(outside.closest('[aria-hidden="true"]')).toBeNull();
    expect(document.body.style.pointerEvents).toBe('');
    await release();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
  },
);

it('hands the pending dialog to the real lazy palette once, keeps focus inside and restores the original keyboard opener', async () => {
  const user = userEvent.setup();
  render(tree());
  outside.focus();
  fireEvent.keyDown(window, { code: 'KeyK', ctrlKey: true });
  await screen.findByRole('status');
  let maximum = document.querySelectorAll('[role="dialog"]').length;
  const observer = new MutationObserver(() => {
    maximum = Math.max(
      maximum,
      document.querySelectorAll('[role="dialog"]').length,
    );
  });
  observer.observe(document.body, { childList: true, subtree: true });
  try {
    await release();
    const input = await screen.findByRole('combobox');
    await waitFor(() => expect(document.activeElement).toBe(input));
    fireEvent.keyDown(window, { code: 'KeyK', ctrlKey: true });
    expect(screen.getAllByRole('dialog', { name: text.title })).toHaveLength(1);
    expect(maximum).toBeLessThanOrEqual(1);
    await user.tab({ shift: true });
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(
      true,
    );
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(outside), {
      timeout: 1000,
    });
  } finally {
    observer.disconnect();
  }
});

it.each(['scope', 'unmount'])(
  'removes modal isolation on %s while the chunk is held and ignores its late resolution',
  async (action) => {
    const user = userEvent.setup();
    const view = render(tree());
    await user.click(trigger());
    await screen.findByRole('status');
    expect(screen.getByRole('dialog', { name: text.title })).toBeTruthy();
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
    else view.unmount();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(outside.closest('[aria-hidden="true"]')).toBeNull();
    expect(document.body.style.pointerEvents).toBe('');
    await release();
    expect(screen.queryByRole('dialog')).toBeNull();
    outside.focus();
    expect(document.activeElement).toBe(outside);
  },
);
