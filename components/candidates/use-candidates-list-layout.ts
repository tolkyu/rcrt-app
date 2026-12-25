'use client';

import type { Range, Virtualizer } from '@tanstack/react-virtual';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from 'react';
import type * as windowVirtualizer from './window-virtualizer';
import type { WindowVirtualizerOptions } from './window-virtualizer';

export type ListPresentation = 'table' | 'cards';
export type RenderedPresentations = ListPresentation | 'both';

export interface ListGeometry {
  readonly origin: number;
  readonly width: number;
}

const TABLE_QUERY = '(min-width: 48rem)';
const EPSILON = 0.01;

const subscribe = (changed: () => void) => {
  const media = window.matchMedia?.(TABLE_QUERY);
  media?.addEventListener('change', changed);
  return () => media?.removeEventListener('change', changed);
};
const snapshot = (): ListPresentation =>
  (window.matchMedia?.(TABLE_QUERY).matches ?? true) ? 'table' : 'cards';

export const useListPresentation = (): RenderedPresentations =>
  useSyncExternalStore(subscribe, snapshot, () => 'both');

function visibleGeometry(root: HTMLElement): ListGeometry | null {
  for (const presentation of root.children) {
    if (presentation.getClientRects().length === 0) continue;
    const body = presentation.querySelector('tbody') ?? presentation;
    return {
      origin: body.getBoundingClientRect().top + window.scrollY,
      width: presentation.getBoundingClientRect().width,
    };
  }
  return null;
}

const moved = (a: ListGeometry, b: ListGeometry) =>
  Math.abs(a.origin - b.origin) > EPSILON ||
  Math.abs(a.width - b.width) > EPSILON;

const STABLE_FRAMES = 3;
const MAX_BURST_FRAMES = 30;

function upstreamElements(root: HTMLElement): Element[] {
  const elements: Element[] = [root];
  for (
    let node: Element | null = root;
    node && node !== document.body;
    node = node.parentElement
  )
    for (
      let sibling = node.previousElementSibling;
      sibling;
      sibling = sibling.previousElementSibling
    )
      elements.push(sibling);
  return elements;
}

export function useCandidatesListLayout(
  root: RefObject<HTMLElement | null>,
  presentation: RenderedPresentations,
  onChange?: (next: ListGeometry, previous: ListGeometry | null) => void,
): ListGeometry | null {
  const [geometry, setGeometry] = useState<ListGeometry | null>(null);
  const last = useRef<ListGeometry | null>(null);
  const callback = useRef(onChange);
  useLayoutEffect(() => {
    callback.current = onChange;
  });

  useLayoutEffect(() => {
    let frame: number | null = null;
    let stable = 0;
    let burstFrames = 0;
    const sample = () => {
      const element = root.current;
      const next = element ? visibleGeometry(element) : null;
      const previous = last.current;
      if (!next || (previous && !moved(previous, next))) return false;
      last.current = next;
      setGeometry(next);
      callback.current?.(next, previous);
      return true;
    };
    const tick = () => {
      frame = null;
      burstFrames += 1;
      stable = sample() ? 0 : stable + 1;
      if (stable < STABLE_FRAMES && burstFrames < MAX_BURST_FRAMES)
        frame = requestAnimationFrame(tick);
    };
    const burst = () => {
      stable = 0;
      burstFrames = 0;
      if (frame === null && document.visibilityState !== 'hidden')
        frame = requestAnimationFrame(tick);
    };
    const trigger = () => {
      if (document.visibilityState === 'hidden') return;
      sample();
      burst();
    };
    const stop = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
    };
    const onVisibility = () =>
      document.visibilityState === 'hidden' ? stop() : trigger();

    let rootWidth: number | null = null;
    const resizes =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver((entries) => {
            let relevant = false;
            for (const entry of entries) {
              if (entry.target !== root.current) relevant = true;
              else if (
                rootWidth === null ||
                Math.abs(entry.contentRect.width - rootWidth) > EPSILON
              ) {
                relevant = true;
                rootWidth = entry.contentRect.width;
              }
            }
            if (relevant) trigger();
          });
    const watched = new Set<Element>();
    const watchSizes = () => {
      if (!resizes) return;
      const element = root.current;
      const next = new Set(element ? upstreamElements(element) : []);
      for (const old of watched)
        if (!next.has(old)) {
          resizes.unobserve(old);
          watched.delete(old);
        }
      for (const added of next)
        if (!watched.has(added)) {
          resizes.observe(added);
          watched.add(added);
        }
    };
    const inserts =
      typeof MutationObserver === 'undefined'
        ? null
        : new MutationObserver(() => {
            watchSizes();
            burst();
          });
    for (
      let node = root.current?.parentElement ?? null;
      node && node !== document.documentElement;
      node = node.parentElement
    )
      inserts?.observe(node, { childList: true });

    sample();
    watchSizes();
    burst();
    window.addEventListener('resize', trigger);
    document.fonts?.addEventListener('loadingdone', trigger);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      resizes?.disconnect();
      inserts?.disconnect();
      window.removeEventListener('resize', trigger);
      document.fonts?.removeEventListener('loadingdone', trigger);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [root, presentation]);

  return geometry;
}

const ALL_ROWS_LIMIT = 100;
const NOT_PINNED: readonly number[] = [];
const OVERSCAN = 8;
const ESTIMATE: Record<RenderedPresentations, number> = {
  both: 120,
  table: 120,
  cards: 240,
};

export type ListPart =
  | { readonly kind: 'row'; readonly index: number }
  | { readonly kind: 'space'; readonly key: string; readonly height: number };

export interface VirtualRows {
  readonly parts: readonly ListPart[];
  readonly measureRef: (element: HTMLElement | null) => void;
}

const rowsOf = (element: HTMLElement | null) =>
  element?.querySelectorAll<HTMLElement>('[data-index]') ?? [];

function meanRowHeight(element: HTMLElement | null) {
  let total = 0;
  let shown = 0;
  for (const row of rowsOf(element))
    if (row.offsetHeight > 0) {
      total += row.offsetHeight;
      shown += 1;
    }
  return shown ? Math.round(total / shown) : 0;
}

function withoutScrollAdjustment<T>(
  virtual: Virtualizer<Window, HTMLElement>,
  action: () => T,
): T {
  const previous = virtual.shouldAdjustScrollPositionOnItemSizeChange;
  virtual.shouldAdjustScrollPositionOnItemSizeChange = () => false;
  try {
    return action();
  } finally {
    virtual.shouldAdjustScrollPositionOnItemSizeChange = previous;
  }
}

function scrollListTo(virtual: Virtualizer<Window, HTMLElement>, top: number) {
  window.scrollTo(0, top);
  virtual.scrollOffset = top;
}

function measureRows(
  virtual: Virtualizer<Window, HTMLElement>,
  element: HTMLElement | null,
) {
  virtual.getVirtualItems();
  withoutScrollAdjustment(virtual, () => {
    for (const row of rowsOf(element))
      if (row.offsetHeight > 0)
        virtual.resizeItem(Number(row.dataset.index), row.offsetHeight);
  });
}

type VirtualizerModule = typeof windowVirtualizer;

let core: VirtualizerModule | null = null;
let loading: Promise<VirtualizerModule | null> | null = null;

export const loadWindowVirtualizer = () =>
  (loading ??= import('./window-virtualizer').then(
    (module) => (core = module),
    () => (loading = null),
  ));

function useLazyWindowVirtualizer(options: WindowVirtualizerOptions) {
  const rerender = useReducer((turn: number) => turn + 1, 0)[1];
  const [loaded, setLoaded] = useState(() => core);
  const [held, setHeld] = useState<ReturnType<
    VirtualizerModule['createWindowVirtualizer']
  > | null>(null);
  useEffect(() => {
    if (loaded) return;
    let live = true;
    void loadWindowVirtualizer().then((module) => {
      if (live && module) setLoaded(module);
    });
    return () => {
      live = false;
    };
  }, [loaded]);
  if (loaded && !held)
    setHeld(loaded.createWindowVirtualizer(options, rerender));
  held?.update(options);
  const virtual = held?.instance ?? null;
  useLayoutEffect(() => virtual?._didMount(), [virtual]);
  useLayoutEffect(() => virtual?._willUpdate());
  return virtual;
}

export function useCandidatesVirtualRows(
  root: RefObject<HTMLElement | null>,
  ids: readonly string[],
  presentation: RenderedPresentations,
  geometry: ListGeometry | null,
  resetToTop: boolean,
  pinned: readonly number[] = NOT_PINNED,
): VirtualRows | null {
  const windowed = useRef(false);
  const listeners = useRef(new Set<() => void>());
  const subscribe = useCallback((listener: () => void) => {
    const all = listeners.current;
    all.add(listener);
    return () => void all.delete(listener);
  }, []);
  const virtualized = useSyncExternalStore(
    subscribe,
    () => windowed.current,
    () => false,
  );
  const estimate = useRef(ESTIMATE[presentation]);
  const margin = geometry?.origin ?? 0;
  const count = ids.length;
  const getItemKey = useCallback(
    (index: number) => ids[index] ?? String(index),
    [ids],
  );
  const estimateSize = useCallback(() => estimate.current, []);
  const rangeExtractor = useCallback(
    (range: Range) =>
      count <= ALL_ROWS_LIMIT
        ? Array.from({ length: count }, (_, index) => index)
        : [
            ...new Set([
              ...(core?.defaultRangeExtractor(range) ?? []),
              ...pinned,
            ]),
          ].sort((a, b) => a - b),
    [count, pinned],
  );
  const measureElement = useCallback(
    (
      element: HTMLElement,
      entry: ResizeObserverEntry | undefined,
      instance: Virtualizer<Window, HTMLElement>,
    ) => {
      const size =
        core?.measureElement<HTMLElement>(element, entry, instance) ?? 0;
      return size > 0
        ? size
        : (instance.itemSizeCache.get(
            instance.options.getItemKey(instance.indexFromElement(element)),
          ) ?? estimate.current);
    },
    [],
  );
  const virtual = useLazyWindowVirtualizer({
    count,
    estimateSize,
    getItemKey,
    overscan: OVERSCAN,
    scrollMargin: margin,
    rangeExtractor,
    measureElement,
  });

  useLayoutEffect(() => {
    if (!virtual || virtualized || !geometry || presentation === 'both') return;
    if (resetToTop && window.scrollY > geometry.origin)
      scrollListTo(virtual, geometry.origin);
    estimate.current = meanRowHeight(root.current) || estimate.current;
    virtual.measure();
    measureRows(virtual, root.current);
    windowed.current = true;
    for (const listener of listeners.current) listener();
  }, [virtualized, geometry, presentation, resetToTop, root, virtual]);

  const anchor = useRef<{ key: string; offset: number } | null>(null);
  const settled = useRef<string | null>(null);
  const layoutKey = `${presentation}:${geometry?.width}`;
  useLayoutEffect(() => {
    if (!virtual || !virtualized) return;
    const changed = settled.current !== null && settled.current !== layoutKey;
    settled.current = layoutKey;
    if (!changed) return;
    estimate.current = meanRowHeight(root.current) || estimate.current;
    virtual.measure();
    measureRows(virtual, root.current);
    virtual.getVirtualItems();
    const before = anchor.current;
    const item =
      virtual.measurementsCache[before ? ids.indexOf(before.key) : -1];
    if (before && item) {
      const top = Math.max(0, item.start - before.offset);
      if (Math.abs(top - (virtual.scrollOffset ?? window.scrollY)) > 0.5)
        scrollListTo(virtual, top);
    }
  }, [virtualized, layoutKey, virtual, ids, root]);
  useLayoutEffect(() => {
    if (!virtual || !virtualized) return;
    const offset = virtual.scrollOffset ?? 0;
    const item =
      offset >= margin ? virtual.getVirtualItemForOffset(offset) : undefined;
    anchor.current = item
      ? { key: String(item.key), offset: item.start - offset }
      : null;
  });
  const measureRef = useCallback(
    (element: HTMLElement | null) => {
      if (!virtual) return;
      if (settled.current !== null && settled.current !== layoutKey)
        withoutScrollAdjustment(virtual, () => virtual.measureElement(element));
      else virtual.measureElement(element);
    },
    [virtual, layoutKey],
  );

  useLayoutEffect(() => {
    if (!virtual) return;
    const present = new Set<unknown>(ids);
    for (const key of virtual.itemSizeCache.keys())
      if (!present.has(key)) virtual.itemSizeCache.delete(key);
  }, [ids, virtual]);

  if (!virtual || !virtualized) return null;
  const parts: ListPart[] = [];
  let offset = margin;
  for (const row of virtual.getVirtualItems()) {
    const height = Math.max(0, row.start - offset);
    if (height)
      parts.push({ kind: 'space', key: `space-${row.index}`, height });
    parts.push({ kind: 'row', index: row.index });
    offset = row.end;
  }
  const tail = Math.max(0, virtual.getTotalSize() + margin - offset);
  if (tail) parts.push({ kind: 'space', key: 'tail', height: tail });
  return { parts, measureRef };
}
