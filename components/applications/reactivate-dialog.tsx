'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { useSubmissionLock } from '@/components/vacancies/use-submission-lock';
import { ApiError, apiRequest } from '@/lib/api-client';
import { classifyAddFailure, plainAddFailure } from '@/lib/application-add';
import { refreshApplicationCaches } from '@/lib/application-refresh';
import { queryKeys } from '@/lib/query-keys';
import {
  mergeWarnings,
  warningsOfError,
  type PendingWarnings,
} from '@/lib/routing-warning-errors';
import type { ReactivateApplicationInput } from '@/lib/schemas/reactivate';
import { isActiveInGroup, isPositionGone } from '@/lib/submit-position';
import { OwnerPicker } from './owner-picker';
import { PipelineFormDialog } from './pipeline-form-dialog';
import { PositionRoutingFields } from './position-routing-fields';
import { ReactivateVacancyField } from './reactivate-vacancy-field';
import { RoutingWarnings } from './routing-warnings';
import { usePositionRouting } from './use-position-routing';

const SIDES = ['vacancy', 'position'] as const;
type Side = (typeof SIDES)[number];

interface Attempt {
  body: ReactivateApplicationInput;
  key: string;
}

const codeOf = (error: unknown) =>
  error instanceof ApiError ? error.code : null;

export default function ReactivateDialog({
  candidate,
  application,
  onClose,
  onReactivated,
  onCloseAutoFocus,
}: {
  candidate: {
    readonly id: string;
    readonly fullName: string;
    readonly verticalId: string;
  };
  application: {
    readonly id: string;
    readonly version: number;
    readonly vacancyId: string;
    readonly canReactivate: boolean;
  };
  onClose: () => void;
  onReactivated: (applicationId: string) => void;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const t = useTranslations('applications.reactivate');
  const tSubmit = useTranslations('applications.submitPosition');
  const tRouting = useTranslations('applications.routing');
  const tFailure = useTranslations('applications.errors');
  const queryClient = useQueryClient();
  const fieldId = useId();
  const warningId = useId();
  const previewId = useId();
  const [side, setSide] = useState<Side>('vacancy');
  const [vacancyId, setVacancyId] = useState('');
  const [positionId, setPositionId] = useState('');
  const [choosingOwner, setChoosingOwner] = useState(false);
  const [warnings, setWarnings] = useState<
    (PendingWarnings & { vacancyId: string }) | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [unsent, setUnsent] = useState<Attempt | null>(null);
  const [conflicted, setConflicted] = useState(false);
  const [pending, setPending] = useState(false);
  const { mountedRef, busyRef, tryLock } = useSubmissionLock();
  const switchRef = useRef<HTMLDivElement>(null);

  const reset = () => {
    setWarnings(null);
    setError(null);
    setUnsent(null);
    setConflicted(false);
    setChoosingOwner(false);
  };
  const routing = usePositionRouting({
    candidate,
    positionId,
    sourceApplicationId: application.id,
    onGone: () => {
      reset();
      setPositionId('');
      setError(tSubmit('positionUnavailable'));
    },
  });
  const { preview, choice, markGone } = routing;
  const targetVacancyId = side === 'vacancy' ? vacancyId : choice?.vacancyId;
  const shown = warnings?.vacancyId === targetVacancyId ? warnings : null;
  const lost = !application.canReactivate && !unsent && !conflicted;
  const blocked = !unsent && (!application.canReactivate || !targetVacancyId);

  useEffect(() => {
    if (lost && !pending) onClose();
  }, [lost, pending, onClose]);

  const bodyFor = (ownerId?: string): ReactivateApplicationInput | null => {
    if (unsent && unsent.body.ownerId === ownerId) return unsent.body;
    if (!targetVacancyId) return null;
    return {
      expectedVersion: application.version,
      ...(side === 'vacancy'
        ? { vacancyId: targetVacancyId }
        : { positionId, expectedVacancyId: targetVacancyId }),
      ...(ownerId ? { ownerId } : {}),
      ...(shown ? { acknowledged: [...shown.codes] } : {}),
    };
  };

  const refreshCard = () =>
    queryClient.invalidateQueries({
      queryKey: queryKeys.candidate(candidate.id),
    });

  const explain = async (failed: unknown, sent: ReactivateApplicationInput) => {
    const failure = classifyAddFailure(failed);
    const code = codeOf(failed);
    const next = warningsOfError(failed);
    const sentVacancyId =
      'vacancyId' in sent ? sent.vacancyId : sent.expectedVacancyId;
    if (next) {
      setWarnings({
        ...mergeWarnings(shown, next),
        vacancyId: sentVacancyId,
      });
      return;
    }
    if (failure === 'ownerRequired') {
      setChoosingOwner(true);
      return;
    }
    if (isPositionGone(failed)) {
      markGone();
      return;
    }
    if (code === 'STALE_STATE' || code === 'INVALID_TRANSITION') {
      setConflicted(true);
      setWarnings(null);
      setChoosingOwner(false);
      setError(tSubmit('stale'));
      await Promise.all([
        side === 'position' ? preview.refetch() : undefined,
        refreshCard(),
      ]);
    } else if (isActiveInGroup(failed)) {
      setConflicted(true);
      setChoosingOwner(false);
      setError(tSubmit('inGroup'));
      await refreshCard();
    } else if (code === 'VACANCY_NOT_OPEN' || code === 'VACANCY_CLOSED') {
      setWarnings(null);
      setChoosingOwner(false);
      setVacancyId('');
      setError(tRouting('vacancyClosed'));
      await queryClient.invalidateQueries({
        queryKey: queryKeys.vacanciesAll(),
      });
    } else if (code === 'ROUTING_CHOICE_CHANGED') {
      setWarnings(null);
      setChoosingOwner(false);
      setError(tRouting('choiceChanged'));
      await preview.refetch();
    } else if (code === 'ROUTING_NO_VACANCY') {
      setChoosingOwner(false);
      await preview.refetch();
    } else if (failure === 'ownerNotEligible') {
      setError(tFailure(failure));
      await queryClient.invalidateQueries({
        queryKey: queryKeys.applicationOwners(candidate.id),
      });
    } else {
      if (failure === 'ownerNotAllowed') setChoosingOwner(false);
      setError(
        tFailure(
          failure === 'mismatch' || (failure === 'gone' && side === 'vacancy')
            ? failure
            : plainAddFailure(failure),
        ),
      );
      if (failure !== 'network') await refreshCard();
    }
  };

  const submit = async (ownerId?: string) => {
    const body = bodyFor(ownerId);
    if (!body || !tryLock()) return;
    const attempt =
      unsent?.body === body ? unsent : { body, key: crypto.randomUUID() };
    setPending(true);
    setError(null);
    setConflicted(false);
    try {
      const { applicationSchema } = await import('@/lib/schemas/application');
      const created = await apiRequest(
        `/applications/${encodeURIComponent(application.id)}/reactivate`,
        {
          method: 'POST',
          body,
          headers: { 'Idempotency-Key': attempt.key },
          schema: applicationSchema,
        },
      );
      refreshApplicationCaches(
        queryClient,
        candidate.id,
        application.vacancyId,
        created.vacancyId,
      );
      await queryClient.invalidateQueries(
        { queryKey: queryKeys.candidate(candidate.id) },
        { cancelRefetch: false },
      );
      if (mountedRef.current) onReactivated(created.id);
    } catch (failed) {
      if (!mountedRef.current) return;
      const answered = failed instanceof ApiError && failed.status < 500;
      setUnsent(answered ? null : attempt);
      await explain(failed, body);
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setPending(false);
    }
  };

  const changeSide = (value: string) => {
    const next = SIDES.find((item) => item === value);
    if (!next || pending) return;
    reset();
    setVacancyId('');
    setPositionId('');
    setSide(next);
  };

  return (
    <PipelineFormDialog
      title={t('title')}
      description={candidate.fullName}
      consequence={[t('consequence')]}
      confirmLabel={t('title')}
      confirmHidden={choosingOwner}
      pending={pending}
      error={error}
      confirmBlocked={blocked}
      blockedReason={null}
      blockedBy={
        !application.canReactivate
          ? undefined
          : side === 'position' && positionId
            ? previewId
            : fieldId
      }
      describedBy={shown ? warningId : undefined}
      initialFocus={switchRef}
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
          <SegmentedControl
            ref={switchRef}
            aria-label={t('title')}
            value={side}
            disabled={pending}
            onValueChange={changeSide}
            options={SIDES.map((value) => ({ value, label: t(value) }))}
          />
          {side === 'vacancy' ? (
            <ReactivateVacancyField
              fieldId={fieldId}
              verticalId={candidate.verticalId}
              vacancyId={vacancyId}
              readOnly={pending}
              onValueChange={(value) => {
                reset();
                setVacancyId(value);
              }}
            />
          ) : (
            <PositionRoutingFields
              fieldId={fieldId}
              previewId={previewId}
              positionId={positionId}
              routing={routing}
              readOnly={pending}
              onValueChange={(value) => {
                reset();
                setPositionId(value);
              }}
            />
          )}
          {shown && <RoutingWarnings id={warningId} warnings={shown} />}
        </>
      )}
    </PipelineFormDialog>
  );
}
