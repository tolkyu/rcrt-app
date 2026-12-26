'use client';

import {
  hashKey,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { useState, useSyncExternalStore } from 'react';
import { useTranslations } from 'next-intl';
import { ApiError, isSessionLoss } from '@/lib/api-client';
import type { CloseFailure } from '@/lib/candidate-close';
import { candidateCardSchema } from '@/lib/schemas/candidate-card';
import { queryKeys } from '@/lib/query-keys';
import { isHrStage } from '@/lib/candidate-options';
import { rejectionReasonsQuery } from '@/lib/queries/rejection-reasons';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import CloseApplicationDialog, {
  type CloseApplicationDialogProps,
} from './close-application-dialog';

const audienceOf = (stage: string) =>
  isHrStage(stage) ? ('HR' as const) : undefined;

class CloseLifetime {
  private failure: CloseFailure | null = null;
  private generation = 0;
  private listeners = new Set<() => void>();
  constructor(
    private client: QueryClient,
    private rejecting: boolean,
    private candidateId: string,
    private applicationId: string,
    private openedVersion: number,
    private audience: 'HR' | undefined,
  ) {
    this.scan();
  }
  readonly dispose = (failure: CloseFailure) => {
    if (this.failure !== null) return;
    this.failure = failure;
    this.generation += 1;
    for (const listener of this.listeners) listener();
  };
  private scan() {
    const state = this.client.getQueryState(
      queryKeys.candidate(this.candidateId),
    );
    if (state?.status === 'success' && state.data !== undefined) {
      const card = candidateCardSchema.safeParse(state.data);
      if (card.success) {
        const application = card.data.applications.find(
          (item) => item.id === this.applicationId,
        );
        if (
          !application ||
          application.version !== this.openedVersion ||
          !(this.rejecting ? application.canReject : application.canWithdraw)
        )
          this.dispose('stale');
      }
    }
    if (!this.rejecting) return;
    const error = this.client.getQueryState(
      queryKeys.rejectionReasons(this.audience),
    )?.error;
    if (
      error instanceof ApiError &&
      (error.status === 403 ||
        error.status === 404 ||
        isSessionLoss(error) ||
        error.code === 'MFA_REQUIRED')
    )
      this.dispose(
        error.code === 'MFA_REQUIRED'
          ? 'mfaRequired'
          : error.status === 404
            ? 'gone'
            : 'forbidden',
      );
  }
  readonly snapshot = () => this.failure;
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    const stop = this.client.getQueryCache().subscribe((event) => {
      if (
        event.query !== this.client.getQueryCache().get(event.query.queryHash)
      )
        return;
      if (
        event.query.queryHash ===
          hashKey(queryKeys.rejectionReasons(this.audience)) ||
        event.query.queryHash === hashKey(queryKeys.candidate(this.candidateId))
      )
        this.scan();
    });
    this.scan();
    return () => {
      stop();
      this.listeners.delete(listener);
    };
  };
  capture() {
    const generation = this.generation;
    return {
      isCurrent: () => this.failure === null && generation === this.generation,
    };
  }
}

type Props = Omit<CloseApplicationDialogProps, 'reasons' | 'retire'> & {
  openedVersion: number;
  onRetired?: () => void;
};

export default function CandidateCloseShell({ onRetired, ...props }: Props) {
  const client = useQueryClient();
  const [lifetime] = useState(
    () =>
      new CloseLifetime(
        client,
        props.kind === 'reject',
        props.candidate.id,
        props.application.id,
        props.openedVersion,
        audienceOf(props.application.stage),
      ),
  );
  const failure = useSyncExternalStore(
    lifetime.subscribe,
    lifetime.snapshot,
    lifetime.snapshot,
  );
  const reasons = useQuery({
    ...rejectionReasonsQuery(audienceOf(props.application.stage)),
    enabled: props.kind === 'reject' && failure === null,
  });
  const t = useTranslations('candidates.close');
  const common = useTranslations('common');
  if (failure !== null)
    return (
      <ConfirmDialog
        open
        title={t(props.kind === 'reject' ? 'rejectTitle' : 'withdrawTitle')}
        error={t(`error.${failure}`)}
        confirmLabel={common('close')}
        retired
        onConfirm={props.onClose}
        onOpenChange={(open) => {
          if (!open) props.onClose();
        }}
        onCloseAutoFocus={props.onCloseAutoFocus}
      />
    );
  return (
    <CloseApplicationDialog
      {...props}
      reasons={reasons}
      retire={(next) => {
        if (next === 'stale') onRetired?.();
        lifetime.dispose(next);
      }}
      capture={() => {
        const access = props.capture();
        const shell = lifetime.capture();
        return { isCurrent: () => access.isCurrent() && shell.isCurrent() };
      }}
    />
  );
}
