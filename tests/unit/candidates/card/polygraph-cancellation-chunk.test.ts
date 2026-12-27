import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import messages from '@/messages/uk.json';
import {
  client,
  mount,
  open,
  refresh,
  resetServer,
  TEXT,
  TITLE,
  WAIT,
} from './polygraph-cancellation-harness';

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/candidates',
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

it('keeps the text and leaves on close when the dialog chunk fails [POLY-02, PERF-04]', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  mount({ losesAccess: true });
  fireEvent.click(await open('moveBack'));
  expect(await screen.findByText(TEXT, {}, WAIT)).toBeTruthy();
  expect(screen.getByRole('heading', { name: TITLE })).toBeTruthy();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(router.push).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: messages.common.close }));
  expect(router.push).toHaveBeenCalledWith('/candidates');
  expect(screen.queryByText(TEXT)).toBeNull();
  expect(refresh.mock.calls.length).toBeLessThanOrEqual(1);
}, 30_000);
