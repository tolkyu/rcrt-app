'use client';

import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { candidatePolygraphAssigneesQuery } from '@/lib/queries/candidate-polygraph';
import type { PolygraphAccess } from './candidate-polygraph';

export function useHrPicker(
  candidateId: string,
  applicationId: string,
  access: PolygraphAccess,
  initialId: string | null,
) {
  const first = useRef<HTMLButtonElement | null>(null);
  const [chosen, setChosen] = useState(initialId ?? '');
  const people = useQuery({
    ...candidatePolygraphAssigneesQuery(candidateId, applicationId),
    enabled: access.enabled,
  });
  const items = people.isError ? [] : (people.data?.items ?? []);
  const selected = items.find(({ id }) => id === chosen);
  const ready = items.length > 0;
  useEffect(() => {
    if (ready) first.current?.focus();
  }, [ready]);
  return { first, chosen, setChosen, people, items, selected };
}
