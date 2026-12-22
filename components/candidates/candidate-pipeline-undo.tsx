'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import {
  UNDO_VISIBLE_MS,
  useUndoBusy,
  useUndoReject,
} from '@/components/applications/use-undo-reject';
import { Button } from '@/components/ui/button';
import { refreshApplicationCaches } from '@/lib/application-refresh';
import type { CandidateCard } from '@/lib/schemas/candidate-card';

type Application = CandidateCard['applications'][number];

const windowLeft = (closedAt: string | null) =>
  Date.parse(closedAt ?? '') + UNDO_VISIBLE_MS - Date.now();

export default function CandidatePipelineQuickUndo({
  candidateId,
  application,
}: {
  candidateId: string;
  application: Application;
}) {
  const t = useTranslations('applications.pipeline');
  const queryClient = useQueryClient();
  const { undo } = useUndoReject();
  const busy = useUndoBusy(application.id);
  const [endedFor, setEndedFor] = useState<string | null>(null);
  const { closedAt } = application;
  const vacancyId = application.vacancy.id;
  useEffect(() => {
    if (!closedAt) return;
    const timer = setTimeout(
      () => {
        setEndedFor(closedAt);
        refreshApplicationCaches(queryClient, candidateId, vacancyId);
      },
      Math.max(windowLeft(closedAt), 0),
    );
    return () => clearTimeout(timer);
  }, [closedAt, queryClient, candidateId, vacancyId]);
  if (endedFor === closedAt || !(windowLeft(closedAt) > 0)) return null;
  return (
    <Button
      data-card-action="undo"
      type="button"
      variant="outline"
      className="h-11"
      disabled={busy}
      aria-busy={busy || undefined}
      onClick={() =>
        undo({
          candidateId,
          applicationId: application.id,
          vacancyId,
          version: application.version,
        })
      }
    >
      {t('actions.undoNow')}
    </Button>
  );
}
