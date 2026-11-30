// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createScrollClearance } from '@/lib/editor-scroll-clearance';

const place = (
  html: string,
  rects: Record<string, { top: number; bottom: number }>,
  position: Record<string, string>,
) => {
  document.body.innerHTML = html;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: Element) {
      const key = Object.keys(rects).find((selector) => this.matches(selector));
      const { top, bottom } = (key && rects[key]) || { top: 0, bottom: 0 };
      return {
        top,
        bottom,
        height: bottom - top,
        left: 0,
        right: 0,
        width: 0,
        x: 0,
        y: top,
        toJSON: () => ({}),
      };
    },
  );
  vi.spyOn(window, 'getComputedStyle').mockImplementation(
    (element) =>
      ({
        position:
          Object.entries(position).find(([selector]) =>
            element.matches(selector),
          )?.[1] ?? 'static',
      }) as CSSStyleDeclaration,
  );
};

const HTML =
  '<header data-app-header></header><div id="host"><div id="editor" tabindex="0"></div></div><div data-slot="form-page-footer"></div><nav data-bottom-nav></nav>';

describe('createScrollClearance [D117]', () => {
  beforeEach(() => {
    vi.stubGlobal('innerHeight', 800);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('reserves the tallest pinned bottom chrome plus room, and the pinned header on top', () => {
    place(
      HTML,
      {
        '[data-app-header]': { top: 0, bottom: 56 },
        '[data-slot="form-page-footer"]': { top: 650, bottom: 736 },
        '[data-bottom-nav]': { top: 736, bottom: 800 },
      },
      {
        '[data-app-header]': 'sticky',
        '[data-slot="form-page-footer"]': 'sticky',
        '[data-bottom-nav]': 'fixed',
      },
    );
    const { scrollThreshold, scrollMargin } = createScrollClearance(() =>
      document.querySelector('#editor'),
    );
    expect(scrollThreshold).toMatchObject({ top: 56, bottom: 150, left: 0 });
    expect(scrollMargin).toMatchObject({ top: 64, bottom: 158, left: 5 });
  });

  it('ignores chrome that sits in the flow or below the fold', () => {
    place(
      HTML,
      {
        '[data-slot="form-page-footer"]': { top: 900, bottom: 986 },
        '[data-bottom-nav]': { top: 736, bottom: 800 },
      },
      { '[data-slot="form-page-footer"]': 'sticky' },
    );
    const { scrollThreshold } = createScrollClearance(() =>
      document.querySelector('#editor'),
    );
    expect(scrollThreshold.bottom).toBe(0);
  });

  it('measures again after each scroll and not inside a dialog', () => {
    place(
      '<div role="dialog"><div id="editor"></div></div><nav data-bottom-nav></nav>',
      { '[data-bottom-nav]': { top: 736, bottom: 800 } },
      { '[data-bottom-nav]': 'fixed' },
    );
    const { scrollThreshold } = createScrollClearance(() =>
      document.querySelector('#editor'),
    );
    expect(scrollThreshold.bottom).toBe(0);
  });

  it('shares one measurement between both reads of a scroll and refreshes on the next', async () => {
    place(
      HTML,
      { '[data-bottom-nav]': { top: 736, bottom: 800 } },
      { '[data-bottom-nav]': 'fixed' },
    );
    const spy = vi.spyOn(window, 'getComputedStyle');
    const { scrollThreshold, scrollMargin } = createScrollClearance(() =>
      document.querySelector('#editor'),
    );
    expect(scrollThreshold.bottom).toBe(64);
    expect(scrollMargin.bottom).toBe(72);
    const calls = spy.mock.calls.length;
    await Promise.resolve();
    expect(scrollThreshold.bottom).toBe(64);
    expect(spy.mock.calls.length).toBeGreaterThan(calls);
  });
});
