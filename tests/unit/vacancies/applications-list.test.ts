import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { createElement } from 'react';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { loadWindowVirtualizer } from '@/components/candidates/use-candidates-list-layout';
import { VacancyApplicationsList } from '@/components/vacancies/vacancy-applications-list';
import {
  vacancyApplicationItemSchema,
  type VacancyApplicationItem,
} from '@/lib/schemas/vacancy-application';
import messages from '@/messages/uk.json';

const HEIGHT = 80;
const ORIGIN = 120;
const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const item = (n: number, linked = true): VacancyApplicationItem =>
  vacancyApplicationItemSchema.parse({
    id: uuid(n),
    candidate: {
      id: linked ? uuid(100000 + n) : null,
      number: String(n),
      fullName: `Кандидат ${n}`,
    },
    stage: 'NEW',
    owner: { id: uuid(900000), fullName: 'Відповідальний', isActive: true },
    lastActivityAt: '2026-12-06T09:00:00.000Z',
  });
const items = (count: number, unlinked: readonly number[] = []) =>
  Array.from({ length: count }, (_, index) =>
    item(index + 1, !unlinked.includes(index + 1)),
  );

let scroll = 0;
const frames = new Map<number, FrameRequestCallback>();
let nextFrame = 1;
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

beforeEach(() => {
  scroll = 0;
  frames.clear();
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: true,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(nextFrame, callback);
    return nextFrame++;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Object.defineProperty(window, 'scrollY', {
    configurable: true,
    get: () => scroll,
  });
  Object.defineProperty(window, 'innerHeight', {
    configurable: true,
    value: 800,
  });
  vi.spyOn(window, 'scrollTo').mockImplementation((...args: unknown[]) => {
    scroll = Number(args[1] ?? 0);
  });
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(
    function (this: HTMLElement) {
      return this.hasAttribute('data-index') ? HEIGHT : 0;
    },
  );
  vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(
    () => [rect(0, 1)] as unknown as DOMRectList,
  );
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: Element) {
      return rect(this.tagName === 'UL' ? ORIGIN - scroll : 0, 900);
    },
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const tree = (rows: readonly VacancyApplicationItem[], hasMore = false) =>
  createElement(NextIntlClientProvider, {
    locale: 'uk',
    timeZone: 'Europe/Kyiv',
    messages,
    children: createElement(VacancyApplicationsList, { items: rows, hasMore }),
  });
const mounted = () =>
  screen.getAllByRole('listitem').map((row) => Number(row.dataset.index));
const link = (n: number) =>
  document.querySelector<HTMLAnchorElement>(
    `a[href^="/candidates/${uuid(100000 + n)}?"]`,
  );
const scrollTo = (top: number) =>
  act(async () => {
    scroll = top;
    fireEvent.scroll(window);
    await Promise.resolve();
  });

beforeAll(async () => void (await loadWindowVirtualizer()));

describe('vacancy applications list', () => {
  it('renders every row of a short list', () => {
    render(tree(items(100)));
    expect(mounted()).toHaveLength(100);
    expect(
      screen.getAllByRole('listitem')[99]!.getAttribute('aria-setsize'),
    ).toBe('100');
  });

  it('keeps the DOM bounded for a long list and keeps the first and last links reachable', () => {
    const view = render(tree(items(25), true));
    view.rerender(tree(items(10_000), true));
    expect(screen.getAllByRole('listitem').length).toBeLessThan(40);
    expect(link(1)).not.toBeNull();
    expect(link(10_000)).not.toBeNull();
    expect(
      screen.getAllByRole('listitem')[0]!.getAttribute('aria-setsize'),
    ).toBe('-1');
  });

  it('mounts the previous and next links of the focused row so Tab never skips one', async () => {
    render(tree(items(400, [31, 32])));
    await scrollTo(ORIGIN + 29 * HEIGHT);
    await act(async () => link(30)!.focus());
    expect(link(29)).not.toBeNull();
    expect(link(33)).not.toBeNull();
    await scrollTo(ORIGIN + 300 * HEIGHT);
    expect(document.activeElement).toBe(link(30));
    expect(link(29)).not.toBeNull();
    expect(link(33)).not.toBeNull();
    await act(async () => link(33)!.focus());
    expect(link(34)).not.toBeNull();
    expect(screen.getAllByRole('listitem').length).toBeLessThan(60);
  });

  it('walks every link of a long list in order', async () => {
    render(tree(items(140)));
    await act(async () => link(1)!.focus());
    for (let n = 2; n <= 140; n += 1) {
      const next = link(n);
      expect(next, `link ${n}`).not.toBeNull();
      await act(async () => next!.focus());
    }
  });

  it('appends past the window limit without scrolling or remounting the rows on screen', async () => {
    const view = render(tree(items(100), true));
    await scrollTo(ORIGIN + 50 * HEIGHT);
    const before = link(51);
    vi.mocked(window.scrollTo).mockClear();
    view.rerender(tree(items(125), true));
    expect(link(51)).toBe(before);
    expect(window.scrollTo).not.toHaveBeenCalled();
    expect(screen.getAllByRole('listitem').length).toBeLessThan(60);
  });
});
