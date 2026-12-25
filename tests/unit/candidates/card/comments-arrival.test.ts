import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useArrivalInput } from '@/components/candidates/use-arrival-input';
import { useCommentsArrival } from '@/components/candidates/use-comments-arrival';

const scrolled = vi.fn();

function Section({ handled, id }: Parameters<typeof useCommentsArrival>[0]) {
  const section = useCommentsArrival({ id, handled });
  return createElement(
    'section',
    { ref: section },
    createElement('h2', { tabIndex: -1 }, 'heading'),
    createElement('ol', null, createElement('li', null, 'newest')),
  );
}

function Card({ id, ready }: { id: string | null; ready: boolean }) {
  const handled = useArrivalInput(id);
  return ready ? createElement(Section, { id, handled }) : null;
}

const show = (id: string | null, ready: boolean) =>
  createElement(Card, { id, ready });
const focused = () => document.activeElement?.tagName;

beforeEach(() => {
  scrolled.mockReset();
  Element.prototype.scrollIntoView = scrolled;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('arrival at the comments [CAND-04, D233]', () => {
  it('focuses the heading and scrolls once the block is ready', () => {
    const view = render(show('a', false));
    view.rerender(show('a', true));
    expect(focused()).toBe('H2');
    expect(scrolled).toHaveBeenCalledTimes(1);
  });

  it.each(['pointerDown', 'keyDown', 'wheel', 'touchStart'] as const)(
    'leaves focus alone after %s while the block still loads',
    (type) => {
      const view = render(show('a', false));
      act(() => {
        fireEvent[type](document.body);
      });
      view.rerender(show('a', true));
      expect(focused()).toBe('BODY');
      expect(scrolled).not.toHaveBeenCalled();
    },
  );

  it('handles the next link after an ignored one', () => {
    const view = render(show('a', false));
    fireEvent.keyDown(document.body);
    view.rerender(show('a', true));
    view.rerender(show('b', true));
    expect(focused()).toBe('H2');
  });

  it('does nothing without the link', () => {
    render(show(null, true));
    expect(focused()).toBe('BODY');
  });
});
