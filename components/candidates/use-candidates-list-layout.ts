'use client';

import {
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from 'react';

export type ListPresentation = 'table' | 'cards';
/** `both` is the server and first hydration render: CSS shows exactly one of them. */
export type RenderedPresentations = ListPresentation | 'both';

export interface ListGeometry {
  readonly origin: number;
  readonly width: number;
}

/** Same range as Tailwind `md` (`width >= 48rem`), so no fractional width falls between the CSS gates. */
const TABLE_QUERY = '(min-width: 48rem)';
const EPSILON = 0.01;

const subscribe = (changed: () => void) => {
  const media = window.matchMedia?.(TABLE_QUERY);
  media?.addEventListener('change', changed);
  return () => media?.removeEventListener('change', changed);
};
// `matchMedia` is missing in jsdom: such a test environment is the desktop presentation.
const snapshot = (): ListPresentation =>
  (window.matchMedia?.(TABLE_QUERY).matches ?? true) ? 'table' : 'cards';

/** The server snapshot keeps both presentations so hydration matches; afterwards only the CSS-visible one stays mounted. */
export const useListPresentation = (): RenderedPresentations =>
  useSyncExternalStore(subscribe, snapshot, () => 'both');

/** Hidden presentations are skipped: a `display: none` subtree has no client rects. */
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

/** Frames in a row without a geometry change that end a burst, and the hard cap that bounds a burst. */
const STABLE_FRAMES = 3;
const MAX_BURST_FRAMES = 30;

/** The list root plus the preceding siblings of every ancestor up to `document.body`: what can push the list origin by size. */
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

/**
 * Visible list body top (document coordinates) and available width, sampled in short rAF bursts after a trigger so an idle page requests no frames.
 * Limit: movement that changes no element size and no ancestor child list (transform, position/top, margins, a late style change on a sibling above) is not detected until the next trigger.
 */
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

    const resizes =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(trigger);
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
