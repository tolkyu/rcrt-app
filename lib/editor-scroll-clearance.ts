const BREATHING_ROOM = 8;
const SIDE_MARGIN = 5;
const TOP_CHROME = '[data-app-header]';
const BOTTOM_CHROME =
  '[data-bottom-nav],[data-sticky-action-bar],[data-slot="form-page-footer"]';

type Sides = { top: number; right: number; bottom: number; left: number };
type Clearance = { threshold: Sides; margin: Sides };

const pinned = (element: Element) => {
  const { position } = getComputedStyle(element);
  return position === 'fixed' || position === 'sticky';
};

function measure(host: Element | null): Clearance {
  let top = 0;
  let bottom = 0;
  // A modal editor scrolls inside its dialog, so the page chrome behind it covers nothing.
  if (host && !host.closest('[role="dialog"]')) {
    const doc = host.ownerDocument;
    const height = doc.defaultView?.innerHeight ?? 0;
    for (const bar of doc.querySelectorAll(TOP_CHROME)) {
      const rect = bar.getBoundingClientRect();
      if (rect.height > 0 && pinned(bar)) top = Math.max(top, rect.bottom);
    }
    for (const bar of doc.querySelectorAll(BOTTOM_CHROME)) {
      const rect = bar.getBoundingClientRect();
      if (rect.height > 0 && rect.top < height && pinned(bar))
        bottom = Math.max(bottom, height - rect.top);
    }
  }
  return {
    threshold: { top, right: 0, bottom, left: 0 },
    margin: {
      top: top + BREATHING_ROOM,
      right: SIDE_MARGIN,
      bottom: bottom + BREATHING_ROOM,
      left: SIDE_MARGIN,
    },
  };
}

/**
 * ProseMirror reads `scrollThreshold`/`scrollMargin` only while it scrolls the caret into view, so getters measure the real
 * sticky header and bottom bars at that moment (they wrap and change height); one measurement serves both reads of a scroll.
 */
export function createScrollClearance(focused: () => Element | null) {
  let cached: Clearance | null = null;
  const read = () => {
    if (!cached) {
      cached = measure(focused());
      queueMicrotask(() => {
        cached = null;
      });
    }
    return cached;
  };
  const sides = (pick: (clearance: Clearance) => Sides): Sides => ({
    get top() {
      return pick(read()).top;
    },
    get right() {
      return pick(read()).right;
    },
    get bottom() {
      return pick(read()).bottom;
    },
    get left() {
      return pick(read()).left;
    },
  });
  return {
    scrollThreshold: sides((clearance) => clearance.threshold),
    scrollMargin: sides((clearance) => clearance.margin),
  };
}
