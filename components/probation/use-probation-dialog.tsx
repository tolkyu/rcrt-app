'use client';

import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { PipelineError } from '@/components/applications/pipeline-error';
import { useApplicationWrite } from '@/components/applications/use-application-write';
import { useOfferDate } from '@/components/offer/offer-terms';
import { ApiError } from '@/lib/api-client';
import type { PipelineFailure } from '@/lib/application-pipeline';
import type { ProbationView } from '@/lib/schemas/probation';
import { ownPassFrom } from '@/server/domain/probation/period';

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

interface Refusal {
  failure: PipelineFailure;
  code: string | null;
}

function ProbationError({
  refusal,
  probation,
}: {
  refusal: Refusal;
  probation: ProbationView['probation'];
}) {
  const t = useTranslations('applications.probation');
  const day = useOfferDate();
  if (probation && refusal.code === 'PROBATION_ENDED')
    return t('errors.ended', { date: day(probation.plannedEndDate) });
  if (probation && refusal.code === 'PROBATION_MIN_30_DAYS')
    return t('availableFrom', { date: day(ownPassFrom(probation)) });
  if (refusal.code === 'UNDO_WINDOW_EXPIRED') return t('errors.undoExpired');
  if (refusal.code === 'ACTIVE_APPLICATION_IN_GROUP')
    return t('errors.undoInGroup');
  return (
    <PipelineError
      failure={refusal.failure}
      undo={refusal.code === 'VACANCY_HAS_NO_TEAM_LEAD'}
    />
  );
}

export function useProbationDialog(
  props: ProbationDialogProps,
  action: ProbationView['actions'][number]['action'],
  onFieldErrors?: (error: unknown) => boolean,
) {
  const [version, setVersion] = useState(props.opened.applicationVersion);
  const [refused, setRefused] = useState<Refusal | null>(null);
  const [rebasing, setRebasing] = useState(false);
  const rebase = () => {
    setRebasing(true);
    props
      .refresh()
      .then((fresh) => {
        if (fresh) setVersion(fresh.applicationVersion);
      })
      .catch(() => setRefused({ failure: 'failed', code: null }))
      .finally(() => setRebasing(false));
  };
  const write = useApplicationWrite({
    candidateId: props.candidateId,
    applicationId: props.applicationId,
    vacancyId: props.vacancyId,
    access: props.access,
    onSaved: props.onSaved,
    onRefused: (failure, error) => {
      if (onFieldErrors?.(error)) return;
      setRefused({
        failure,
        code: error instanceof ApiError ? error.code : null,
      });
      if (failure === 'stale') rebase();
    },
  });
  const item = props.live.actions.find((entry) => entry.action === action);
  const refusal: Refusal | null =
    refused ?? (item ? null : { failure: 'stale', code: null });
  return {
    item,
    rebase,
    submit: (route: string, body: object) => {
      setRefused(null);
      void write.submit({
        route,
        method: 'POST',
        body: { expectedVersion: version, ...body },
      });
    },
    frame: {
      description: props.candidateName,
      consequence: [] as readonly ReactNode[],
      pending: write.pending,
      error: refusal && (
        <ProbationError refusal={refusal} probation={props.live.probation} />
      ),
      confirmBlocked:
        rebasing ||
        !item ||
        item.disabledFrom !== null ||
        !props.access.enabled(),
      blockedReason: null,
      onClose: props.onClose,
      onCloseAutoFocus: props.onCloseAutoFocus,
    },
  };
}
