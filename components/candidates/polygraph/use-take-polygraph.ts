'use client';

import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query-keys';
import type { Me } from '@/lib/schemas/me';
import type { PolygraphAccess } from './candidate-polygraph';
import { usePolygraphWrite } from './use-polygraph-write';

export function useTakePolygraph(
  candidateId: string,
  applicationId: string,
  vacancyId: string,
  access: PolygraphAccess,
  onDone: () => void,
  onStale?: () => void,
) {
  const client = useQueryClient();
  const write = usePolygraphWrite<'notEligible'>('assign', {
    candidateId,
    applicationId,
    vacancyId,
    access,
    onDone,
    onStale,
    fieldFailures: { not_eligible: 'notEligible' },
  });
  const submit = async (expectedVersion: number, hrUserId?: string) => {
    const actorId =
      hrUserId ?? client.getQueryData<Me>(queryKeys.me())?.user.id;
    if (actorId) await write.submit({ expectedVersion, hrUserId: actorId });
  };
  return { pending: write.pending, failure: write.failure, submit };
}
