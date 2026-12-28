'use client';

import { type UseQueryResult, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { useSubmissionLock } from '@/components/vacancies/use-submission-lock';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useReasonChars } from '@/components/ui/use-reason-chars';
import { isSessionLoss } from '@/lib/api-client';
import {
  classifyCloseFailure,
  closeApplicationRequest,
  type CloseFailure,
  type CloseKind,
} from '@/lib/candidate-close';
import { refreshApplicationCaches } from '@/lib/application-refresh';
import {
  isUnfinishedPolygraph,
  POLYGRAPH_FAILED_REASON,
} from '@/lib/polygraph-options';
import { refusedTexts, takeRefused } from '@/lib/reason-refusals';
import { queryKeys } from '@/lib/query-keys';
import type { RejectionReasonOptions } from '@/lib/schemas/application';
import { APPLICATION_CLOSE_COMMENT_MAX } from '@/lib/schemas/application';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
import { serverTextLength } from '@/lib/text-length';
import { toast } from '@/lib/toast';
import { hasVisibleChar } from '@/lib/visible-text';

const changesCard = (failure: CloseFailure) =>
  failure === 'stale' || failure === 'forbidden' || failure === 'gone';

export interface CloseApplicationDialogProps {
  candidate: { id: string; fullName: string };
  application: CandidateCard['applications'][number];
  kind: CloseKind;
  initialReason?: string | undefined;
  capture: () => { isCurrent: () => boolean };
  reasons: UseQueryResult<RejectionReasonOptions, Error>;
  retire: (failure: CloseFailure) => void;
  onClose: () => void;
  onClosed: () => void;
  onCommitted?: (() => boolean | void) | undefined;
  onCloseAutoFocus: (event: Event) => void;
}

export default function CloseApplicationDialog({
  candidate,
  application,
  kind,
  initialReason = '',
  capture,
  reasons,
  retire,
  onClose,
  onClosed,
  onCommitted,
  onCloseAutoFocus,
}: CloseApplicationDialogProps) {
  const t = useTranslations('candidates.close');
  const form = useTranslations('candidates.form.errors');
  const common = useTranslations('common');
  const tPolygraph = useTranslations('applications.polygraph');
  const queryClient = useQueryClient();
  const reasonId = useId();
  const commentId = useId();
  const rejecting = kind === 'reject';
  const afterPolygraph = rejecting && initialReason === POLYGRAPH_FAILED_REASON;
  const { mountedRef, busyRef, tryLock } = useSubmissionLock();
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<CloseFailure | null>(null);
  const [reasonCode, setReasonCode] = useState(initialReason);
  const [comment, setComment] = useState('');
  const [refused, setRefused] = useState<string | null>(null);
  const attempt = useRef<{ signature: string; key: string } | null>(null);

  const generation = useRef(0);
  useLayoutEffect(
    () => () => {
      generation.current += 1;
      attempt.current = null;
    },
    [],
  );

  const offered = [
    ...(afterPolygraph && reasons.data
      ? [
          {
            code: POLYGRAPH_FAILED_REASON,
            label: t('polygraphFailed'),
            requiresComment: true,
          },
        ]
      : []),
    ...(reasons.data?.items ?? []),
  ];
  const [charsRef, chars] = useReasonChars(
    comment.trim(),
    refused,
    afterPolygraph ? form('invalidChars') : undefined,
  );
  const reason = offered.find((item) => item.code === reasonCode);
  const length = serverTextLength(comment);
  const tooLong = length > APPLICATION_CLOSE_COMMENT_MAX;
  const commentRequired = afterPolygraph || reason?.requiresComment === true;
  const blocker =
    rejecting && !reason
      ? t('needReason')
      : commentRequired && !hasVisibleChar(comment)
        ? t('needComment')
        : tooLong
          ? t('commentTooLong', { max: APPLICATION_CLOSE_COMMENT_MAX })
          : null;
  const allowed = rejecting ? application.canReject : application.canWithdraw;

  const release = () => {
    busyRef.current = false;
    if (mountedRef.current) setPending(false);
  };

  const refresh = () =>
    refreshApplicationCaches(queryClient, candidate.id, application.vacancy.id);

  const run = async () => {
    const body = {
      expectedVersion: application.version,
      ...(rejecting ? { reasonCode } : {}),
      ...(hasVisibleChar(comment) ? { comment: comment.trim() } : {}),
    };
    const signature = JSON.stringify(body);
    const frozen =
      attempt.current?.signature === signature
        ? attempt.current
        : { signature, key: crypto.randomUUID() };
    attempt.current = frozen;
    const access = capture();
    const operation = generation.current;
    const current = () =>
      mountedRef.current &&
      operation === generation.current &&
      access.isCurrent();
    try {
      if (!current()) {
        attempt.current = null;
        release();
        return;
      }
      await queryClient.cancelQueries({
        queryKey: queryKeys.candidate(candidate.id),
      });
      if (!current()) {
        attempt.current = null;
        release();
        return;
      }
      await closeApplicationRequest(
        application.id,
        kind,
        body,
        frozen.key,
        current,
        afterPolygraph,
      );
    } catch (error) {
      if (!current()) {
        attempt.current = null;
        release();
        return;
      }
      const next = classifyCloseFailure(error);
      if (!['network', 'failed', 'rateLimited'].includes(next))
        attempt.current = null;
      if (isSessionLoss(error) || changesCard(next)) refresh();
      else if (next === 'invalid' && rejecting) void reasons.refetch();
      if (
        next === 'forbidden' ||
        next === 'gone' ||
        next === 'mfaRequired' ||
        next === 'stale' ||
        isSessionLoss(error)
      ) {
        retire(next);
      } else if (!takeRefused(refusedTexts(error, body).comment, setRefused))
        setFailure(next);
      release();
      return;
    }
    attempt.current = null;
    const noticeFollows = onCommitted?.() === true;
    let showSuccess = false;
    try {
      await queryClient.cancelQueries({
        queryKey: queryKeys.candidate(candidate.id),
      });
      showSuccess = current();
    } finally {
      refresh();
    }
    if (showSuccess && current()) {
      onClosed();
      if (!noticeFollows)
        toast.success(t(rejecting ? 'rejected' : 'withdrawn'));
    }
  };

  const submit = () => {
    if (!tryLock()) return;
    setPending(true);
    setFailure(null);
    run().catch(release);
  };

  return (
    <ConfirmDialog
      open
      tone={rejecting ? 'destructive' : 'neutral'}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onCloseAutoFocus={onCloseAutoFocus}
      title={t(rejecting ? 'rejectTitle' : 'withdrawTitle')}
      description={candidate.fullName}
      clampDescription
      consequence={[
        t('consequence', { vacancy: application.vacancy.title }),
        ...(application.stage === 'SUBMITTED_TO_TL'
          ? [t('consequenceDecision')]
          : []),
        ...(isUnfinishedPolygraph(application.polygraph)
          ? [tPolygraph('cancelConsequence')]
          : []),
      ]}
      confirmLabel={t(rejecting ? 'rejectConfirm' : 'withdrawConfirm')}
      pending={pending}
      error={
        failure ? t(`error.${failure}`) : !allowed ? t('error.stale') : null
      }
      blockedReason={allowed && !chars.invalid ? blocker : null}
      confirmBlocked={
        !allowed ||
        (!chars.invalid && blocker !== null) ||
        failure === 'forbidden' ||
        failure === 'gone'
      }
      onConfirm={() => {
        if (!chars.focusIfInvalid()) submit();
      }}
    >
      {rejecting &&
        (reasons.isError ? (
          <div role="alert" className="text-error-text space-y-2 text-sm">
            <p>{t('reasonsFailed')}</p>
            <Button
              type="button"
              variant="outline"
              className="h-11"
              onClick={() => void reasons.refetch()}
            >
              {common('retry')}
            </Button>
          </div>
        ) : (
          <FormField id={reasonId} label={t('reason')} required>
            {(control) => (
              <Select
                {...control}
                value={reasonCode}
                onValueChange={setReasonCode}
                placeholder={t(
                  reasons.data ? 'reasonPlaceholder' : 'reasonsLoading',
                )}
                disabled={!reasons.data || pending}
                options={offered.map((item) => ({
                  value: item.code,
                  label: item.label,
                }))}
              />
            )}
          </FormField>
        ))}
      <FormField
        id={commentId}
        label={t('comment')}
        required={commentRequired}
        error={chars.error}
        counter={{
          count: length,
          max: APPLICATION_CLOSE_COMMENT_MAX,
          warnFrom: Math.ceil(APPLICATION_CLOSE_COMMENT_MAX * 0.9),
        }}
      >
        {(control) => (
          <Textarea
            {...control}
            ref={charsRef}
            value={comment}
            readOnly={pending}
            aria-readonly={pending || undefined}
            onChange={(event) => setComment(event.target.value)}
          />
        )}
      </FormField>
    </ConfirmDialog>
  );
}
