'use client';

import {
  useQuery,
  useQueryClient,
  type InvalidateQueryFilters,
} from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useId, useRef, useState } from 'react';
import { useSubmissionLock } from '@/components/vacancies/use-submission-lock';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { isSessionLoss } from '@/lib/api-client';
import {
  classifyCloseFailure,
  closeApplicationRequest,
  type CloseFailure,
  type CloseKind,
} from '@/lib/candidate-close';
import { queryKeys } from '@/lib/query-keys';
import { rejectionReasonsQuery } from '@/lib/queries/rejection-reasons';
import { isSameActor } from '@/lib/same-actor';
import { APPLICATION_CLOSE_COMMENT_MAX } from '@/lib/schemas/application';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
import type { Me } from '@/lib/schemas/me';
import { serverTextLength } from '@/lib/text-length';
import { toast } from '@/lib/toast';
import { hasVisibleChar } from '@/lib/visible-text';

const changesCard = (failure: CloseFailure) =>
  failure === 'stale' || failure === 'forbidden' || failure === 'gone';

export interface CloseApplicationDialogProps {
  candidate: { id: string; fullName: string };
  application: CandidateCard['applications'][number];
  kind: CloseKind;
  onClose: () => void;
  onClosed: () => void;
  onCloseAutoFocus: (event: Event) => void;
}

export default function CloseApplicationDialog({
  candidate,
  application,
  kind,
  onClose,
  onClosed,
  onCloseAutoFocus,
}: CloseApplicationDialogProps) {
  const t = useTranslations('candidates.close');
  const common = useTranslations('common');
  const queryClient = useQueryClient();
  const reasonId = useId();
  const commentId = useId();
  const rejecting = kind === 'reject';
  const reasons = useQuery({
    ...rejectionReasonsQuery(),
    enabled: rejecting,
  });
  const { mountedRef, busyRef, tryLock } = useSubmissionLock();
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<CloseFailure | null>(null);
  const [reasonCode, setReasonCode] = useState('');
  const [comment, setComment] = useState('');
  const attempt = useRef<{ signature: string; key: string } | null>(null);

  const reason = reasons.data?.items.find((item) => item.code === reasonCode);
  const length = serverTextLength(comment);
  const tooLong = length > APPLICATION_CLOSE_COMMENT_MAX;
  const commentRequired = reason?.requiresComment === true;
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

  const refresh = () => {
    const vacancyId = application.vacancy.id;
    const targets: InvalidateQueryFilters[] = [
      { queryKey: queryKeys.candidate(candidate.id) },
      { queryKey: queryKeys.candidatesAll() },
      { queryKey: queryKeys.vacancyApplicationsAll(vacancyId) },
      { queryKey: queryKeys.vacancyPoolAll(vacancyId) },
      { queryKey: queryKeys.vacancyHistory(vacancyId) },
      { queryKey: queryKeys.vacancy(vacancyId), exact: true },
      { queryKey: queryKeys.vacanciesAll() },
      { queryKey: queryKeys.dashboardKpi() },
      { queryKey: queryKeys.globalSearchAll() },
    ];
    for (const target of targets)
      queryClient.invalidateQueries(target).catch(() => undefined);
  };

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
    const actorId = queryClient.getQueryData<Me>(queryKeys.me())?.user.id;
    try {
      await queryClient.cancelQueries({
        queryKey: queryKeys.candidate(candidate.id),
      });
      await closeApplicationRequest(application.id, kind, body, frozen.key);
    } catch (error) {
      const next = classifyCloseFailure(error);
      if (next !== 'network' && next !== 'failed') attempt.current = null;
      if (isSessionLoss(error) || changesCard(next)) refresh();
      else if (next === 'invalid' && rejecting) void reasons.refetch();
      if (mountedRef.current) setFailure(next);
      release();
      return;
    }
    attempt.current = null;
    const mounted = mountedRef.current;
    if (mounted) onClosed();
    refresh();
    if (mounted || (actorId && (await isSameActor(actorId))))
      toast.success(t(rejecting ? 'rejected' : 'withdrawn'));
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
      consequence={[t('consequence', { vacancy: application.vacancy.title })]}
      confirmLabel={t(rejecting ? 'rejectConfirm' : 'withdrawConfirm')}
      pending={pending}
      error={
        failure ? t(`error.${failure}`) : !allowed ? t('error.stale') : null
      }
      blockedReason={allowed ? blocker : null}
      confirmBlocked={
        !allowed ||
        blocker !== null ||
        failure === 'forbidden' ||
        failure === 'gone'
      }
      onConfirm={submit}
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
                options={(reasons.data?.items ?? []).map((item) => ({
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
        counter={{
          count: length,
          max: APPLICATION_CLOSE_COMMENT_MAX,
          warnFrom: Math.ceil(APPLICATION_CLOSE_COMMENT_MAX * 0.9),
        }}
      >
        {(control) => (
          <Textarea
            {...control}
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
