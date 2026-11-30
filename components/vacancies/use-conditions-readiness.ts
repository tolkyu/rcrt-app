import { useCallback, useRef, useState, type RefObject } from 'react';

export type ConditionsStatus = 'loading' | 'failed' | 'ready';
export type ConditionsReadiness = RefObject<{
  ready: boolean;
  generation: number;
}>;

export function useConditionsReadiness() {
  const gate = useRef({ ready: false, generation: 0 });
  const [status, setStatus] = useState<ConditionsStatus>('loading');
  const report = useCallback((next: ConditionsStatus) => {
    const ready = next === 'ready';
    if (gate.current.ready !== ready)
      gate.current = { ready, generation: gate.current.generation + 1 };
    setStatus(next);
  }, []);
  return { gate, status, report };
}

export function conditionsAttempt(gate: ConditionsReadiness) {
  const generation = gate.current.generation;
  return () => gate.current.ready && gate.current.generation === generation;
}
