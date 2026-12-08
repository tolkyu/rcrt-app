import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, type ComponentProps, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CandidatesError } from '@/components/candidates/candidates-error';
import { CandidatesPager } from '@/components/candidates/candidates-pager';
import { ApiError } from '@/lib/api-client';
import messages from '../../../messages/uk.json' with { type: 'json' };

afterEach(cleanup);

function translated(children: ReactNode) {
  return createElement(NextIntlClientProvider, {
    locale: 'uk',
    timeZone: 'Europe/Kyiv',
    messages: {
      common: messages.common,
      states: messages.states,
      candidates: messages.candidates,
    },
    children,
  });
}

function errorTree(props: ComponentProps<typeof CandidatesError>) {
  return translated(createElement(CandidatesError, props));
}

function pagerTree(
  patch: Partial<ComponentProps<typeof CandidatesPager>> = {},
) {
  return translated(
    createElement(CandidatesPager, {
      count: 1,
      refreshing: false,
      hasNext: true,
      loadingMore: false,
      onLoadMore: vi.fn(),
      ...patch,
    }),
  );
}

describe('CandidatesError', () => {
  it('offers explicit retry for typed 429 and hides its server data', async () => {
    const onRetry = vi.fn();
    const error = new ApiError(429, 'private-code', [], {
      requestId: 'private-request',
      candidate: 'private-candidate',
      search: 'private-search',
    });
    error.message = 'private-message';
    error.stack = 'private-stack';
    const { container } = render(
      errorTree({ error, onRetry, retrying: false }),
    );

    const text = screen.getByRole('alert').textContent;
    expect(text).toContain(messages.candidates.list.rateLimited.title);
    expect(text).toContain(messages.candidates.list.rateLimited.description);
    expect(container.innerHTML).not.toContain('private-');
    expect(screen.queryByText(messages.states.errorTitle)).toBeNull();
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe(
      'true',
    );
    const button = screen.getByRole('button', { name: messages.common.retry });
    expect(button.tagName).toBe('BUTTON');
    expect(button.getAttribute('type')).toBe('button');
    expect(onRetry).not.toHaveBeenCalled();
    await userEvent.click(button);
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it.each([
    new ApiError(400, 'private-validation'),
    new ApiError(401, 'MFA_REQUIRED'),
    new ApiError(403, 'private-denial'),
    new ApiError(404, 'private-not-found'),
    new ApiError(409, 'private-conflict'),
    new ApiError(500, 'private-server', [], { detail: 'private-detail' }),
    new Error('private-network'),
    { status: 429, message: 'private-untyped', details: 'private-details' },
    null,
  ])('uses shared safe generic feedback for %j', (error) => {
    const { container } = render(
      errorTree({ error, onRetry: vi.fn(), retrying: false }),
    );
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain(messages.candidates.list.loadFailed);
    expect(alert.textContent).toContain(messages.states.errorDescription);
    expect(alert.textContent).not.toContain(
      messages.candidates.list.rateLimited.title,
    );
    expect(container.innerHTML).not.toMatch(/private-|MFA_REQUIRED/);
    expect(
      screen.getByRole('button', { name: messages.common.retry }),
    ).toBeTruthy();
  });

  it.each([429, 500])(
    'uses fresh retry callbacks and pending state for %i',
    async (status) => {
      const oldRetry = vi.fn();
      const currentRetry = vi.fn();
      const error = new ApiError(status, 'INTERNAL');
      const { rerender, unmount } = render(
        errorTree({ error, onRetry: oldRetry, retrying: false }),
      );
      rerender(errorTree({ error, onRetry: currentRetry, retrying: false }));
      await userEvent.click(screen.getByRole('button'));
      expect(oldRetry).not.toHaveBeenCalled();
      expect(currentRetry).toHaveBeenCalledTimes(1);
      rerender(errorTree({ error, onRetry: currentRetry, retrying: true }));
      expect(screen.getByRole('button').hasAttribute('disabled')).toBe(true);
      await userEvent.click(screen.getByRole('button'));
      expect(currentRetry).toHaveBeenCalledTimes(1);
      rerender(errorTree({ error, onRetry: currentRetry, retrying: false }));
      const user = userEvent.setup();
      screen.getByRole('button').focus();
      await user.keyboard('{Enter}');
      expect(currentRetry).toHaveBeenCalledTimes(2);
      unmount();
      expect(screen.queryByRole('button')).toBeNull();
    },
  );
});

describe('CandidatesPager', () => {
  it.each([
    [0, 'Показано: 0 кандидатів'],
    [1, 'Показано: 1 кандидат'],
    [2, 'Показано: 2 кандидати'],
    [4, 'Показано: 4 кандидати'],
    [11, 'Показано: 11 кандидатів'],
    [22, 'Показано: 22 кандидати'],
    [5, 'Показано: 5 кандидатів'],
    [21, 'Показано: 21 кандидат'],
  ])(
    'reports only the supplied loaded count %i with ICU copy',
    (count, expected) => {
      render(pagerTree({ count, hasNext: false }));
      expect(screen.getByRole('status').textContent).toBe(expected);
      expect(screen.queryByRole('button')).toBeNull();
      expect(screen.queryByRole('link')).toBeNull();
    },
  );

  it.each([
    [false, false, false],
    [true, false, true],
    [false, true, true],
    [true, true, true],
  ])(
    'reflects refreshing=%s and loadingMore=%s',
    async (refreshing, loadingMore, disabled) => {
      const onLoadMore = vi.fn();
      render(pagerTree({ refreshing, loadingMore, onLoadMore }));
      const button = screen.getByRole('button', {
        name: loadingMore
          ? messages.candidates.list.loadingMore
          : messages.candidates.list.loadMore,
      });
      expect(button.tagName).toBe('BUTTON');
      expect(button.getAttribute('type')).toBe('button');
      expect(button.hasAttribute('disabled')).toBe(disabled);
      expect(screen.getByRole('status').textContent).toBe(
        refreshing
          ? messages.candidates.list.refreshing
          : 'Показано: 1 кандидат',
      );
      expect(onLoadMore).not.toHaveBeenCalled();
      await userEvent.click(button);
      expect(onLoadMore).toHaveBeenCalledTimes(disabled ? 0 : 1);
    },
  );

  it('updates callbacks and withdraws load more immediately after rerender', async () => {
    const oldLoad = vi.fn();
    const currentLoad = vi.fn();
    const { rerender } = render(pagerTree({ onLoadMore: oldLoad }));
    rerender(pagerTree({ count: 2, onLoadMore: currentLoad }));
    const user = userEvent.setup();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button'));
    await user.keyboard('{Enter}');
    expect(oldLoad).not.toHaveBeenCalled();
    expect(currentLoad).toHaveBeenCalledTimes(1);
    rerender(pagerTree({ count: 5, hasNext: false, onLoadMore: currentLoad }));
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe(
      'Показано: 5 кандидатів',
    );
    await user.keyboard('{Enter}');
    expect(currentLoad).toHaveBeenCalledTimes(1);
    rerender(
      pagerTree({ hasNext: false, refreshing: true, loadingMore: true }),
    );
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe(
      messages.candidates.list.refreshing,
    );
  });
});
