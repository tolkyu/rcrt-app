import { useEffect, useRef, useState } from 'react';

const SETTLE_MS = 2000;
const INPUT_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;

export function useCommentsArrival(arrival: string | null) {
  const [section, setSection] = useState<HTMLElement | null>(null);
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (!section || arrival === null || handled.current === arrival) return;
    let arrived = false;
    let timer: number | undefined;
    const heading = () => section.querySelector('h2');
    const scroll = () => {
      const newest = section.querySelector('ol > li:last-child');
      if (newest) newest.scrollIntoView({ block: 'center' });
      else heading()?.scrollIntoView({ block: 'start' });
    };
    const resized = new ResizeObserver(() => {
      if (arrived) scroll();
    });
    const rendered = new MutationObserver(() => arrive());
    const stop = () => {
      rendered.disconnect();
      resized.disconnect();
      window.clearTimeout(timer);
      for (const type of INPUT_EVENTS)
        window.removeEventListener(type, finish, true);
    };
    function finish() {
      handled.current = arrival;
      stop();
    }
    function arrive() {
      if (arrived || !section?.querySelector('ol')) return;
      arrived = true;
      rendered.disconnect();
      heading()?.focus({ preventScroll: true });
      scroll();
      resized.observe(document.body);
      timer = window.setTimeout(finish, SETTLE_MS);
    }
    for (const type of INPUT_EVENTS)
      window.addEventListener(type, finish, true);
    rendered.observe(section, { childList: true, subtree: true });
    arrive();
    return stop;
  }, [section, arrival]);

  return setSection;
}
