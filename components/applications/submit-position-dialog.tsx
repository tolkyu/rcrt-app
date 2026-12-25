'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { SectionError } from '@/components/states/section-error';
import { Combobox } from '@/components/ui/combobox';
import { FormField } from '@/components/ui/form-field';
import { useSubmissionLock } from '@/components/vacancies/use-submission-lock';
import { ApiError } from '@/lib/api-client';
import { classifyAddFailure } from '@/lib/application-add';
import { activePositionsQuery } from '@/lib/queries/positions';
import { routingPreviewQuery } from '@/lib/queries/routing-preview';
import { queryKeys } from '@/lib/query-keys';
import {
  mergeWarnings,
  warningsOfError,
  type PendingWarnings,
} from '@/lib/routing-warning-errors';
import { submitToPositionRequest } from '@/lib/submit-position';
import { OwnerPicker } from './owner-picker';
import { PipelineFormDialog } from './pipeline-form-dialog';
import { RoutingPreviewLine } from './routing-preview-line';
import { RoutingWarnings } from './routing-warnings';

const inGroup = (error: unknown) =>
  error instanceof ApiError && error.code === 'ACTIVE_APPLICATION_IN_GROUP';

const positionGone = (error: unknown) =>
  error instanceof ApiError &&
  error.fieldErrors.some(
    ({ code }) => code === 'invalid_position' || code === 'position_inactive',
  );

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
  const [lostPositions, setLostPositions] = useState(0);
  const [positionId, setPositionId] = useState('');
  const [choosingOwner, setChoosingOwner] = useState(false);
  const [warnings, setWarnings] = useState<
    (PendingWarnings & { vacancyId: string }) | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const { mountedRef, busyRef, tryLock } = useSubmissionLock();
  const keys = useRef(new Map<string, string>());
  const positions = useQuery(activePositionsQuery(candidate.verticalId));
  const preview = useQuery({
    ...routingPreviewQuery(candidate.id, positionId),
    enabled: positionId !== '',
  });
  const options = useMemo(
    () =>
      (positions.data?.items ?? []).map((item) => ({
        value: item.id,
        label: item.name,
      })),
    [positions.data],
  );
  const initialFocus = useMemo(
    () => ({
      get current() {
        return document.getElementById(fieldId);
      },
    }),
    [fieldId],
  );
  const taken = inGroup(preview.error);
  const choice = preview.isError ? null : preview.data?.choice;
  const shown = warnings?.vacancyId === choice?.vacancyId ? warnings : null;

  const dropPosition = () => {
    setPositionId('');
    setWarnings(null);
    setChoosingOwner(false);
    setError(t('positionUnavailable'));
    setLostPositions((count) => count + 1);
  };
  if (positionId && positionGone(preview.error)) dropPosition();

  useEffect(() => {
    if (lostPositions)
      void queryClient.invalidateQueries({
        queryKey: queryKeys.positionsAll(),
      });
  }, [lostPositions, queryClient]);

  useEffect(() => {
    if (taken)
      void queryClient.invalidateQueries({
        queryKey: queryKeys.candidate(candidate.id),
      });
  }, [taken, candidate.id, queryClient]);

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
      await Promise.all(
        [
          queryKeys.candidate(candidate.id),
          queryKeys.candidatesAll(),
          queryKeys.tasksMe(),
          queryKeys.vacancyApplicationsAll(choice.vacancyId),
          queryKeys.vacancyHistory(choice.vacancyId),
          queryKeys.vacancy(choice.vacancyId),
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      );
      if (mountedRef.current) onSubmitted(created.id);
    } catch (failed) {
      const failure = classifyAddFailure(failed);
      if (failure !== 'network') keys.current.delete(slot);
      const code = failed instanceof ApiError ? failed.code : null;
      const next = warningsOfError(failed);
      if (!mountedRef.current) return;
      if (next)
        setWarnings({
          ...mergeWarnings(shown, next),
          vacancyId: choice.vacancyId,
        });
      else if (positionGone(failed)) dropPosition();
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
      } else if (code === 'ROUTING_NO_VACANCY' || inGroup(failed)) {
        setChoosingOwner(false);
        await preview.refetch();
      } else if (failure === 'ownerNotEligible') {
        setError(tFailure(failure));
        await queryClient.invalidateQueries({
          queryKey: queryKeys.applicationOwners(candidate.id),
        });
      } else {
        const text =
          failure === 'network' ||
          failure === 'rateLimited' ||
          failure === 'forbidden' ||
          failure === 'ownerNotAllowed'
            ? failure
            : failure === 'gone'
              ? 'forbidden'
              : 'failed';
        if (text === 'ownerNotAllowed') setChoosingOwner(false);
        setError(tFailure(text));
        if (failure !== 'network') void preview.refetch();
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
          <FormField id={fieldId} label={t('position')} required>
            {(control) => (
              <Combobox
                {...control}
                value={positionId}
                options={options}
                readOnly={pending}
                onValueChange={choosePosition}
              />
            )}
          </FormField>
          {positions.isError && (
            <SectionError
              onRetry={() => void positions.refetch()}
              retrying={positions.isFetching}
            />
          )}
          <div id={previewId}>
            {positionId &&
              (taken ? (
                <p role="status" className="text-sm">
                  {t('inGroup')}
                </p>
              ) : preview.isError ? (
                <SectionError
                  onRetry={() => void preview.refetch()}
                  retrying={preview.isFetching}
                />
              ) : (
                <RoutingPreviewLine choice={choice} />
              ))}
          </div>
          {shown && <RoutingWarnings id={warningId} warnings={shown} />}
        </>
      )}
    </PipelineFormDialog>
  );
}
