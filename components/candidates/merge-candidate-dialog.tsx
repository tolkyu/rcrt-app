'use client';

import type { CandidateActionLifetimeProps } from './use-candidate-action-lifetime';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useFormatter, useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { closeDeletedCandidateRead } from '@/components/candidates/use-candidate-card-access';
import { SectionError } from '@/components/states/section-error';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useSubmissionLock } from '@/components/vacancies/use-submission-lock';
import { isSessionLoss } from '@/lib/api-client';
import { dropDeletedCandidate } from '@/lib/candidate-delete';
import {
  classifyCandidateMergeFailure,
  mergeCandidateRequest,
  mergeSides,
  type CandidateMergeFailure,
} from '@/lib/candidate-merge-request';
import { DATE_TIME } from '@/lib/format';
import { candidateCardQuery } from '@/lib/queries/candidate-card';
import { queryKeys } from '@/lib/query-keys';
import { isSameActor } from '@/lib/same-actor';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
import {
  CANDIDATE_MERGE_REASON_MAX,
  type MergeCandidatesInput,
} from '@/lib/schemas/candidate-merge';
import type { Me } from '@/lib/schemas/me';
import { serverTextLength } from '@/lib/text-length';
import { toast } from '@/lib/toast';
import { MergeCandidateSearch } from './merge-candidate-search';

const BLOCKING: readonly CandidateMergeFailure[] = [
  'sameGroup',
  'crossVertical',
  'forbidden',
  'gone',
];
const OUTDATED: readonly CandidateMergeFailure[] = [...BLOCKING, 'stale'];

export interface MergeCandidateDialogProps extends CandidateActionLifetimeProps {
  candidate: CandidateCard;
  onClose: () => void;
  onMergedAway: (survivorId: string) => void;
  onCloseAutoFocus: (event: Event) => void;
}

export default function MergeCandidateDialog({
  candidate,
  onClose,
  onMergedAway,
  onCloseAutoFocus,
}: MergeCandidateDialogProps) {
  const t = useTranslations('candidates.merge');
  const format = useFormatter();
  const queryClient = useQueryClient();
  const { mountedRef, busyRef, tryLock } = useSubmissionLock();
  const [otherId, setOtherId] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<CandidateMergeFailure | null>(null);
  const attempt = useRef<{ signature: string; key: string } | null>(null);
  const other = useQuery({
    ...candidateCardQuery(otherId ?? ''),
    enabled: otherId !== null,
    staleTime: 0,
    gcTime: 0,
  });
  const second = otherId !== null ? other.data : undefined;
  const sides = second?.canMerge ? mergeSides(candidate, second) : null;
  const blocked = failure !== null && BLOCKING.includes(failure);

  const release = () => {
    busyRef.current = false;
    if (mountedRef.current) setPending(false);
  };

  const run = async (
    otherCardId: string,
    loserId: string,
    body: MergeCandidatesInput,
  ) => {
    const signature = JSON.stringify([loserId, body]);
    const frozen =
      attempt.current?.signature === signature
        ? attempt.current
        : { signature, key: crypto.randomUUID() };
    attempt.current = frozen;
    const actorId = queryClient.getQueryData<Me>(queryKeys.me())?.user.id;
    const currentKey = queryKeys.candidate(candidate.id);
    const winnerId = body.intoCandidateId;
    let survivor: CandidateCard;
    try {
      await queryClient.cancelQueries({ queryKey: currentKey });
      survivor = await mergeCandidateRequest(loserId, body, frozen.key);
    } catch (error) {
      const next = classifyCandidateMergeFailure(error);
      if (isSessionLoss(error) || OUTDATED.includes(next))
        for (const queryKey of [currentKey, queryKeys.candidate(otherCardId)])
          queryClient.invalidateQueries({ queryKey }).catch(() => undefined);
      if (mountedRef.current) setFailure(next);
      release();
      return;
    }
    attempt.current = null;
    const mounted = mountedRef.current;
    const leaving = loserId === candidate.id;
    queryClient.setQueryData(candidateCardQuery(winnerId).queryKey, survivor);
    if (mounted && leaving) onMergedAway(winnerId);
    closeDeletedCandidateRead(queryClient, loserId);
    dropDeletedCandidate(queryClient, loserId);
    queryClient
      .invalidateQueries({ queryKey: queryKeys.candidate(winnerId) })
      .catch(() => undefined);
    if (mounted && !leaving) onClose();
    if (mounted || (actorId && (await isSameActor(actorId))))
      toast.success(t('done'));
  };

  const submit = (reason: string) => {
    if (!sides || !second || !tryLock()) return;
    setPending(true);
    setFailure(null);
    run(second.id, sides.loser.id, {
      intoCandidateId: sides.winner.id,
      expectedVersion: sides.loser.version,
      intoExpectedVersion: sides.winner.version,
      reason,
    }).catch(release);
  };

  const named = (card: CandidateCard) => ({
    name: card.fullName,
    number: card.publicNo,
    created: card.createdAt
      ? format.dateTime(new Date(card.createdAt), DATE_TIME)
      : '',
  });

  const preview = () => {
    if (otherId === null) return null;
    if (sides)
      return (
        <dl
          aria-label={t('summary')}
          className="flex shrink-0 flex-col gap-2 text-sm [overflow-wrap:anywhere]"
        >
          <div className="bg-accent rounded-lg p-3">
            <dt className="font-semibold">{t('stays')}</dt>
            <dd>{t('record', named(sides.winner))}</dd>
          </div>
          <div className="bg-destructive-subtle text-error-text rounded-lg p-3">
            <dt className="font-semibold">{t('disappears')}</dt>
            <dd>{t('record', named(sides.loser))}</dd>
          </div>
        </dl>
      );
    if (other.isError)
      return (
        <SectionError
          onRetry={() => void other.refetch()}
          retrying={other.isFetching}
        />
      );
    return (
      <p
        role={second ? 'alert' : 'status'}
        className="text-muted-foreground text-sm"
      >
        {second ? t('error.forbidden') : t('loading')}
      </p>
    );
  };

  return (
    <ConfirmDialog
      open
      tone="destructive"
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onCloseAutoFocus={onCloseAutoFocus}
      title={t('title')}
      description={candidate.fullName}
      clampDescription
      consequence={[t('irreversible')]}
      reason={{
        label: t('reason'),
        maxLength: CANDIDATE_MERGE_REASON_MAX,
        countLength: serverTextLength,
      }}
      confirmLabel={t('confirm')}
      pending={pending}
      error={failure && t(`error.${failure}`)}
      confirmBlocked={blocked || !sides}
      blockedReason={!blocked && !sides ? t('incomplete') : null}
      onConfirm={submit}
    >
      <MergeCandidateSearch
        candidateId={candidate.id}
        verticalId={candidate.verticalId}
        selectedId={otherId}
        disabled={pending}
        onSelect={(id) => {
          setOtherId(id);
          setFailure(null);
        }}
      />
      {preview()}
    </ConfirmDialog>
  );
}
