'use client';

import { useEffect, useRef } from 'react';
import { navigateCalendar } from './calendar-model';

const focusIfLost = (interviewId: string) => {
  const lost = () =>
    !document.activeElement || document.activeElement === document.body;
  if (!lost()) return;
  document
    .querySelector<HTMLElement>(
      `button[data-calendar-event="${interviewId}"], [data-calendar-event="${interviewId}"] button`,
    )
    ?.focus();
  if (lost())
    document
      .querySelector<HTMLElement>('[data-calendar-toolbar] button')
      ?.focus();
};

export function usePanelFocus(
  shownId: string | undefined,
  requestedId: string | undefined,
) {
  const last = useRef<string | undefined>(undefined);
  useEffect(() => {
    const closed = last.current;
    last.current = shownId;
    if (!closed || shownId) return;
    if (requestedId === closed) navigateCalendar({ event: undefined });
    setTimeout(() => focusIfLost(closed), 0);
  }, [shownId, requestedId]);
}
