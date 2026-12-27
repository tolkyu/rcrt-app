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
  const [notice, setNotice] = useState<'stale' | 'onHold' | 'notOpen' | null>(
    null,
  );
  const [writing, setWriting] = useState(false);
  const [refused, setRefused] = useState<'onHold' | 'notOpen' | null>(null);
  const finish = () => {
    finished.current = true;
    setOpen(null);
    status.current?.focus();
  };
  return {
    open: open?.isCurrent() ? open : null,
    notice,
    writing,
    onPending: (pending: boolean, refusal?: string) => {
      setWriting(pending);
      if (!pending)
        setRefused(
          refusal === 'onHold' || refusal === 'notOpen' ? refusal : null,
        );
    },
    retire: () => {
      setOpen(null);
      setNotice(refused ?? 'stale');
    },
    show: (action: Action, version: number, from: HTMLElement) => {
      if (!access.enabled()) return;
      opener.current = from;
      finished.current = false;
      setNotice(null);
      setWriting(false);
      setRefused(null);
      setOpen({ action, version, ...access.capture() });
    },
    onClose: () => setOpen(null),
    onDone: finish,
    onStale: () => {
      setNotice('stale');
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
