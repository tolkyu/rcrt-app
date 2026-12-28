import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import messages from '@/messages/uk.json';
import {
  TEXT,
  TITLE,
  WAIT,
} from '../candidates/card/polygraph-cancellation-harness';
import {
  client,
  mount,
  open,
  resetServer,
} from './polygraph-cancellation-harness';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/candidates/board',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock('@/components/candidates/polygraph/polygraph-cancellation-dialog', () =>
  Promise.reject(new Error('chunk')),
);

beforeEach(resetServer);
afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('keeps the text on the board when the dialog chunk fails [POLY-02, PERF-04]', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  mount();
  fireEvent.click(await open('withdraw'));
  expect(await screen.findByText(TEXT, {}, WAIT)).toBeTruthy();
  expect(screen.getByRole('heading', { name: TITLE })).toBeTruthy();
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: messages.common.close }));
  await waitFor(() => expect(screen.queryByText(TEXT)).toBeNull());
  await waitFor(() =>
    expect(document.activeElement?.textContent).toBe('link first'),
  );
}, 30_000);
