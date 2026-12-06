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
  for (const presentation of root.querySelectorAll<HTMLElement>(
    '[data-list-presentation]',
  )) {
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

/**
 * Visible list body top (document coordinates) and available width; null until the first layout-effect sample.
 * Content above the list can move without any document resize, so the origin is sampled once per frame
 * (paused while the document is hidden); its runtime cost is unmeasured.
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
    const sample = () => {
      const element = root.current;
      const next = element ? visibleGeometry(element) : null;
      const previous = last.current;
      if (!next || (previous && !moved(previous, next))) return;
      last.current = next;
      setGeometry(next);
      callback.current?.(next, previous);
    };
    const tick = () => {
      sample();
      frame = requestAnimationFrame(tick);
    };
    const start = () => {
      if (frame === null && document.visibilityState !== 'hidden')
        frame = requestAnimationFrame(tick);
    };
    const stop = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') return stop();
      sample();
      start();
    };
    sample();
    start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [root, presentation]);

  return geometry;
}
