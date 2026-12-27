'use client';

import { refusedTexts, takeRefused } from '@/lib/reason-refusals';
import { captureCandidateMutation } from './candidate-mutation-capture';
import {
  useCandidateActionLifetime,
  type CandidateActionLifetimeProps,
} from './use-candidate-action-lifetime';

import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { useSubmissionLock } from '@/components/vacancies/use-submission-lock';
import { apiRequest, isSessionLoss } from '@/lib/api-client';
import {
  classifyFormerEmployeeFailure,
  formerEmployeeRequest,
  type FormerEmployeeChange,
  type FormerEmployeeFailure,
} from '@/lib/candidate-flag-request';
import { CONSENT_DATE_MIN } from '@/lib/candidate-options';
import { kyivDate } from '@/lib/kyiv-date';
import { candidateCardQuery } from '@/lib/queries/candidate-card';
import { queryKeys } from '@/lib/query-keys';

import {
  candidateCardSchema,
  type CandidateCard,
} from '@/lib/schemas/candidate-card';
import { CANDIDATE_FLAG_REASON_MAX } from '@/lib/schemas/candidate-flag';

import { serverTextLength } from '@/lib/text-length';
import { toast } from '@/lib/toast';

const BLOCKING: readonly FormerEmployeeFailure[] = [
  'alreadySet',
  'forbidden',
  'gone',
];
const OUTDATED: readonly FormerEmployeeFailure[] = [...BLOCKING, 'stale'];

export interface FormerEmployeeDialogProps extends Required<CandidateActionLifetimeProps> {
  mode: 'set' | 'clear';
  candidate: { id: string; fullName: string; version: number };
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
}

export default function FormerEmployeeDialog(props: FormerEmployeeDialogProps) {
  const lifetime = useCandidateActionLifetime(props.opening, props.history);
  const [terminal, setTerminal] = useState<FormerEmployeeFailure | null>(null);
  const t = useTranslations('candidates.former');
  const common = useTranslations('common');
  const matched =
    props.opening === props.history.opening &&
    props.opening.candidateId === props.candidate.id &&
    props.opening.version === props.candidate.version &&
    props.opening.mode === props.mode;
  const failure = terminal ?? lifetime.failure ?? (!matched ? 'stale' : null);
  if (failure !== null)
    return (
      <ConfirmDialog
        open
        title={t(`${props.mode}.title`)}
        error={t(`error.${failure}`)}
        confirmLabel={common('close')}
        onConfirm={props.onClose}
        onOpenChange={(open) => {
          if (!open) props.onClose();
        }}
        onCloseAutoFocus={props.onCloseAutoFocus}
      />
    );
  return (
    <FormerEmployeeForm
      {...props}
      semantic={lifetime.capture}
      retire={(next) => setTerminal((previous) => previous ?? next)}
    />
  );
}

function FormerEmployeeForm({
  mode,
  candidate,
  opening,
  authority,
  onClose,
  onCloseAutoFocus,
  semantic,
  retire,
}: FormerEmployeeDialogProps & {
  semantic: () => { isCurrent: () => boolean };
  retire: (failure: FormerEmployeeFailure) => void;
}) {
  const t = useTranslations('candidates.former');
  const queryClient = useQueryClient();
  const { mountedRef, busyRef, tryLock } = useSubmissionLock();
  const [leftOn, setLeftOn] = useState('');
  const [refused, setRefused] = useState<string | null>(null);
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

  const run = async (change: FormerEmployeeChange) => {
    const active = authority.capture();
    const retained = authority.captureMutation(captureCandidateMutation);
    const intent = semantic();
    const current = () =>
      mountedRef.current &&
      active.isCurrent() &&
      retained.isCurrent() &&
      intent.isCurrent();
    const invalidate = () => {
      for (const queryKey of [cardKey, queryKeys.candidatesAll()])
        queryClient.invalidateQueries({ queryKey }).catch(() => undefined);
    };
    try {
      if (!current()) return;
      await queryClient.cancelQueries({ queryKey: cardKey });
      if (!current()) return;
      let card: CandidateCard;
      try {
        card = await formerEmployeeRequest(candidate.id, change, current);
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError')
          return;
        if (!current()) return;
        if (isSessionLoss(error)) {
          retire('forbidden');
          invalidate();
          return;
        }
        const next = classifyFormerEmployeeFailure(error);
        let stored: CandidateCard | null = null;
        if (next === 'stale' && current() && retained.canPublish()) {
          try {
            const read = await apiRequest(
              `/candidates/${encodeURIComponent(candidate.id)}`,
              { schema: candidateCardSchema, background: true },
            );
            if (!current() || !retained.canPublish()) return;
            if (
              change.method === 'PUT'
                ? read.formerEmployee === true &&
                  read.formerEmployeeLeftOn === change.body.leftOn
                : read.formerEmployee === false
            )
              stored = read;
          } catch (readError) {
            if (!current()) return;
            const readFailure = classifyFormerEmployeeFailure(readError);
            if (
              readFailure === 'gone' ||
              readFailure === 'forbidden' ||
              readFailure === 'mfaRequired' ||
              isSessionLoss(readError)
            ) {
              retire(isSessionLoss(readError) ? 'forbidden' : readFailure);
              invalidate();
              return;
            }
          }
        }
        if (!stored) {
          if (OUTDATED.includes(next) || next === 'mfaRequired') {
            retire(next);
            invalidate();
          } else if (
            change.method !== 'DELETE' ||
            !takeRefused(refusedTexts(error, change.body).reason, setRefused)
          )
            setFailure(next);
          return;
        }
        card = stored;
      }
      const showSuccess = current();
      if (retained.canPublish() && intent.isCurrent())
        queryClient.setQueryData(
          candidateCardQuery(candidate.id).queryKey,
          card,
        );
      invalidate();
      if (showSuccess) {
        onClose();
        toast.success(t(`${mode}.done`));
      }
    } finally {
      retained.dispose();
      release();
    }
  };

  const submit = (reason: string) => {
    if (incomplete || !tryLock()) return;
    setPending(true);
    setFailure(null);
    const expectedVersion = opening.version;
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
              refused,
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
