import { useRef, useState } from 'react';
import type { BonusDecision } from './bonus-decision';

export function useBonusDecision(fallback: () => void) {
  const [decision, setDecision] = useState<BonusDecision | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  return {
    decision,
    decide: (next: BonusDecision, from: HTMLElement) => {
      trigger.current = from;
      setDecision(next);
    },
    onClose: () => setDecision(null),
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      const from = trigger.current;
      if (from?.isConnected) from.focus();
      else fallback();
    },
  };
}
