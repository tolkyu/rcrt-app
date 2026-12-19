'use client';

import type { CandidateActionLifetimeProps } from './use-candidate-action-lifetime';

import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { useSubmissionLock } from '@/components/vacancies/use-submission-lock';
import { isSessionLoss } from '@/lib/api-client';
import {
  classifyFormerEmployeeFailure,
  formerEmployeeRequest,
  type FormerEmployeeChange,
  type FormerEmployeeFailure,
} from '@/lib/candidate-flag-request';
import { CONSENT_DATE_MIN } from '@/lib/candidate-options';
import { kyivDate } from '@/lib/kyiv-date';
import {
  candidateCardQuery,
  requestCandidateCard,
} from '@/lib/queries/candidate-card';
import { queryKeys } from '@/lib/query-keys';
import { isSameActor } from '@/lib/same-actor';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
import { CANDIDATE_FLAG_REASON_MAX } from '@/lib/schemas/candidate-flag';
import type { Me } from '@/lib/schemas/me';
import { serverTextLength } from '@/lib/text-length';
import { toast } from '@/lib/toast';

const BLOCKING: readonly FormerEmployeeFailure[] = [
  'alreadySet',
  'forbidden',
  'gone',
];
const OUTDATED: readonly FormerEmployeeFailure[] = [...BLOCKING, 'stale'];

export interface FormerEmployeeDialogProps extends CandidateActionLifetimeProps {
  mode: 'set' | 'clear';
  candidate: { id: string; fullName: string; version: number };
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
}

export default function FormerEmployeeDialog({
  mode,
  candidate,
  onClose,
  onCloseAutoFocus,
}: FormerEmployeeDialogProps) {
  const t = useTranslations('candidates.former');
  const queryClient = useQueryClient();
  const { mountedRef, busyRef, tryLock } = useSubmissionLock();
  const [leftOn, setLeftOn] = useState('');
  const [today] = useState(() => kyivDate(new Date()));
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<FormerEmployeeFailure | null>(null);
  const cardKey = queryKeys.candidate(candidate.id);
  const dateValid = leftOn >= CONSENT_DATE_MIN && leftOn <= today;
  const incomplete = mode === 'set' && !dateValid;
  const blocked = failure !== null && BLOCKING.includes(failure);

  const release = () => {
    busyRef.current = false;
    if (mountedRef.current) setPending(false);
  };

  const alreadyStored = (change: FormerEmployeeChange) =>
    requestCandidateCard(candidate.id).then(
      (card) => {
        const stored =
          change.method === 'PUT'
            ? card.formerEmployee === true &&
              card.formerEmployeeLeftOn === change.body.leftOn
            : card.formerEmployee === false;
        return stored ? card : null;
      },
      () => null,
    );

  const run = async (change: FormerEmployeeChange) => {
    const actorId = queryClient.getQueryData<Me>(queryKeys.me())?.user.id;
    let card: CandidateCard;
    try {
      await queryClient.cancelQueries({ queryKey: cardKey });
      card = await formerEmployeeRequest(candidate.id, change);
    } catch (error) {
      const next = classifyFormerEmployeeFailure(error);
      const stored = next === 'stale' ? await alreadyStored(change) : null;
      if (!stored) {
        if (isSessionLoss(error) || OUTDATED.includes(next))
          queryClient
            .invalidateQueries({ queryKey: cardKey })
            .catch(() => undefined);
        if (mountedRef.current) setFailure(next);
        release();
        return;
      }
      card = stored;
    }
    queryClient.setQueryData(candidateCardQuery(candidate.id).queryKey, card);
    for (const queryKey of [cardKey, queryKeys.candidatesAll()])
      queryClient.invalidateQueries({ queryKey }).catch(() => undefined);
    const mounted = mountedRef.current;
    if (mounted) onClose();
    if (mounted || (actorId && (await isSameActor(actorId))))
      toast.success(t(`${mode}.done`));
  };

  const submit = (reason: string) => {
    if (incomplete || !tryLock()) return;
    setPending(true);
    setFailure(null);
    const expectedVersion = candidate.version;
    run(
      mode === 'set'
        ? { method: 'PUT', body: { expectedVersion, leftOn } }
        : { method: 'DELETE', body: { expectedVersion, reason } },
    ).catch(release);
  };

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onCloseAutoFocus={onCloseAutoFocus}
      title={t(`${mode}.title`)}
      description={candidate.fullName}
      clampDescription
      {...(mode === 'clear'
        ? {
            reason: {
              label: t('reason'),
              maxLength: CANDIDATE_FLAG_REASON_MAX,
              countLength: serverTextLength,
            },
          }
        : {})}
      confirmLabel={t(`${mode}.confirm`)}
      pending={pending}
      error={failure && t(`error.${failure}`)}
      confirmBlocked={blocked || incomplete}
      blockedReason={!blocked && incomplete ? t('incomplete') : null}
      onConfirm={submit}
    >
      {mode === 'set' && (
        <FormField
          id={`former-left-on-${candidate.id}`}
          label={t('leftOn')}
          required
          error={leftOn && !dateValid ? t('dateInvalid') : undefined}
        >
          {(control) => (
            <Input
              {...control}
              type="date"
              min={CONSENT_DATE_MIN}
              max={today}
              value={leftOn}
              readOnly={pending}
              onChange={(event) => setLeftOn(event.target.value)}
            />
          )}
        </FormField>
      )}
    </ConfirmDialog>
  );
}
