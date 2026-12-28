'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useId, useMemo, useRef, useState } from 'react';
import { useSubmissionLock } from '@/components/vacancies/use-submission-lock';
import { ApiError } from '@/lib/api-client';
import { classifyAddFailure, plainAddFailure } from '@/lib/application-add';
import { cloneSuggestionQueries, queryKeys } from '@/lib/query-keys';
import {
  mergeWarnings,
  warningsOfError,
  type PendingWarnings,
} from '@/lib/routing-warning-errors';
import {
  isActiveInGroup,
  isPositionGone,
  submitToPositionRequest,
} from '@/lib/submit-position';
import { OwnerPicker } from './owner-picker';
import { PipelineFormDialog } from './pipeline-form-dialog';
import { PositionRoutingFields } from './position-routing-fields';
import { RoutingWarnings } from './routing-warnings';
import { usePositionRouting } from './use-position-routing';

export default function SubmitPositionDialog({
  candidate,
  onClose,
  onSubmitted,
  onCloseAutoFocus,
}: {
  candidate: {
    readonly id: string;
    readonly fullName: string;
    readonly verticalId: string;
  };
  onClose: () => void;
  onSubmitted: (applicationId: string) => void;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const t = useTranslations('applications.submitPosition');
  const tRouting = useTranslations('applications.routing');
  const tFailure = useTranslations('applications.errors');
  const queryClient = useQueryClient();
  const fieldId = useId();
  const warningId = useId();
  const previewId = useId();
  const [positionId, setPositionId] = useState('');
  const [choosingOwner, setChoosingOwner] = useState(false);
  const [warnings, setWarnings] = useState<
    (PendingWarnings & { vacancyId: string }) | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const { mountedRef, busyRef, tryLock } = useSubmissionLock();
  const keys = useRef(new Map<string, string>());
  const initialFocus = useMemo(
    () => ({
      get current() {
        return document.getElementById(fieldId);
      },
    }),
    [fieldId],
  );
  const routing = usePositionRouting({
    candidate,
    positionId,
    onGone: () => {
      setPositionId('');
      setWarnings(null);
      setChoosingOwner(false);
      setError(t('positionUnavailable'));
    },
  });
  const { preview, choice, markGone } = routing;
  const shown = warnings?.vacancyId === choice?.vacancyId ? warnings : null;

  const choosePosition = (next: string) => {
    setPositionId(next);
    setWarnings(null);
    setError(null);
  };

  const submit = async (ownerId?: string) => {
    if (!choice || !tryLock()) return;
    setPending(true);
    setError(null);
    const body = {
      candidateId: candidate.id,
      positionId,
      expectedVacancyId: choice.vacancyId,
      ...(ownerId ? { ownerId } : {}),
      ...(shown ? { acknowledged: [...shown.codes] } : {}),
    };
    const slot = JSON.stringify(body);
    const key = keys.current.get(slot) ?? crypto.randomUUID();
    keys.current.set(slot, key);
    try {
      const created = await submitToPositionRequest(body, key);
      await Promise.all([
        queryClient.invalidateQueries(cloneSuggestionQueries),
        ...[
          queryKeys.candidate(candidate.id),
          queryKeys.candidatesAll(),
          queryKeys.tasksMe(),
          queryKeys.vacancyApplicationsAll(choice.vacancyId),
          queryKeys.vacancyHistory(choice.vacancyId),
          queryKeys.vacancy(choice.vacancyId),
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      ]);
      if (mountedRef.current) onSubmitted(created.id);
    } catch (failed) {
      const failure = classifyAddFailure(failed);
      const unknown = failure === 'network' || failure === 'rateLimited';
      if (!unknown) keys.current.delete(slot);
      const code = failed instanceof ApiError ? failed.code : null;
      const next = warningsOfError(failed);
      if (!mountedRef.current) return;
      if (next)
        setWarnings({
          ...mergeWarnings(shown, next),
          vacancyId: choice.vacancyId,
        });
      else if (isPositionGone(failed)) markGone();
      else if (code === 'STALE_STATE') {
        setWarnings(null);
        setChoosingOwner(false);
        setError(t('stale'));
        await Promise.all([
          preview.refetch(),
          queryClient.invalidateQueries({
            queryKey: queryKeys.candidate(candidate.id),
          }),
        ]);
      } else if (failure === 'ownerRequired') setChoosingOwner(true);
      else if (code === 'ROUTING_CHOICE_CHANGED') {
        setWarnings(null);
        setChoosingOwner(false);
        setError(tRouting('choiceChanged'));
        await preview.refetch();
      } else if (code === 'ROUTING_NO_VACANCY' || isActiveInGroup(failed)) {
        setChoosingOwner(false);
        await preview.refetch();
      } else if (failure === 'ownerNotEligible') {
        setError(tFailure(failure));
        await queryClient.invalidateQueries({
          queryKey: queryKeys.applicationOwners(candidate.id),
        });
      } else {
        const text = plainAddFailure(failure);
        if (text === 'ownerNotAllowed') setChoosingOwner(false);
        setError(tFailure(text));
        if (!unknown) void preview.refetch();
      }
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setPending(false);
    }
  };

  return (
    <PipelineFormDialog
      title={t('title')}
      description={candidate.fullName}
      consequence={[]}
      confirmLabel={t('title')}
      confirmHidden={choosingOwner}
      pending={pending}
      error={error}
      confirmBlocked={!choice}
      blockedReason={null}
      blockedBy={positionId ? previewId : fieldId}
      describedBy={shown ? warningId : undefined}
      initialFocus={initialFocus}
      onConfirm={() => void submit()}
      onClose={onClose}
      {...(onCloseAutoFocus ? { onCloseAutoFocus } : {})}
    >
      {choosingOwner ? (
        <>
          {shown && <RoutingWarnings id={warningId} warnings={shown} />}
          <OwnerPicker
            candidateId={candidate.id}
            pickLabel={t('title')}
            pending={pending}
            locked={pending}
            onPick={(ownerId) => void submit(ownerId)}
            onBack={() => {
              setWarnings(null);
              setError(null);
              setChoosingOwner(false);
            }}
          />
        </>
      ) : (
        <>
          <PositionRoutingFields
            fieldId={fieldId}
            previewId={previewId}
            positionId={positionId}
            routing={routing}
            readOnly={pending}
            onValueChange={choosePosition}
          />
          {shown && <RoutingWarnings id={warningId} warnings={shown} />}
        </>
      )}
    </PipelineFormDialog>
  );
}
