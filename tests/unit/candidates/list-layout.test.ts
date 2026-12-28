import { act, cleanup, render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  createElement,
  StrictMode,
  useRef,
  type ReactElement,
  type ReactNode,
} from 'react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server.browser';
import { compile } from 'tailwindcss';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { CandidatesList } from '@/components/candidates/candidates-list';
import {
  useCandidatesListLayout,
  type ListGeometry,
} from '@/components/candidates/use-candidates-list-layout';
import {
  candidateListItemSchema,
  type CandidateListItem,
} from '@/lib/schemas/candidate';
import messages from '../../../messages/uk.json' with { type: 'json' };

const copy = messages.candidates;
const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function makeItem(n: number, extra: Partial<CandidateListItem> = {}) {
  return candidateListItemSchema.parse({
    id: uuid(n),
    publicNo: String(n),
    fullName: `Тестовенко-Дуже-Довге-Прізвище-Тестовенківна ${n}`,
    currentTitle: `Тестова роль ${n}`,
    currentCompany: 'Тестова компанія',
    owner: {
      id: uuid(900),
      fullName: 'Тестовий відповідальний',
      isActive: true,
    },
    sourceChannel: 'REFERRAL',
    tags: ['Перший', 'Другий', 'Третій', 'Четвертий', 'Пʼятий'],
    applications: [
      {
        id: uuid(1000 + n),
        stage: 'PROBATION',
        vacancy: {
          id: uuid(2000),
          number: 'V-0001',
          title: 'Тестова вакансія',
        },
        probation: { day: 3, length: 30, daysLeft: 27, phase: 'RUNNING' },
      },
      {
        id: uuid(3000 + n),
        stage: 'PROBATION_FAILED',
        vacancy: { id: uuid(2001), number: 'V-0002', title: 'Друга вакансія' },
      },
    ],
    lastActivityAt: '2026-12-06T09:00:00.000Z',
    status: 'POOL',
    ...extra,
  });
}

const ITEMS = [makeItem(1), makeItem(2), makeItem(3, { tags: [] })];
const tree = (children: ReactNode) =>
  createElement(NextIntlClientProvider, {
    locale: 'uk',
    timeZone: 'Europe/Kyiv',
    messages: {
      candidates: copy,
      applications: { probation: messages.applications.probation },
    },
    children,
  });
const list = (items: readonly CandidateListItem[] = ITEMS) =>
  tree(createElement(CandidatesList, { items }));

let viewport = 1440;
let scroll = 0;
let visibility: DocumentVisibilityState = 'visible';
const layout = {
  tableTop: 120,
  cardsTop: 90,
  tableWidth: 1000,
  cardsWidth: 380,
};
const mediaListeners = new Set<() => void>();
const frames = new Map<number, FrameRequestCallback>();
let nextFrame = 1;
const rectCalls: { element: Element; hidden: boolean }[] = [];

class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  readonly observed = new Set<Element>();
  readonly observeCalls: Element[] = [];
  constructor(private readonly callback: ResizeObserverCallback) {
    FakeResizeObserver.instances.push(this);
  }
  observe(element: Element) {
    this.observed.add(element);
    this.observeCalls.push(element);
  }
  unobserve(element: Element) {
    this.observed.delete(element);
  }
  disconnect() {
    this.observed.clear();
  }
  fire(...entries: { target: Element; width?: number }[]) {
    this.callback(
      entries.map(({ target, width = 0 }) => ({
        target,
        contentRect: { width },
      })) as unknown as ResizeObserverEntry[],
      this as unknown as ResizeObserver,
    );
  }
}
const liveResizeObservers = () =>
  FakeResizeObserver.instances.filter((observer) => observer.observed.size > 0);
const trackerObservers = () =>
  liveResizeObservers().filter((observer) =>
    [...observer.observed].some((element) =>
      element.hasAttribute('data-list-origin'),
    ),
  );
const fireTracker = (...entries: { target: Element; width?: number }[]) =>
  act(() => {
    for (const observer of trackerObservers()) observer.fire(...entries);
  });
const listRoot = () => document.body.querySelector('[data-list-origin]')!;
const fonts = new EventTarget();

const remWidth = (query: string) =>
  Number(/min-width:\s*([\d.]+)rem/.exec(query)?.[1]) * 16;

async function setViewport(width: number) {
  viewport = width;
  await act(async () => {
    for (const listener of mediaListeners) listener();
  });
}

const flushFrame = () =>
  act(() => {
    const pending = [...frames.values()];
    frames.clear();
    for (const callback of pending) callback(0);
  });

interface Rule {
  selector: string;
  minRem: number | null;
  display: string;
}
let rules: Rule[] = [];

function parseRules(css: string): Rule[] {
  const parsed: Rule[] = [];
  let media: number | null = null;
  for (const m of css.matchAll(
    /(@media \(width >= ([\d.]+)rem\) \{)|([^{}]+)\{([^{}]*)\}|\}/g,
  )) {
    if (m[1]) media = Number(m[2]);
    else if (m[3] !== undefined) {
      const display = /display:\s*([\w-]+)/.exec(m[4] ?? '')?.[1];
      if (display)
        parsed.push({ selector: m[3].trim(), minRem: media, display });
    } else media = null;
  }
  return parsed;
}

function cssDisplay(classes: string, width: number): string | undefined {
  const tokens = classes
    .split(/\s+/)
    .map((token) => `.${token.replace(/[^\w-]/g, '\\$&')}`);
  let display: string | undefined;
  for (const rule of rules) {
    if (!tokens.includes(rule.selector)) continue;
    if (rule.minRem !== null && width < rule.minRem * 16) continue;
    display = rule.display;
  }
  return display;
}

const hiddenByCss = (element: Element) => {
  for (let node: Element | null = element; node; node = node.parentElement)
    if (cssDisplay(node.getAttribute('class') ?? '', viewport) === 'none')
      return true;
  return false;
};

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

const rectList = (rects: DOMRect[]): DOMRectList =>
  Object.assign(rects, { item: (index: number) => rects[index] ?? null });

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
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: fonts,
  });
  Object.defineProperty(window, 'scrollY', {
    configurable: true,
    get: () => scroll,
  });
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => visibility,
  });
  vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function (
    this: Element,
  ) {
    return rectList(hiddenByCss(this) ? [] : [rect(0, 1)]);
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: Element) {
      rectCalls.push({ element: this, hidden: hiddenByCss(this) });
      const cards = this.closest('[data-list-presentation="cards"]');
      return cards
        ? rect(layout.cardsTop - scroll, layout.cardsWidth)
        : rect(layout.tableTop - scroll, layout.tableWidth);
    },
  );
}

beforeAll(async () => {
  const require = createRequire(import.meta.url);
  const html = renderToString(list());
  const classes = new Set(
    [...html.matchAll(/class="([^"]*)"/g)].flatMap((m) =>
      (m[1] ?? '').split(/\s+/),
    ),
  );
  const compiler = await compile('@import "tailwindcss";', {
    base: process.cwd(),
    loadStylesheet: async (id, base) => {
      const path = id.startsWith('tailwindcss')
        ? require.resolve(id === 'tailwindcss' ? 'tailwindcss/index.css' : id)
        : resolve(base, id);
      return { path, base: dirname(path), content: readFileSync(path, 'utf8') };
    },
  });
  rules = parseRules(compiler.build([...classes]));
});

let root: Root | undefined;
let host: HTMLElement | undefined;

beforeEach(() => {
  viewport = 1440;
  scroll = 0;
  visibility = 'visible';
  Object.assign(layout, {
    tableTop: 120,
    cardsTop: 90,
    tableWidth: 1000,
    cardsWidth: 380,
  });
  mediaListeners.clear();
  frames.clear();
  rectCalls.length = 0;
  FakeResizeObserver.instances = [];
  installBrowser();
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});

const extra = (tag = 'div') => {
  const element = document.createElement(tag);
  element.setAttribute('data-test-extra', '');
  return element;
};

afterEach(() => {
  for (const element of document.body.querySelectorAll('[data-test-extra]'))
    element.remove();
  root?.unmount();
  host?.remove();
  root = undefined;
  host = undefined;
  cleanup();
  Reflect.deleteProperty(document, 'fonts');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const parseHtml = (html: string) => {
  const element = document.createElement('div');
  element.innerHTML = html;
  return element;
};
const origin = (container: Element) =>
  container
    .querySelector('[data-list-origin]')
    ?.getAttribute('data-list-origin');
const presentations = (container: Element) =>
  [...container.querySelectorAll('[data-list-presentation]')].map((element) =>
    element.getAttribute('data-list-presentation'),
  );

async function hydrateAt(width: number) {
  viewport = width;
  host = document.createElement('div');
  document.body.append(host);
  host.innerHTML = renderToString(list());
  const before = {
    table: host.querySelector('[data-list-presentation="table"]'),
    cards: host.querySelector('[data-list-presentation="cards"]'),
    rows: [...host.querySelectorAll('tbody > tr')],
    items: [...host.querySelectorAll('ul[data-list-presentation] > li')],
  };
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  await act(async () => {
    root = hydrateRoot(host!, list());
  });
  expect(errors).not.toHaveBeenCalled();
  return before;
}

const visibleColumns = (row: Element, width: number) =>
  [...row.children].filter(
    (cell) => cssDisplay(cell.getAttribute('class') ?? '', width) !== 'none',
  ).length;

describe('candidate list bootstrap: SSR markup [CAND-04, PERF-02/03/05]', () => {
  const html = renderToString(list());

  it('contains the allowed page data in both presentations', () => {
    const dom = parseHtml(html);
    for (const name of ['table', 'cards']) {
      const text =
        dom.querySelector(`[data-list-presentation="${name}"]`)?.textContent ??
        '';
      for (const item of ITEMS) expect(text).toContain(item.fullName);
      for (const part of [
        'Тестова роль 1 · Тестова компанія',
        'V-0001 · Тестова вакансія',
        'Друга вакансія',
        copy.stages.PROBATION,
        copy.stages.PROBATION_FAILED,
        'Тестовий відповідальний',
        copy.sources.REFERRAL,
        'Четвертий',
        '06.12.2026',
        copy.list.badge.pool,
      ])
        expect(text, `${name}: ${part}`).toContain(part);
    }
    const withoutLinks = html.replace(/href="[^"]*"/g, '');
    expect(withoutLinks).not.toContain(ITEMS[0]!.id);
    expect(html).not.toContain(ITEMS[0]!.applications[0]!.id);
  });

  it('adds no ids, live regions, controls or tab stops and exactly one card link per row and card', () => {
    const dom = parseHtml(html);
    expect(dom.querySelectorAll('[id]')).toHaveLength(0);
    expect(
      dom.querySelectorAll(
        '[aria-live], [role="status"], [role="alert"], [role="log"]',
      ),
    ).toHaveLength(0);
    expect(
      dom.querySelectorAll(
        'button, input, select, textarea, [tabindex], [contenteditable], [onclick]',
      ),
    ).toHaveLength(0);
    const links = [...dom.querySelectorAll('a')];
    expect(links).toHaveLength(ITEMS.length * 2);
    for (const link of links)
      expect(link.getAttribute('href')).toBe(
        `/candidates/${ITEMS.find((item) => link.textContent === item.fullName)!.id}`,
      );
    for (const row of dom.querySelectorAll(
      'tbody > tr, [data-list-presentation="cards"] > li',
    ))
      expect(row.querySelectorAll('a')).toHaveLength(1);
  });

  it('uses native table semantics and a labelled list with positions', () => {
    const dom = parseHtml(html);
    const table = dom.querySelector('table')!;
    expect(table.getAttribute('aria-rowcount')).toBe('4');
    expect(table.querySelector('caption')?.textContent).toBe(copy.list.caption);
    expect(table.querySelectorAll('thead th[scope="col"]')).toHaveLength(6);
    expect(
      [...table.querySelectorAll('tbody > tr')].map((row) =>
        row.getAttribute('aria-rowindex'),
      ),
    ).toEqual(['2', '3', '4']);
    expect(table.querySelectorAll('tbody th[scope="row"]')).toHaveLength(3);
    const cards = dom.querySelector('[data-list-presentation="cards"]')!;
    expect(cards.getAttribute('aria-label')).toBe(copy.list.caption);
    expect(
      [...cards.children].map((li) => [
        li.getAttribute('aria-posinset'),
        li.getAttribute('aria-setsize'),
      ]),
    ).toEqual([
      ['1', '3'],
      ['2', '3'],
      ['3', '3'],
    ]);
  });

  it('shows exactly one presentation at every width, including fractional ones around md', () => {
    const dom = parseHtml(html);
    const table = dom.querySelector('[data-list-presentation="table"]')!;
    const cards = dom.querySelector('[data-list-presentation="cards"]')!;
    for (const [width, expected] of [
      [320, 'cards'],
      [390, 'cards'],
      [767, 'cards'],
      [767.5, 'cards'],
      [767.99, 'cards'],
      [768, 'table'],
      [1279.5, 'table'],
      [1440, 'table'],
    ] as const) {
      expect(
        cssDisplay(table.getAttribute('class')!, width) !== 'none',
        `table at ${width}`,
      ).toBe(expected === 'table');
      expect(
        cssDisplay(cards.getAttribute('class')!, width) !== 'none',
        `cards at ${width}`,
      ).toBe(expected === 'cards');
    }
  });

  it('keeps the header and every row at 4 visible columns below xl and 6 from xl', () => {
    const table = parseHtml(html).querySelector('table')!;
    const rows = [...table.querySelectorAll('tr')];
    expect(rows).toHaveLength(4);
    for (const [width, columns] of [
      [768, 4],
      [1279, 4],
      [1279.5, 4],
      [1280, 6],
      [1440, 6],
    ] as const)
      for (const row of rows)
        expect(visibleColumns(row, width), `${width}`).toBe(columns);
  });

  it('owns a fixed layout with explicit first-row widths whose sums match the minimum widths', () => {
    const table = parseHtml(html).querySelector('table')!;
    const tokens = table.getAttribute('class')!.split(/\s+/);
    expect(tokens).toContain('table-fixed');
    expect(table.querySelector('col, colgroup')).toBeNull();
    const widths = [1, 2, 3, 4, 5, 6].map((column) => {
      const token = tokens.find((candidate) =>
        candidate.startsWith(`[&_thead_th:nth-child(${column})]:w-[`),
      );
      return Number(/w-\[([\d.]+)rem\]/.exec(token ?? '')?.[1]);
    });
    expect(widths.every(Number.isFinite)).toBe(true);
    const sum = (indexes: number[]) =>
      indexes.reduce((total, index) => total + widths[index]!, 0);
    expect(tokens).toContain(`min-w-[${sum([0, 1, 2, 5])}rem]`);
    expect(tokens).toContain(`xl:min-w-[${sum([0, 1, 2, 3, 4, 5])}rem]`);
    expect(
      parseHtml(html)
        .querySelector('[data-list-presentation="table"]')
        ?.getAttribute('class'),
    ).toContain('overflow-x-auto');
  });
});

describe('candidate list hydration and pruning [CAND-04, PERF-02/03/05]', () => {
  it('keeps the visible mobile nodes and prunes the hidden table', async () => {
    const before = await hydrateAt(390);
    expect(before.table).not.toBeNull();
    expect(presentations(host!)).toEqual(['cards']);
    expect(host!.querySelector('[data-list-presentation="cards"]')).toBe(
      before.cards,
    );
    const after = [
      ...host!.querySelectorAll('ul[data-list-presentation] > li'),
    ];
    expect(after).toHaveLength(ITEMS.length);
    after.forEach((item, index) => expect(item).toBe(before.items[index]));
    expect(origin(host!)).toBe(String(layout.cardsTop));
  });

  it('keeps the visible desktop nodes and prunes the hidden cards', async () => {
    const before = await hydrateAt(1440);
    expect(before.cards).not.toBeNull();
    expect(presentations(host!)).toEqual(['table']);
    expect(host!.querySelector('[data-list-presentation="table"]')).toBe(
      before.table,
    );
    const after = [...host!.querySelectorAll('tbody > tr')];
    expect(after).toHaveLength(ITEMS.length);
    after.forEach((row, index) => expect(row).toBe(before.rows[index]));
    expect(origin(host!)).toBe(String(layout.tableTop));
  });

  it('never measures a hidden node while hydrating, pruning or sampling', async () => {
    await hydrateAt(390);
    await flushFrame();
    expect(rectCalls.length).toBeGreaterThan(0);
    expect(rectCalls.filter((call) => call.hidden)).toEqual([]);
    rectCalls.length = 0;
    await setViewport(1440);
    await flushFrame();
    expect(rectCalls.length).toBeGreaterThan(0);
    expect(rectCalls.filter((call) => call.hidden)).toEqual([]);
  });

  it('renders one presentation on a client-only mount and switches at the breakpoint without a gap', async () => {
    viewport = 768;
    render(list());
    expect(presentations(document.body)).toEqual(['table']);
    for (const [width, expected, top] of [
      [767.5, 'cards', layout.cardsTop],
      [768, 'table', layout.tableTop],
      [1279.5, 'table', layout.tableTop],
      [1280, 'table', layout.tableTop],
      [767, 'cards', layout.cardsTop],
    ] as const) {
      await setViewport(width);
      expect(presentations(document.body), `${width}`).toEqual([expected]);
      expect(origin(document.body)).toBe(String(top));
    }
  });

  it('server-renders every row with no spacers for a short and a long list', () => {
    const many = Array.from({ length: 120 }, (_, index) =>
      makeItem(index + 10, { applications: [], tags: [] }),
    );
    const shape = (items: readonly CandidateListItem[]) => {
      const container = parseHtml(renderToString(list(items)));
      return {
        rows: container.querySelectorAll('tbody > tr').length,
        cards: container.querySelectorAll('ul[data-list-presentation] > li')
          .length,
        spacers: container.querySelectorAll('[style*="height"]').length,
        last: [...container.querySelectorAll('tbody > tr')]
          .at(-1)
          ?.getAttribute('data-index'),
      };
    };
    expect(shape(ITEMS)).toEqual({
      rows: ITEMS.length,
      cards: ITEMS.length,
      spacers: 0,
      last: String(ITEMS.length - 1),
    });
    expect(shape(many)).toEqual({
      rows: 120,
      cards: 120,
      spacers: 0,
      last: '119',
    });
  });
});

async function settle(limit = 100) {
  let ran = 0;
  while (frames.size > 0 && ran < limit) {
    await flushFrame();
    ran += 1;
  }
  return ran;
}
const width = () =>
  document.body
    .querySelector('[data-list-width]')
    ?.getAttribute('data-list-width');

describe('candidate list origin tracking [PERF-02/03]', () => {
  it('reports the first measurement synchronously and movement without a document resize', async () => {
    render(list());
    expect(origin(document.body)).toBe('120');
    expect(width()).toBe('1000');
    layout.tableTop = 180;
    expect(origin(document.body)).toBe('120');
    await flushFrame();
    expect(origin(document.body)).toBe('180');
    layout.tableWidth = 900;
    await flushFrame();
    expect(width()).toBe('900');
  });

  it('is independent of the window scroll position and requests no frame for scrolling', async () => {
    render(list());
    await settle();
    scroll = 400;
    await act(async () => {
      window.dispatchEvent(new Event('scroll'));
    });
    expect(frames.size).toBe(0);
    await flushFrame();
    expect(origin(document.body)).toBe('120');
  });

  it('stops and restarts the burst with document visibility and on unmount', async () => {
    const { unmount } = render(list());
    expect(frames.size).toBe(1);
    visibility = 'hidden';
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(frames.size).toBe(0);
    layout.tableTop = 150;
    await act(async () => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(frames.size).toBe(0);
    expect(origin(document.body)).toBe('120');
    visibility = 'visible';
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(origin(document.body)).toBe('150');
    expect(frames.size).toBe(1);
    unmount();
    expect(frames.size).toBe(0);
    const calls = rectCalls.length;
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await flushFrame();
    expect(frames.size).toBe(0);
    expect(rectCalls.length).toBe(calls);
  });

  it('leaves exactly one burst and one observer set after a StrictMode double mount', () => {
    const { unmount } = render(createElement(StrictMode, null, list()));
    expect(frames.size).toBe(1);
    expect(trackerObservers()).toHaveLength(1);
    unmount();
    expect(frames.size).toBe(0);
    expect(liveResizeObservers()).toHaveLength(0);
  });
});

describe('candidate list event-driven bursts [PERF-02/03/05]', () => {
  const triggers: [string, () => Promise<void> | void][] = [
    [
      'an upstream size change',
      async () => {
        const above = await insertAbove();
        await fireTracker({ target: above, width: 500 });
      },
    ],
    [
      'a root width change',
      () => fireTracker({ target: listRoot(), width: 900 }),
    ],
    [
      'a window resize',
      () =>
        act(() => {
          window.dispatchEvent(new Event('resize'));
        }),
    ],
    [
      'a font load',
      () =>
        act(() => {
          fonts.dispatchEvent(new Event('loadingdone'));
        }),
    ],
  ];
  const insertAbove = async () => {
    const element = extra();
    await act(async () => {
      document.body.prepend(element);
      await Promise.resolve();
    });
    return element;
  };

  it('runs a burst until the geometry is stable for three frames, then requests no frame', async () => {
    render(list());
    expect(await settle()).toBe(3);
    expect(frames.size).toBe(0);
    const calls = rectCalls.length;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(frames.size).toBe(0);
    expect(rectCalls.length).toBe(calls);
  });

  it('keeps sampling while the geometry still moves and restarts the stability count', async () => {
    render(list());
    for (let step = 1; step <= 5; step += 1) {
      layout.tableTop = 120 + step * 10;
      await flushFrame();
      expect(frames.size).toBe(1);
    }
    expect(origin(document.body)).toBe('170');
    expect(await settle()).toBe(3);
  });

  it('caps a burst at 30 frames when the geometry never settles', async () => {
    render(list());
    let ran = 0;
    while (frames.size > 0 && ran < 100) {
      layout.tableTop += 5;
      await flushFrame();
      ran += 1;
    }
    expect(ran).toBe(30);
    expect(frames.size).toBe(0);
  });

  it.each(triggers)(
    'starts a burst on %s and then goes idle',
    async (_name, fire) => {
      render(list());
      await settle();
      expect(frames.size).toBe(0);
      layout.tableTop = 260;
      await fire();
      expect(origin(document.body)).toBe('260');
      expect(frames.size).toBe(1);
      layout.tableTop = 275;
      await flushFrame();
      expect(origin(document.body)).toBe('275');
      expect(await settle()).toBe(3);
      expect(frames.size).toBe(0);
    },
  );

  it('starts a burst on a presentation change', async () => {
    render(list());
    await settle();
    layout.cardsTop = 77;
    await setViewport(390);
    expect(origin(document.body)).toBe('77');
    expect(frames.size).toBe(1);
    expect(await settle()).toBe(3);
  });

  it('observes the list root and the preceding siblings along the ancestor chain, not following ones or the body', async () => {
    const above = extra('header');
    const aboveParent = extra();
    const wrapper = extra('main');
    const below = extra('footer');
    document.body.append(above, wrapper, below);
    wrapper.append(aboveParent);
    const { container } = render(list(), {
      container: wrapper.appendChild(document.createElement('section')),
    });
    const listRoot = container.querySelector('[data-list-origin]')!;
    const [observer] = trackerObservers();
    expect(trackerObservers()).toHaveLength(1);
    const observed = [...observer!.observed];
    expect(observed).toContain(listRoot);
    expect(observed).toContain(aboveParent);
    expect(observed).toContain(above);
    expect(observed).not.toContain(below);
    expect(observed).not.toContain(document.body);
    expect(observed).not.toContain(container);
  });

  it('observes an element inserted above after mount and starts a burst when it resizes', async () => {
    render(list());
    await settle();
    const [observer] = trackerObservers();
    const before = observer!.observeCalls.length;
    const inserted = await insertAbove();
    expect(observer!.observed.has(inserted)).toBe(true);
    expect(observer!.observeCalls.slice(before)).toEqual([inserted]);
    await settle();
    layout.tableTop = 300;
    await fireTracker({ target: inserted, width: 500 });
    expect(origin(document.body)).toBe('300');
    expect(frames.size).toBe(1);
  });

  it('ignores a root resize that keeps its width (spacer and row height changes)', async () => {
    render(list());
    await fireTracker({ target: listRoot(), width: 1000 });
    await settle();
    await fireTracker({ target: listRoot(), width: 1000 });
    expect(frames.size).toBe(0);
    layout.tableWidth = 900;
    await fireTracker({ target: listRoot(), width: 900 });
    expect(frames.size).toBe(1);
    expect(width()).toBe('900');
  });

  it('does not sample synchronously for an inserted element: the first burst frame does', async () => {
    render(list());
    await settle();
    layout.tableTop = 260;
    const calls = rectCalls.length;
    await insertAbove();
    expect(rectCalls.length).toBe(calls);
    expect(origin(document.body)).toBe('120');
    expect(frames.size).toBe(1);
    await flushFrame();
    expect(origin(document.body)).toBe('260');
    expect(await settle()).toBe(3);
  });

  it('restarts the 30-frame cap when a trigger arrives during a burst', async () => {
    render(list());
    const move = async () => {
      layout.tableTop += 5;
      await flushFrame();
    };
    for (let frame = 1; frame <= 29; frame += 1) {
      await move();
      expect(frames.size).toBe(1);
    }
    await act(async () => {
      window.dispatchEvent(new Event('resize'));
    });
    for (let frame = 1; frame <= 29; frame += 1) {
      await move();
      expect(frames.size).toBe(1);
    }
    await move();
    expect(frames.size).toBe(0);
  });

  it('releases every observer and listener on unmount and ignores later triggers', async () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const fontAdd = vi.spyOn(fonts, 'addEventListener');
    const fontRemove = vi.spyOn(fonts, 'removeEventListener');
    const mutationDisconnect = vi.spyOn(
      MutationObserver.prototype,
      'disconnect',
    );
    const { unmount } = render(list());
    await settle();
    expect(trackerObservers()).toHaveLength(1);
    unmount();
    expect(liveResizeObservers()).toHaveLength(0);
    expect(mutationDisconnect).toHaveBeenCalled();
    const registered = (spy: typeof add, name: string) =>
      spy.mock.calls.filter(([type]) => type === name).map(([, fn]) => fn);
    expect(registered(remove, 'resize')).toEqual(registered(add, 'resize'));
    expect(fontRemove.mock.calls.map(([, fn]) => fn)).toEqual(
      fontAdd.mock.calls.map(([, fn]) => fn),
    );
    const calls = rectCalls.length;
    await act(async () => {
      window.dispatchEvent(new Event('resize'));
      fonts.dispatchEvent(new Event('loadingdone'));
      document.body.prepend(extra());
      await Promise.resolve();
    });
    expect(frames.size).toBe(0);
    expect(rectCalls.length).toBe(calls);
  });
});

describe('useCandidatesListLayout callback [PERF-02/03]', () => {
  type Change = (next: ListGeometry, previous: ListGeometry | null) => void;
  function Probe({ onChange }: { onChange: Change }): ReactElement {
    const ref = useRef<HTMLDivElement>(null);
    useCandidatesListLayout(ref, 'table', onChange);
    return createElement(
      'div',
      { ref },
      createElement(
        'div',
        { 'data-list-presentation': 'table' },
        createElement('table', null, createElement('tbody')),
      ),
    );
  }

  it('reports the first sample before any frame and always calls the latest callback', async () => {
    const first = vi.fn<Change>();
    const second = vi.fn<Change>();
    const { rerender } = render(createElement(Probe, { onChange: first }));
    expect(first).toHaveBeenCalledTimes(1);
    expect(first).toHaveBeenLastCalledWith({ origin: 120, width: 1000 }, null);
    rerender(createElement(Probe, { onChange: second }));
    layout.tableTop = 200;
    await flushFrame();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenLastCalledWith(
      { origin: 200, width: 1000 },
      { origin: 120, width: 1000 },
    );
  });

  it('ignores sub-pixel jitter and unchanged frames', async () => {
    const onChange = vi.fn<Change>();
    render(createElement(Probe, { onChange }));
    layout.tableTop = 120 + 1e-9;
    await flushFrame();
    await flushFrame();
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
