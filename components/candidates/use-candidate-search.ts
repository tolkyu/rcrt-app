'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  classifyCandidateSearchInput,
  type CandidateSearchInput,
} from '@/lib/candidate-search-input';

const SEARCH_DEBOUNCE_MS = 300;

/** The text lives only in this component's memory: no URL, storage or cache key holds it (ADR-021 B-6). */
export function useCandidateSearch(): {
  text: string;
  input: CandidateSearchInput;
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
  const clear = () => {
    setText('');
    setSettled('');
  };
  return { text, input, setText, clear };
}
