import { act, cleanup, render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement, StrictMode, type ReactNode } from 'react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server.browser';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest';
import { CandidatesList } from '@/components/candidates/candidates-list';
import {
  candidateListItemSchema,
  type CandidateListItem,
} from '@/lib/schemas/candidate';
import { loadWindowVirtualizer } from '@/components/candidates/use-candidates-list-layout';
import messages from '../../../messages/uk.json' with { type: 'json' };

const VIEWPORT_HEIGHT = 800;
const ORIGIN_TOP = 120;
const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function makeItem(n: number) {
  return candidateListItemSchema.parse({
    id: uuid(n),
    publicNo: String(n),
    fullName: `Тестовенко ${n}`,
    currentTitle: null,
    currentCompany: null,
    owner: { id: uuid(900000), fullName: 'Відповідальний', isActive: true },
    sourceChannel: 'REFERRAL',
    tags: [],
    applications: [],
    lastActivityAt: '2026-12-06T09:00:00.000Z',
    status: 'POOL',
  });
}
const range = (from: number, count: number) =>
  Array.from({ length: count }, (_, index) => makeItem(from + index));

let viewport = 1440;
let scroll = 0;
let originTop = ORIGIN_TOP;
let currentIds: string[] = [];
let sizeBump = new Map<string, number>();
const mediaListeners = new Set<() => void>();
const frames = new Map<number, FrameRequestCallback>();
let nextFrame = 1;
let scrollTo: MockInstance;

const itemNumber = (id: string) => Number(id.slice(-12));
let zeroed = new Set<string>();
const tableSize = (id: string) =>
  zeroed.has(id) ? 0 : 60 + (itemNumber(id) % 5) * 20 + (sizeBump.get(id) ?? 0);
const cardSize = (id: string) => (zeroed.has(id) ? 0 : tableSize(id) + 120);
const sizeOf = (id: string) => (viewport >= 768 ? tableSize(id) : cardSize(id));
const remWidth = (query: string) =>
  Number(/min-width:\s*([\d.]+)rem/.exec(query)?.[1]) * 16;

class FakeResizeObserver {
  constructor(private readonly callback: ResizeObserverCallback) {}
  observe(element: Element) {
    if (!element.hasAttribute('data-index')) return;
    queueMicrotask(() => {
      const blockSize = (element as HTMLElement).offsetHeight;
      this.callback(
        [
          { target: element, borderBoxSize: [{ blockSize, inlineSize: 0 }] },
        ] as unknown as ResizeObserverEntry[],
        this as unknown as ResizeObserver,
      );
    });
  }
  unobserve() {}
  disconnect() {}
}

const rect = (top: number, width: number): DOMRect => ({
  x: 0,
  y: top,
  top,
  left: 0,
  bottom: top,
  right: width,
  width,
  height: 0,
  toJSON: () => ({}),
});

function installBrowser() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    media: query,
    get matches() {
      return viewport >= remWidth(query);
    },
    addEventListener: (_type: string, listener: () => void) =>
      mediaListeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) =>
      mediaListeners.delete(listener),
  }));
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(nextFrame, callback);
    return nextFrame++;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  Object.defineProperty(window, 'scrollY', {
    configurable: true,
    get: () => scroll,
  });
  Object.defineProperty(window, 'innerHeight', {
    configurable: true,
    value: VIEWPORT_HEIGHT,
  });
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    get: () => viewport,
  });
  scrollTo = vi
    .spyOn(window, 'scrollTo')
    .mockImplementation((...args: unknown[]) => {
      const first = args[0];
      const top =
        typeof first === 'object' && first !== null
          ? ((first as ScrollToOptions).top ?? 0)
          : Number(args[1] ?? 0);
      scroll = Math.max(0, top);
      setTimeout(() => window.dispatchEvent(new Event('scroll')), 0);
    });
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(
    function (this: HTMLElement) {
      const index = this.getAttribute('data-index');
      return index === null ? 0 : sizeOf(currentIds[Number(index)]!);
    },
  );
  vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(
    () => [rect(0, 1)] as unknown as DOMRectList,
  );
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: Element) {
      const list = this.matches('tbody, ul[data-list-presentation]');
      return rect(list ? originTop - scroll : 0, viewport >= 768 ? 1000 : 358);
    },
  );
}

const tree = (children: ReactNode) =>
  createElement(NextIntlClientProvider, {
    locale: 'uk',
    timeZone: 'Europe/Kyiv',
    messages: {
      candidates: messages.candidates,
      applications: { probation: messages.applications.probation },
    },
    children,
  });
function view(items: readonly CandidateListItem[], generation?: string) {
  currentIds = items.map((item) => item.id);
  return tree(createElement(CandidatesList, { items, generation }));
}

async function tick() {
  for (let round = 0; round < 2; round += 1)
    await act(async () => {
      const pending = [...frames.values()];
      frames.clear();
      for (const callback of pending) callback(0);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
}
async function scrollTop(top: number) {
  scroll = top;
  await act(async () => {
    window.dispatchEvent(new Event('scroll'));
  });
  await tick();
}
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 200));
  });
  await tick();
}
async function setViewport(width: number) {
  viewport = width;
  await act(async () => {
    for (const listener of mediaListeners) listener();
  });
  await tick();
}

vi.setConfig({ testTimeout: 30_000 });

let host: HTMLElement | undefined;
let hydrated: Root | undefined;
beforeEach(() => {
  viewport = 1440;
  scroll = 0;
  originTop = ORIGIN_TOP;
  currentIds = [];
  sizeBump = new Map();
  zeroed = new Set();
  mediaListeners.clear();
  frames.clear();
  installBrowser();
});
afterEach(() => {
  hydrated?.unmount();
  host?.remove();
  hydrated = undefined;
  host = undefined;
  for (const element of document.body.querySelectorAll('[data-test-extra]'))
    element.remove();
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const listBody = () =>
  document.body.querySelector<HTMLElement>(
    'tbody, ul[data-list-presentation]',
  )!;
const isSpacer = (element: Element) =>
  element.getAttribute('aria-hidden') === 'true';
const heightOfChild = (element: HTMLElement) =>
  isSpacer(element)
    ? parseFloat(
        (element.querySelector<HTMLElement>('td') ?? element).style.height,
      )
    : element.offsetHeight;

interface Placed {
  readonly index: number | null;
  readonly top: number;
  readonly height: number;
}
function placed(): Placed[] {
  let top = originTop;
  return [...listBody().children].map((child) => {
    const height = heightOfChild(child as HTMLElement);
    const index = child.getAttribute('data-index');
    const entry = {
      index: index === null ? null : Number(index),
      top,
      height,
    };
    top += height;
    return entry;
  });
}
const rows = () => placed().filter((entry) => entry.index !== null);
const documentHeight = () => {
  const all = placed();
  const last = all.at(-1);
  return last ? last.top + last.height : originTop;
};
const sumOfSizes = (ids: readonly string[]) =>
  ids.reduce((total, id) => total + sizeOf(id), 0);
function firstVisible() {
  const row = rows().find((entry) => entry.top + entry.height > scroll)!;
  return { index: row.index!, viewportTop: row.top - scroll };
}
function coversViewport() {
  const all = rows();
  return (
    all[0]!.top <= Math.max(scroll, originTop) &&
    all.at(-1)!.top + all.at(-1)!.height >= scroll + VIEWPORT_HEIGHT
  );
}

async function scrollThrough() {
  for (let top = 0; top < documentHeight(); top += VIEWPORT_HEIGHT / 2)
    await scrollTop(top);
  await scrollTop(0);
}

describe('candidate list virtualization: bootstrap [CAND-04, PERF-02/03/05]', () => {
  it('keeps the natural server rows, then windows them without replacing the visible nodes', async () => {
    const items = range(1, 150);
    currentIds = items.map((item) => item.id);
    host = document.createElement('div');
    document.body.append(host);
    host.innerHTML = renderToString(view(items));
    expect(host.querySelectorAll('tbody > tr')).toHaveLength(150);
    expect(
      host.querySelector('[aria-hidden="true"][style*="height"]'),
    ).toBeNull();
    const before = [...host.querySelectorAll('tbody > tr')].slice(0, 5);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    await act(async () => {
      hydrated = hydrateRoot(host!, view(items));
    });
    await act(async () => void (await loadWindowVirtualizer()));
    await tick();
    expect(errors).not.toHaveBeenCalled();
    const after = [...host.querySelectorAll('tbody > tr[data-index]')];
    expect(after.length).toBeLessThan(150);
    expect(after.slice(0, 5)).toEqual(before);
    expect(
      host
        .querySelector('tbody')
        ?.lastElementChild?.getAttribute('aria-hidden'),
    ).toBe('true');
    expect(host.querySelector('table')?.getAttribute('aria-rowcount')).toBe(
      '151',
    );
  });

  it('seeds the sizes of the natural rows so windowing adds no estimated height', async () => {
    render(view(range(1, 150)));
    await tick();
    expect(documentHeight()).toBe(originTop + sumOfSizes(currentIds));
    expect(scroll).toBe(0);
  });
});

describe('candidate list virtualization: window [CAND-04, PERF-02/03/05]', () => {
  beforeAll(async () => void (await loadWindowVirtualizer()));

  it('never caches a hidden or zero-size row and keeps its known size', async () => {
    const hidden = range(1, 150)
      .slice(3, 6)
      .map((item) => item.id);
    zeroed = new Set(hidden);
    render(view(range(1, 150)));
    await tick();
    await scrollTop(4000);
    await settle();
    const first = rows()[0]!.index!;
    const spacerTop = placed()[0]!;
    expect(spacerTop.index).toBeNull();
    const shown = currentIds.filter((id) => !zeroed.has(id));
    const mean = Math.round(sumOfSizes(shown) / shown.length);
    const expected = currentIds
      .slice(0, first)
      .reduce((total, id) => total + (zeroed.has(id) ? mean : sizeOf(id)), 0);
    expect(spacerTop.height).toBe(expected);
  });

  it('keeps the windowing exact under StrictMode', async () => {
    render(createElement(StrictMode, null, view(range(1, 150))));
    await tick();
    expect(rows().length).toBeGreaterThan(0);
    expect(rows().length).toBeLessThan(60);
    expect(documentHeight()).toBe(originTop + sumOfSizes(currentIds));
    await scrollThrough();
    expect(documentHeight()).toBe(originTop + sumOfSizes(currentIds));
    expect(coversViewport()).toBe(true);
  });

  it('renders every row up to 100 records and a bounded window above, with one instance across the threshold', async () => {
    const { rerender } = render(view(range(1, 100)));
    await tick();
    expect(rows()).toHaveLength(100);
    expect(placed().some((entry) => entry.index === null)).toBe(false);
    const node = listBody().querySelector('[data-index="0"]');
    rerender(view(range(1, 101)));
    await tick();
    expect(listBody().querySelector('[data-index="0"]')).toBe(node);
    expect(rows().length).toBeLessThan(60);
    expect(rows().length).toBeGreaterThan(8);
    expect(coversViewport()).toBe(true);
  });

  it('keeps the DOM bounded for 300 appended records and reaches the middle and the end', async () => {
    const { rerender } = render(view(range(1, 50)));
    await tick();
    rerender(view(range(1, 300)));
    await tick();
    expect(rows().length).toBeLessThan(60);
    await scrollTop(documentHeight() / 2);
    expect(coversViewport()).toBe(true);
    expect(rows().length).toBeLessThan(60);
    const middle = firstVisible().index;
    expect(middle).toBeGreaterThan(60);
    expect(middle).toBeLessThan(240);
    for (let step = 0; step < 12; step += 1)
      await scrollTop(documentHeight() - VIEWPORT_HEIGHT);
    expect(rows().at(-1)!.index).toBe(299);
    expect(
      listBody()
        .querySelector('[data-index="299"]')
        ?.getAttribute('aria-rowindex'),
    ).toBe('301');
    expect(scroll + VIEWPORT_HEIGHT).toBeGreaterThanOrEqual(
      documentHeight() - 1,
    );
  });

  it('follows variable heights: after one pass every spacer is exact', async () => {
    const { rerender } = render(view(range(1, 50)));
    await tick();
    rerender(view(range(1, 200)));
    await tick();
    await scrollThrough();
    await scrollTop(3000);
    expect(documentHeight()).toBe(originTop + sumOfSizes(currentIds));
    expect(coversViewport()).toBe(true);
  });

  it('keeps the first visible row where it is when records are appended at mid-scroll', async () => {
    const { rerender } = render(view(range(1, 100)));
    await tick();
    await scrollTop(3000);
    const before = firstVisible();
    const scrollBefore = scroll;
    rerender(view(range(1, 150)));
    await tick();
    const after = firstVisible();
    expect(after.index).toBe(before.index);
    expect(
      Math.abs(after.viewportTop - before.viewportTop),
    ).toBeLessThanOrEqual(1);
    expect(scroll).toBe(scrollBefore);
    expect(rows().length).toBeLessThan(60);
  });

  it('updates the range when content above the list changes height without a document resize', async () => {
    const banner = document.createElement('div');
    banner.setAttribute('data-test-extra', '');
    document.body.prepend(banner);
    const { rerender } = render(view(range(1, 50)));
    await tick();
    rerender(view(range(1, 150)));
    await tick();
    await scrollThrough();
    await scrollTop(3000);
    const sizeBefore = documentHeight() - originTop;
    const first = rows()[0]!.index!;
    originTop += 600;
    await act(async () => {
      window.dispatchEvent(new Event('resize'));
    });
    await tick();
    expect(coversViewport()).toBe(true);
    expect(rows()[0]!.index!).toBeLessThan(first - 3);
    expect(documentHeight() - originTop).toBe(sizeBefore);
  });
});

describe('candidate list virtualization: reconciliation [CAND-04, PERF-02/03/05]', () => {
  beforeAll(async () => void (await loadWindowVirtualizer()));

  async function windowedList(count = 150) {
    const result = render(view(range(1, 50)));
    await tick();
    result.rerender(view(range(1, count)));
    await tick();
    await scrollThrough();
    return result;
  }

  it.each([3050, 5110, 7230])(
    'keeps the first visible row and its offset across a breakpoint change with variable heights at %i',
    async (top) => {
      await windowedList();
      await scrollTop(top);
      const before = firstVisible();
      scrollTo.mockClear();
      await setViewport(390);
      await settle();
      expect(listBody().tagName).toBe('UL');
      expect(coversViewport()).toBe(true);
      const after = firstVisible();
      expect(after.index).toBe(before.index);
      expect(
        Math.abs(after.viewportTop - before.viewportTop),
      ).toBeLessThanOrEqual(1);
      expect(
        rows().every(
          (entry) => entry.height === cardSize(currentIds[entry.index!]!),
        ),
      ).toBe(true);
      await scrollThrough();
      expect(documentHeight()).toBe(originTop + sumOfSizes(currentIds));
    },
  );

  it('keeps the anchor at the end of the list across a breakpoint change and back', async () => {
    await windowedList();
    await scrollTop(documentHeight() - VIEWPORT_HEIGHT);
    const before = firstVisible();
    expect(before.index).toBeGreaterThan(130);
    await setViewport(390);
    await settle();
    const narrow = firstVisible();
    expect(narrow.index).toBe(before.index);
    expect(
      Math.abs(narrow.viewportTop - before.viewportTop),
    ).toBeLessThanOrEqual(1);
    await setViewport(1440);
    await settle();
    const back = firstVisible();
    expect(back.index).toBe(before.index);
    expect(Math.abs(back.viewportTop - before.viewportTop)).toBeLessThanOrEqual(
      1,
    );
  });

  it('does not scroll the page when the list is below the viewport top and the origin moves with the width', async () => {
    await windowedList();
    await scrollTop(0);
    scrollTo.mockClear();
    originTop = 180;
    await setViewport(390);
    await settle();
    expect(scroll).toBe(0);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('suppresses the library scroll compensation during the breakpoint commit', async () => {
    await windowedList();
    await scrollTop(5110);
    await settle();
    scrollTo.mockClear();
    await setViewport(390);
    expect(scrollTo.mock.calls.length).toBeLessThanOrEqual(1);
  });

  it('starts a new lifetime at the list top when the generation changes, not on the first mount or on append', async () => {
    scroll = 500;
    const { rerender } = render(view(range(1, 150), 'a'));
    await tick();
    expect(scroll).toBe(500);
    await scrollTop(3000);
    scrollTo.mockClear();
    rerender(view(range(1, 160), 'a'));
    await tick();
    expect(scrollTo).not.toHaveBeenCalled();
    const node = listBody().querySelector('[data-index="0"]');
    rerender(view(range(1000, 150), 'b'));
    await tick();
    expect(scroll).toBe(originTop);
    expect(rows()[0]!.index).toBe(0);
    expect(listBody().querySelector('[data-index="0"]')).not.toBe(node);
    expect(rows().length).toBeLessThan(60);
  });

  it('reconciles shrink and reorder without stale sizes', async () => {
    const { rerender } = render(view(range(1, 50)));
    await tick();
    rerender(view(range(1, 150)));
    await tick();
    await scrollThrough();
    const reversed = range(1, 150).reverse();
    rerender(view(reversed));
    await tick();
    await scrollTop(3000);
    expect(documentHeight()).toBe(originTop + sumOfSizes(currentIds));
    await scrollThrough();
    expect(documentHeight()).toBe(originTop + sumOfSizes(currentIds));

    rerender(view(range(1, 20)));
    await tick();
    await scrollTop(0);
    expect(rows()).toHaveLength(20);
    expect(placed().some((entry) => entry.index === null)).toBe(false);
    expect(documentHeight()).toBe(originTop + sumOfSizes(currentIds));

    for (const id of range(21, 130).map((item) => item.id))
      sizeBump.set(id, 40);
    rerender(view(range(1, 150)));
    await tick();
    await scrollThrough();
    await scrollTop(3000);
    expect(documentHeight()).toBe(originTop + sumOfSizes(currentIds));
  });
});

describe('candidate list virtualization: semantics [CAND-04]', () => {
  beforeAll(async () => void (await loadWindowVirtualizer()));

  async function windowed() {
    const view150 = range(1, 150);
    const result = render(view(range(1, 50)));
    await tick();
    result.rerender(view(view150));
    await tick();
    await scrollTop(3000);
    return result;
  }
  const noActions =
    'a, button, input, select, textarea, summary, [tabindex], [role="button"], [role="link"]';

  function onlyRowLinks() {
    const actions = [...document.body.querySelectorAll(noActions)];
    expect(actions.length).toBe(rows().length);
    for (const action of actions) {
      expect(action.tagName).toBe('A');
      expect(action.closest('[data-index]')).not.toBeNull();
      expect(action.getAttribute('href')).toMatch(
        new RegExp(String.raw`^/candidates/[0-9a-f-]+$`),
      );
    }
  }

  it('uses aria-hidden spacers without padding or border and CSS-gated colSpan 4 and 6 in the table', async () => {
    await windowed();
    const spacers = [...listBody().children].filter(isSpacer);
    expect(spacers.length).toBeGreaterThan(0);
    for (const spacer of spacers) {
      expect(spacer.tagName).toBe('TR');
      expect(spacer.textContent).toBe('');
      const [narrow, wide] = [...spacer.querySelectorAll('td')];
      expect(spacer.querySelectorAll('td')).toHaveLength(2);
      expect(narrow!.getAttribute('colspan')).toBe('4');
      expect(narrow!.className).toContain('xl:hidden');
      expect(wide!.getAttribute('colspan')).toBe('6');
      expect(wide!.className).toContain('hidden');
      expect(wide!.className).toContain('xl:table-cell');
      for (const cell of [narrow!, wide!]) {
        expect(cell.className).toContain('p-0');
        expect(cell.className).toContain('border-0');
      }
    }
    const absolute = rows().map((entry) => entry.index! + 2);
    expect(
      [...listBody().querySelectorAll('tr[data-index]')].map((row) =>
        Number(row.getAttribute('aria-rowindex')),
      ),
    ).toEqual(absolute);
    expect(
      document.body.querySelector('table')?.getAttribute('aria-rowcount'),
    ).toBe('151');
    onlyRowLinks();
  });

  it('keeps mobile spacer items out of posinset and setsize and adds no controls', async () => {
    await setViewport(390);
    await windowed();
    const spacers = [...listBody().children].filter(isSpacer);
    expect(spacers.length).toBeGreaterThan(0);
    for (const spacer of spacers) {
      expect(spacer.tagName).toBe('LI');
      expect(spacer.hasAttribute('aria-posinset')).toBe(false);
      expect(spacer.hasAttribute('aria-setsize')).toBe(false);
      expect(spacer.className).toContain('border-0');
      expect(spacer.className).toContain('p-0');
    }
    const items = [...listBody().querySelectorAll('li[data-index]')];
    expect(items.length).toBe(rows().length);
    for (const item of items) {
      expect(item.getAttribute('aria-setsize')).toBe('150');
      expect(item.getAttribute('aria-posinset')).toBe(
        String(Number(item.getAttribute('data-index')) + 1),
      );
    }
    onlyRowLinks();
  });
});
