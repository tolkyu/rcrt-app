import { useRef, useState } from 'react';
import type { BonusDecision } from './bonus-decision';

export function useBonusDecision(fallback: () => void) {
  const [decision, setDecision] = useState<BonusDecision | null>(null);
  const trigger = useRef<Element | null>(null);
  return {
    decision,
    decide: (next: BonusDecision) => {
      trigger.current = document.activeElement;
      setDecision(next);
    },
    onClose: () => setDecision(null),
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      const from = trigger.current;
      if (from instanceof HTMLElement && from.isConnected) from.focus();
      else fallback();
    },
  };
}
