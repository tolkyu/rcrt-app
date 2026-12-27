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
  const held = useRef(false);
  const skipped = useRef(false);
  const [notice, setNotice] = useState<PolygraphCancellation | null>(null);
  const release = () => {
    held.current = false;
    if (!skipped.current) return;
    skipped.current = false;
    void refresh();
  };
  return {
    notice,
    capture({
      applicationId,
      version,
      scheduledAt,
      telegram,
      leaving,
    }: Omit<PolygraphCancellation, 'scheduledAt'> & {
      scheduledAt: string | null | undefined;
    }) {
      const permitted = client.getQueryData(
        candidatePolygraphPlanningQuery(candidateId, applicationId).queryKey,
      )?.cancellation?.scheduledAt;
      const next = version + 1;
      if (scheduledAt && permitted === scheduledAt)
        pending.current = {
          applicationId,
          version: next,
          scheduledAt,
          telegram,
          leaving,
        };
      else if (
        pending.current?.applicationId === applicationId &&
        pending.current.version === next
      )
        pending.current = { ...pending.current, leaving };
      else pending.current = null;
      held.current = leaving && pending.current !== null;
      if (held.current) loadDialog().catch(() => undefined);
    },
    commit() {
      const taken = pending.current;
      if (!taken || Date.parse(taken.scheduledAt) <= Date.now()) {
        pending.current = null;
        release();
        return false;
      }
      setNotice(taken);
      return taken.leaving;
    },
    release,
    refresh() {
      if (!held.current) return refresh();
      skipped.current = true;
    },
    dismiss() {
      pending.current = null;
      setNotice(null);
      release();
    },
  };
}
