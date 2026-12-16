'use client';

import { useEffect, useState } from 'react';
import { hasNoNul } from '@/lib/no-nul';
import { VACANCY_SEARCH_MIN } from '@/lib/vacancy-filters';

const SEARCH_DEBOUNCE_MS = 300;

export type VacancyPickerSearch =
  | { readonly kind: 'NONE' }
  | { readonly kind: 'TOO_SHORT' }
  | { readonly kind: 'READY'; readonly q: string };

export function classifyVacancyPickerSearch(text: string): VacancyPickerSearch {
  const q = text.trim();
  if (!q) return { kind: 'NONE' };
  if (Array.from(q).length < VACANCY_SEARCH_MIN || !hasNoNul(q))
    return { kind: 'TOO_SHORT' };
  return { kind: 'READY', q };
}

export function useVacancyPickerSearch() {
  const [text, setText] = useState('');
  const [settled, setSettled] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);
  return { text, setText, search: classifyVacancyPickerSearch(settled) };
}
