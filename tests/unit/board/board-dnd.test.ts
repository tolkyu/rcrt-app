import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, type PointerEvent, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { swallowNextClick } from '@/components/applications/board/board-dnd';
import type { useBoardDnd } from '@/components/applications/board/use-board-dnd';
import messages from '@/messages/uk.json';

const chunk = { broken: true };

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const hover = { pointerType: 'mouse' } as PointerEvent<HTMLElement>;

describe('board drag chunk [D138, UI-05]', () => {
  it('keeps the board after a failed load and tries again on the next hover', async () => {
    vi.resetModules();
    vi.doMock('@/components/applications/board/board-dnd', async (original) => {
      if (chunk.broken) throw new Error('chunk');
      return original();
    });
    const { useBoardDnd: fresh } =
      await import('@/components/applications/board/use-board-dnd');
    const hook = renderHook(
      () =>
        (fresh as typeof useBoardDnd)({
          board: undefined,
          stages: ['NEW'],
          now: new Date(0),
          onDrop: vi.fn(),
        }),
      {
        wrapper: ({ children }: { children: ReactNode }) =>
          createElement(NextIntlClientProvider, {
            locale: 'uk',
            timeZone: 'Europe/Kyiv',
            messages,
            children,
          }),
      },
    );
    await act(async () => hook.result.current.intent.onPointerEnter(hover));
    expect(hook.result.current.layer).toBeNull();
    chunk.broken = false;
    await act(async () => hook.result.current.intent.onPointerEnter(hover));
    await waitFor(() => expect(hook.result.current.layer).not.toBeNull());
  });
});

describe('click after a cancelled drag [D138, UI-05]', () => {
  const click = () =>
    document.body.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true }),
    );
  const press = () =>
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));

  it('blocks the click of the released drag', () => {
    swallowNextClick();
    expect(click()).toBe(false);
    press();
  });

  it('lets the next real click through when mouseup never arrived', () => {
    swallowNextClick();
    press();
    expect(click()).toBe(true);
  });
});
