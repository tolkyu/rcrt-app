'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  classifyCandidateSearchInput,
  type CandidateSearchInput,
} from '@/lib/candidate-search-input';

const SEARCH_DEBOUNCE_MS = 300;

export function useCandidateSearch(): {
  text: string;
  input: CandidateSearchInput;
  lifetime: number;
  setText: (value: string) => void;
  clear: () => void;
} {
  const [text, setText] = useState('');
  const [settled, setSettled] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);
  const input = useMemo(() => classifyCandidateSearchInput(settled), [settled]);
  const effective = input.kind === 'READY' ? input.q : null;
  const [seen, setSeen] = useState({ q: effective, lifetime: 0 });
  if (seen.q !== effective)
    setSeen({ q: effective, lifetime: seen.lifetime + 1 });
  const clear = () => {
    setText('');
    setSettled('');
  };
  return { text, input, lifetime: seen.lifetime, setText, clear };
}
