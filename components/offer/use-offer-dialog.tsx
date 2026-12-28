'use client';

import { useState } from 'react';
import { PipelineError } from '@/components/applications/pipeline-error';
import type { OfferView } from '@/lib/schemas/offer-read';
import type { OfferAccess } from './candidate-offer';
import { OfferError } from './offer-error';
import { useOfferWrite, type OfferWriteRequest } from './use-offer-write';

export interface OfferCancellation {
  readonly versionId: string;
  readonly versionNo: number;
  readonly letterDate: string;
}

export interface OfferDialogProps {
  opened: OfferView;
  live: OfferView;
  candidateId: string;
  applicationId: string;
  vacancyId: string;
  candidateName: string;
  access: OfferAccess;
  refresh: () => Promise<OfferView | undefined>;
  onClose: () => void;
  onSaved: () => void;
  onCancelling: (cancellation: OfferCancellation) => void;
  onCloseAutoFocus: (event: Event) => void;
}

export function useOfferDialog(
  props: OfferDialogProps,
  action: OfferView['actions'][number],
  {
    onStored,
    onFieldErrors,
    onRebase,
    cancels = false,
    pinned = false,
  }: {
    onStored?: () => void;
    onFieldErrors?: (error: unknown) => boolean;
    onRebase?: (fresh: OfferView) => void;
    cancels?: boolean;
    pinned?: boolean;
  } = {},
) {
  const [target, setTarget] = useState(props.opened);
  const [refused, setRefused] = useState<{ error: unknown } | null>(null);
  const [rebasing, setRebasing] = useState(false);
  const write = useOfferWrite({
    candidateId: props.candidateId,
    applicationId: props.applicationId,
    vacancyId: props.vacancyId,
    access: props.access,
    onStored,
    onSaved: props.onSaved,
    onRefused: (failure, error) => {
      if (onFieldErrors?.(error)) return;
      setRefused({ error });
      if (failure !== 'stale') return;
      setRebasing(true);
      props
        .refresh()
        .then((fresh) => {
          if (!fresh) return;
          setTarget(fresh);
          onRebase?.(fresh);
        })
        .catch(() => undefined)
        .finally(() => setRebasing(false));
    },
  });
  const openedId = props.opened.versions[0]?.id;
  const unavailable =
    !props.live.actions.includes(action) ||
    (pinned &&
      (target.versions[0]?.id !== openedId ||
        props.live.versions[0]?.id !== openedId));
  return {
    target,
    latest: target.versions[0],
    pending: write.pending,
    submit: (request: OfferWriteRequest) => {
      setRefused(null);
      const version = target.versions[0];
      if (cancels && version && target.cancellation)
        props.onCancelling({
          versionId: version.id,
          versionNo: version.versionNo,
          letterDate: target.cancellation.letterDate,
        });
      void write.submit(request);
    },
    error: refused ? (
      <OfferError error={refused.error} />
    ) : unavailable ? (
      <PipelineError failure="stale" />
    ) : null,
    blocked: rebasing || unavailable || !props.access.enabled(),
  };
}
