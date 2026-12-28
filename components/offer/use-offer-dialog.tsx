'use client';

import { useState } from 'react';
import { PipelineError } from '@/components/applications/pipeline-error';
import type { OfferView } from '@/lib/schemas/offer-read';
import type { OfferAccess } from './candidate-offer';
import { OfferError } from './offer-error';
import { useOfferWrite, type OfferWriteRequest } from './use-offer-write';

export type OfferCancellation = OfferView['cancellation'];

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
  onSaved: (cancellation?: OfferCancellation) => void;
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
  }: {
    onStored?: () => void;
    onFieldErrors?: (error: unknown) => boolean;
    onRebase?: (fresh: OfferView) => void;
    cancels?: boolean;
  } = {},
) {
  const [target, setTarget] = useState(props.opened);
  const [refused, setRefused] = useState<{ error: unknown } | null>(null);
  const write = useOfferWrite({
    candidateId: props.candidateId,
    applicationId: props.applicationId,
    vacancyId: props.vacancyId,
    access: props.access,
    onStored,
    onSaved: () => props.onSaved(cancels ? target.cancellation : undefined),
    onRefused: (failure, error) => {
      if (onFieldErrors?.(error)) return;
      setRefused({ error });
      if (failure === 'stale')
        props
          .refresh()
          .then((fresh) => {
            if (!fresh) return;
            setTarget(fresh);
            onRebase?.(fresh);
          })
          .catch(() => undefined);
    },
  });
  const unavailable = !props.live.actions.includes(action);
  return {
    target,
    latest: target.versions[0],
    pending: write.pending,
    submit: (request: OfferWriteRequest) => {
      setRefused(null);
      void write.submit(request);
    },
    error: refused ? (
      <OfferError error={refused.error} />
    ) : unavailable ? (
      <PipelineError failure="stale" />
    ) : null,
    blocked: unavailable || !props.access.enabled(),
  };
}
