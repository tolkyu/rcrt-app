import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { activePositionsQuery } from '@/lib/queries/positions';
import { routingPreviewQuery } from '@/lib/queries/routing-preview';
import { queryKeys } from '@/lib/query-keys';
import { isActiveInGroup, isPositionGone } from '@/lib/submit-position';

export function usePositionRouting({
  candidate,
  positionId,
  sourceApplicationId,
  onGone,
}: {
  candidate: { readonly id: string; readonly verticalId: string };
  positionId: string;
  sourceApplicationId?: string;
  onGone: () => void;
}) {
  const queryClient = useQueryClient();
  const [lost, setLost] = useState(0);
  const positions = useQuery(activePositionsQuery(candidate.verticalId));
  const preview = useQuery({
    ...routingPreviewQuery(candidate.id, positionId, sourceApplicationId),
    enabled: positionId !== '',
  });
  const taken = isActiveInGroup(preview.error);
  const choice = preview.isError ? null : preview.data?.choice;
  const markGone = () => {
    onGone();
    setLost((count) => count + 1);
  };
  if (positionId && isPositionGone(preview.error)) markGone();

  useEffect(() => {
    if (lost)
      void queryClient.invalidateQueries({
        queryKey: queryKeys.positionsAll(),
      });
  }, [lost, queryClient]);

  useEffect(() => {
    if (taken)
      void queryClient.invalidateQueries({
        queryKey: queryKeys.candidate(candidate.id),
      });
  }, [taken, candidate.id, queryClient]);

  return { positions, preview, taken, choice, markGone };
}
