import { useEffect, useRef } from 'react';

const INPUT_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;

export function useArrivalInput(arrival: string | null) {
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (arrival === null) return;
    const stop = () => {
      for (const type of INPUT_EVENTS)
        window.removeEventListener(type, finish, true);
    };
    function finish() {
      handled.current = arrival;
      stop();
    }
    for (const type of INPUT_EVENTS)
      window.addEventListener(type, finish, true);
    return stop;
  }, [arrival]);
  return handled;
}
