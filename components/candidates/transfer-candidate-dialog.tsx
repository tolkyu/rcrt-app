'use client';

import { refusedTexts, takeRefused } from '@/lib/reason-refusals';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { closeDeletedCandidateRead } from '@/components/candidates/use-candidate-card-access';
import { SectionError } from '@/components/states/section-error';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useSubmissionLock } from '@/components/vacancies/use-submission-lock';
import { ApiError, isSessionLoss } from '@/lib/api-client';
import {
  classifyCandidateTransferFailure,
  transferCandidateRequest,
  type CandidateTransferFailure,
} from '@/lib/candidate-transfer';
import {
  candidateCardQuery,
  requestCandidateCard,
} from '@/lib/queries/candidate-card';
import { candidateTransferOptionsQuery } from '@/lib/queries/candidate-transfer';
import { queryKeys } from '@/lib/query-keys';
import { isSameActor } from '@/lib/same-actor';
import {
  CANDIDATE_TRANSFER_REASON_MAX,
  type TransferCandidateInput,
} from '@/lib/schemas/candidate-transfer';
import type { Me } from '@/lib/schemas/me';
import { serverTextLength } from '@/lib/text-length';
import { toast } from '@/lib/toast';

const BLOCKING: readonly CandidateTransferFailure[] = [
  'active',
  'forbidden',
  'gone',
];
const OUTDATED: readonly CandidateTransferFailure[] = [
  ...BLOCKING,
  'stale',
  'owner',
];
const AFFECTED = [
  queryKeys.candidatesAll(),
  queryKeys.globalSearchAll(),
  queryKeys.vacanciesAll(),
  queryKeys.vacancyAll(),
];

export interface TransferCandidateDialogProps {
  candidate: { id: string; fullName: string; version: number };
  onClose: () => void;
  onLeft: () => void;
  onCloseAutoFocus: (event: Event) => void;
}

export default function TransferCandidateDialog({
  candidate,
  onClose,
  onLeft,
  onCloseAutoFocus,
}: TransferCandidateDialogProps) {
  const t = useTranslations('candidates.transfer');
  const queryClient = useQueryClient();
  const { mountedRef, busyRef, tryLock } = useSubmissionLock();
  const [verticalId, setVerticalId] = useState('');
  const [ownerId, setOwnerId] = useState('');
  const [pending, setPending] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [failure, setFailure] = useState<CandidateTransferFailure | null>(null);
  const attempt = useRef<{ signature: string; key: string } | null>(null);
  const options = useQuery(candidateTransferOptionsQuery(candidate.id));
  const cardKey = queryKeys.candidate(candidate.id);
  const verticals = options.data?.verticals ?? [];
  const owners = verticals.find((item) => item.id === verticalId)?.owners ?? [];
  const chosenOwner = owners.some((item) => item.id === ownerId) ? ownerId : '';
  const blocked = failure !== null && BLOCKING.includes(failure);
  const incomplete = !verticalId || !chosenOwner;

  const release = () => {
    busyRef.current = false;
    if (mountedRef.current) setPending(false);
  };

  const stillReadable = () =>
    requestCandidateCard(candidate.id).then(
      (card) => {
        queryClient.setQueryData(
          candidateCardQuery(candidate.id).queryKey,
          card,
        );
        return true;
      },
      (error: unknown) => !(error instanceof ApiError && error.status === 404),
    );

  const run = async (body: TransferCandidateInput) => {
    const signature = JSON.stringify(body);
    const frozen =
      attempt.current?.signature === signature
        ? attempt.current
        : { signature, key: crypto.randomUUID() };
    attempt.current = frozen;
    const actorId = queryClient.getQueryData<Me>(queryKeys.me())?.user.id;
    try {
      await queryClient.cancelQueries({ queryKey: cardKey });
      await transferCandidateRequest(candidate.id, body, frozen.key);
    } catch (error) {
      const next = classifyCandidateTransferFailure(error);
      if (isSessionLoss(error) || OUTDATED.includes(next))
        queryClient
          .invalidateQueries({ queryKey: cardKey })
          .catch(() => undefined);
      if (mountedRef.current) {
        if (next === 'owner') setOwnerId('');
        if (!takeRefused(refusedTexts(error, body).reason, setRefused))
          setFailure(next);
      }
      release();
      return;
    }
    attempt.current = null;
    const readable = await stillReadable();
    const mounted = mountedRef.current;
    if (readable) {
      for (const queryKey of [cardKey, ...AFFECTED])
        queryClient.invalidateQueries({ queryKey }).catch(() => undefined);
      if (mounted) onClose();
    } else {
      if (mounted) onLeft();
      closeDeletedCandidateRead(queryClient, candidate.id);
      queryClient.removeQueries({ queryKey: cardKey });
      for (const queryKey of AFFECTED)
        queryClient.resetQueries({ queryKey }).catch(() => undefined);
    }
    if (mounted || (actorId && (await isSameActor(actorId))))
      toast.success(t('done'));
  };

  const submit = (reason: string) => {
    if (incomplete || !tryLock()) return;
    setPending(true);
    setFailure(null);
    run({
      expectedVersion: candidate.version,
      toVerticalId: verticalId,
      newOwnerId: chosenOwner,
      reason,
    }).catch(release);
  };

  const verticalField = `transfer-vertical-${candidate.id}`;
  const ownerField = `transfer-owner-${candidate.id}`;

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onCloseAutoFocus={onCloseAutoFocus}
      title={t('title')}
      description={candidate.fullName}
      clampDescription
      consequence={[t('consequence')]}
      reason={{
        label: t('reason'),
        maxLength: CANDIDATE_TRANSFER_REASON_MAX,
        countLength: serverTextLength,
        refused,
      }}
      confirmLabel={t('confirm')}
      pending={pending}
      error={failure && t(`error.${failure}`)}
      confirmBlocked={blocked || incomplete}
      blockedReason={!blocked && incomplete ? t('incomplete') : null}
      onConfirm={submit}
    >
      {options.data ? (
        <>
          <FormField id={verticalField} label={t('vertical')} required>
            {(control) => (
              <Select
                {...control}
                value={verticalId}
                disabled={pending}
                placeholder={t('verticalPlaceholder')}
                options={verticals.map((item) => ({
                  value: item.id,
                  label: item.name,
                }))}
                onValueChange={(value) => {
                  setVerticalId(value);
                  setOwnerId('');
                }}
              />
            )}
          </FormField>
          <FormField
            id={ownerField}
            label={t('owner')}
            required
            hint={verticalId && owners.length === 0 ? t('noOwners') : undefined}
          >
            {(control) => (
              <Select
                {...control}
                value={chosenOwner}
                disabled={pending || !verticalId}
                placeholder={t('ownerPlaceholder')}
                options={owners.map((item) => ({
                  value: item.id,
                  label: item.fullName,
                }))}
                onValueChange={setOwnerId}
              />
            )}
          </FormField>
        </>
      ) : options.isError ? (
        <SectionError
          onRetry={() => void options.refetch()}
          retrying={options.isFetching}
        />
      ) : (
        <div role="status" className="flex flex-col gap-2">
          <span className="sr-only">{t('loading')}</span>
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
      )}
    </ConfirmDialog>
  );
}
