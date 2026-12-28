'use client';

import { useState } from 'react';
import { useApplicationWrite } from '@/components/applications/use-application-write';
import type { PipelineFailure } from '@/lib/application-pipeline';
import type { ProbationView } from '@/lib/schemas/probation';

interface ProbationAccess {
  enabled: () => boolean;
  capture: () => { isCurrent: () => boolean };
}

export interface ProbationDialogProps {
  opened: ProbationView;
  live: ProbationView;
  candidateId: string;
  applicationId: string;
  vacancyId: string;
  candidateName: string;
  access: ProbationAccess;
  refresh: () => Promise<ProbationView | undefined>;
  onClose: () => void;
  onSaved: () => void;
  onCloseAutoFocus: (event: Event) => void;
}

export function useProbationDialog(
  props: ProbationDialogProps,
  action: ProbationView['actions'][number]['action'],
  onFieldErrors?: (error: unknown) => boolean,
) {
  const [version, setVersion] = useState(props.opened.applicationVersion);
  const [refused, setRefused] = useState<PipelineFailure | null>(null);
  const [rebasing, setRebasing] = useState(false);
  const write = useApplicationWrite({
    candidateId: props.candidateId,
    applicationId: props.applicationId,
    vacancyId: props.vacancyId,
    access: props.access,
    onSaved: props.onSaved,
    onRefused: (failure, error) => {
      if (onFieldErrors?.(error)) return;
      setRefused(failure);
      if (failure !== 'stale') return;
      setRebasing(true);
      props
        .refresh()
        .then((fresh) => {
          if (fresh) setVersion(fresh.applicationVersion);
        })
        .catch(() => setRefused('failed'))
        .finally(() => setRebasing(false));
    },
  });
  const unavailable = !props.live.actions.some(
    (item) => item.action === action,
  );
  return {
    pending: write.pending,
    submit: (route: string, body: object) => {
      setRefused(null);
      void write.submit({
        route,
        method: 'POST',
        body: { expectedVersion: version, ...body },
      });
    },
    failure: refused ?? (unavailable ? ('stale' as const) : null),
    blocked: rebasing || unavailable || !props.access.enabled(),
  };
}
