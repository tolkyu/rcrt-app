import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { candidatePolygraphPlanningQuery } from '@/lib/queries/candidate-polygraph';

export interface PolygraphCancellation {
  applicationId: string;
  version: number;
  scheduledAt: string;
  telegram: string | null;
  leaving: boolean;
}

const loadDialog = () => import('./polygraph/polygraph-cancellation-dialog');

export function usePolygraphCancellation(
  candidateId: string,
  refresh: () => void | Promise<void>,
) {
  const client = useQueryClient();
  const pending = useRef<PolygraphCancellation | null>(null);
  const [notice, setNotice] = useState<PolygraphCancellation | null>(null);
  return {
    notice,
    capture({
      applicationId,
      version,
      telegram,
      leaving,
    }: Omit<PolygraphCancellation, 'scheduledAt'>) {
      const scheduledAt = client.getQueryData(
        candidatePolygraphPlanningQuery(candidateId, applicationId).queryKey,
      )?.cancellation?.scheduledAt;
      const next = version + 1;
      if (scheduledAt) {
        pending.current = {
          applicationId,
          version: next,
          scheduledAt,
          telegram,
          leaving,
        };
        if (leaving) loadDialog().catch(() => undefined);
      } else if (
        pending.current?.applicationId !== applicationId ||
        pending.current.version !== next
      )
        pending.current = null;
    },
    commit() {
      const taken = pending.current;
      if (!taken || Date.parse(taken.scheduledAt) <= Date.now()) {
        pending.current = null;
        return false;
      }
      setNotice(taken);
      return taken.leaving;
    },
    refresh: () => (pending.current?.leaving ? undefined : refresh()),
    dismiss() {
      pending.current = null;
      setNotice(null);
    },
  };
}
