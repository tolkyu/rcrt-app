import { useEffect, useState, type RefObject } from 'react';

const SETTLE_MS = 2000;

export interface CommentsArrival {
  readonly id: string | null;
  readonly handled: RefObject<string | null>;
}

export function useCommentsArrival({ id, handled }: CommentsArrival) {
  const [section, setSection] = useState<HTMLElement | null>(null);

  useEffect(() => {
    if (!section || id === null || handled.current === id) return;
    let arrived = false;
    let timer: number | undefined;
    const heading = () => section.querySelector('h2');
    const scroll = () => {
      const newest = section.querySelector('ol > li:last-child');
      if (newest) newest.scrollIntoView({ block: 'center' });
      else heading()?.scrollIntoView({ block: 'start' });
    };
    const resized = new ResizeObserver(() => {
      if (handled.current === id) stop();
      else if (arrived) scroll();
    });
    const rendered = new MutationObserver(() => arrive());
    const stop = () => {
      rendered.disconnect();
      resized.disconnect();
      window.clearTimeout(timer);
    };
    function arrive() {
      if (handled.current === id) return stop();
      if (arrived || !section?.querySelector('ol')) return;
      arrived = true;
      rendered.disconnect();
      heading()?.focus({ preventScroll: true });
      scroll();
      resized.observe(document.body);
      timer = window.setTimeout(() => {
        handled.current = id;
        stop();
      }, SETTLE_MS);
    }
    rendered.observe(section, { childList: true, subtree: true });
    arrive();
    return stop;
  }, [section, id, handled]);

  return setSection;
}
