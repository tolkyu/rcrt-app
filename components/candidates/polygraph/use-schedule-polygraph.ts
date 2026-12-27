'use client';

import type { SchedulePolygraphInput } from '@/lib/schemas/polygraph';
import type { PolygraphAccess } from './candidate-polygraph';
import { usePolygraphWrite } from './use-polygraph-write';

const FIELD_FAILURES = {
  not_eligible: 'placeUnavailable',
  nothing_changed: 'unchanged',
  time_in_past: 'timeInPast',
} as const;

export function useSchedulePolygraph(
  candidateId: string,
  applicationId: string,
  vacancyId: string,
  access: PolygraphAccess,
  onDone: () => void,
  onStale: () => void,
) {
  const write = usePolygraphWrite<
    (typeof FIELD_FAILURES)[keyof typeof FIELD_FAILURES]
  >('schedule', {
    candidateId,
    applicationId,
    vacancyId,
    access,
    onDone,
    onStale,
    fieldFailures: FIELD_FAILURES,
  });
  return {
    ...write,
    submit: (body: SchedulePolygraphInput) => write.submit(body),
  };
}
