'use client';

import { useRef, useState, type RefObject } from 'react';
import type { PolygraphAccess } from './candidate-polygraph';

export function usePolygraphDialog<Action extends string>(
  access: PolygraphAccess,
  status: RefObject<HTMLElement | null>,
) {
  const [open, setOpen] = useState<{
    action: Action;
    version: number;
    isCurrent: () => boolean;
  } | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const finished = useRef(false);
  const [stale, setStale] = useState(false);
  const finish = () => {
    finished.current = true;
    setOpen(null);
    status.current?.focus();
  };
  return {
    open: open?.isCurrent() ? open : null,
    stale,
    show: (action: Action, version: number, from: HTMLElement) => {
      if (!access.enabled()) return;
      opener.current = from;
      finished.current = false;
      setStale(false);
      setOpen({ action, version, ...access.capture() });
    },
    onClose: () => setOpen(null),
    onDone: finish,
    onStale: () => {
      setStale(true);
      finish();
    },
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      if (!finished.current && opener.current?.isConnected)
        opener.current.focus();
      else status.current?.focus();
    },
  };
}
