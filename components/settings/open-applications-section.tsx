'use client';

import {
  useMutation,
  useQueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { selectClass } from '@/components/ui/filter-select';
import { Textarea } from '@/components/ui/textarea';
import { useReasonChars } from '@/components/ui/use-reason-chars';
import { ApiError } from '@/lib/api-client';
import { createAttemptKeys } from '@/lib/attempt-keys';
import {
  reassignApplicationsRequest,
  useRefreshUserCard,
  userReassignMutationKey,
} from '@/lib/queries/user-detail';
import { queryKeys } from '@/lib/query-keys';
import { reasonLength } from '@/lib/reason-length';
import { refusedTexts, takeRefused } from '@/lib/reason-refusals';
import type { OpenApplications } from '@/lib/schemas/open-applications';
import { toast } from '@/lib/toast';
import { REASSIGN_REASON_MAX } from '@/lib/user-constants';

type Failure =
  'stale' | 'notEligible' | 'selfBenefit' | 'rateLimited' | 'failed';

function failureOf(error: unknown): Failure {
  if (!(error instanceof ApiError)) return 'failed';
  if (error.code === 'SELF_BENEFIT_FORBIDDEN') return 'selfBenefit';
  if (error.code === 'OWNER_NOT_ELIGIBLE') return 'notEligible';
  if (error.status === 429) return 'rateLimited';
  if (error.status === 409 || error.status === 404) return 'stale';
  return 'failed';
}

export function OpenApplicationsSection({
  userId,
  query,
}: {
  userId: string;
  query: UseQueryResult<OpenApplications>;
}) {
  const t = useTranslations('settings.users.drawer.openApplications');
  const queryClient = useQueryClient();
  const refresh = useRefreshUserCard(userId);
  const id = useId();
  const [chosen, setChosen] = useState<Readonly<Record<string, string>>>({});
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<
    'reasonRequired' | 'reasonInvalid' | null
  >(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [attempts] = useState(() => createAttemptKeys());
  const sending = useRef(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [charsRef, chars] = useReasonChars(reason, refused);
  const mutation = useMutation({
    mutationKey: userReassignMutationKey(userId),
    mutationFn: (body: Parameters<typeof reassignApplicationsRequest>[0]) =>
      reassignApplicationsRequest(body, attempts.keyFor(body)),
    onSettled: () => {
      sending.current = false;
      return Promise.all([
        refresh(),
        queryClient.invalidateQueries({
          queryKey: queryKeys.candidatesAll(),
        }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.candidateAll(),
        }),
      ]);
    },
  });

  if (query.isLoading)
    return (
      <p role="status" className="text-muted-foreground text-sm">
        {t('loading')}
      </p>
    );
  if (query.isError)
    return (
      <div className="flex flex-col items-start gap-2 text-sm">
        <p role="alert" className="text-error-text">
          {t('loadError')}
        </p>
        <Button
          type="button"
          variant="outline"
          onClick={() => void query.refetch()}
        >
          {t('retry')}
        </Button>
      </div>
    );
  const data = query.data;
  if (!data || data.total === 0) return null;

  const replacementsFor = (verticalId: string) =>
    data.replacements.filter((person) => person.verticalId === verticalId);
  const picked = data.items.flatMap((item) => {
    const ownerId = chosen[item.applicationId];
    return ownerId &&
      replacementsFor(item.verticalId).some(
        (person) => person.userId === ownerId,
      )
      ? [
          {
            applicationId: item.applicationId,
            ownerId,
            expectedVersion: item.version,
          },
        ]
      : [];
  });
  const pending = mutation.isPending;
  const submit = () => {
    if (sending.current || picked.length === 0 || chars.focusIfInvalid())
      return;
    const length = reasonLength(reason);
    const invalid =
      length === 0
        ? 'reasonRequired'
        : length > REASSIGN_REASON_MAX
          ? 'reasonInvalid'
          : null;
    setReasonError(invalid);
    setFailure(null);
    if (invalid) {
      charsRef.current?.focus();
      return;
    }
    sending.current = true;
    mutation.mutate(
      { reason, items: picked },
      {
        onSuccess: ({ items }) => {
          toast.success(t('toast', { count: items.length }));
          setChosen({});
        },
        onError: (error, sent) => {
          if (
            error instanceof ApiError &&
            error.code === 'IDEMPOTENCY_KEY_REUSED'
          )
            attempts.reset();
          if (takeRefused(refusedTexts(error, sent).reason, setRefused)) return;
          if (
            error instanceof ApiError &&
            error.fieldErrors.some(({ path }) => path === 'body.reason')
          )
            setReasonError('reasonInvalid');
          else setFailure(failureOf(error));
        },
      },
    );
  };

  return (
    <section
      aria-labelledby={`${id}-title`}
      className="border-border flex min-w-0 flex-col gap-3 rounded-lg border p-3"
    >
      <h3 id={`${id}-title`} className="text-sm font-medium">
        {t('title', { count: data.total })}
      </h3>
      <p className="text-muted-foreground text-sm">{t('description')}</p>
      {data.total > data.items.length && (
        <p className="text-muted-foreground text-xs">
          {t('shown', { shown: data.items.length, total: data.total })}
        </p>
      )}
      <ul className="flex flex-col gap-3">
        {data.items.map((item) => {
          const selectId = `${id}-${item.applicationId}`;
          const people = replacementsFor(item.verticalId);
          const name = item.candidateName ?? t('candidateUnavailable');
          return (
            <li
              key={item.applicationId}
              className="flex min-w-0 flex-col gap-1"
            >
              <Label
                htmlFor={selectId}
                className="[overflow-wrap:anywhere]"
                aria-label={t('replacementLabel', { name })}
              >
                {name}
              </Label>
              <span className="text-muted-foreground text-xs [overflow-wrap:anywhere]">
                {t('vacancy', {
                  number: item.vacancyNumber,
                  title: item.vacancyTitle,
                })}
              </span>
              {people.length === 0 ? (
                <p className="text-warning-text text-xs">
                  {t('noReplacement', { vertical: item.verticalName })}
                </p>
              ) : (
                <select
                  id={selectId}
                  aria-label={t('replacementLabel', {
                    name,
                  })}
                  className={selectClass}
                  disabled={pending}
                  value={chosen[item.applicationId] ?? ''}
                  onChange={(event) => {
                    const ownerId = event.target.value;
                    setChosen((current) => ({
                      ...current,
                      [item.applicationId]: ownerId,
                    }));
                    setFailure(null);
                  }}
                >
                  <option value="">{t('replacementPlaceholder')}</option>
                  {people.map((person) => (
                    <option key={person.userId} value={person.userId}>
                      {person.fullName}
                    </option>
                  ))}
                </select>
              )}
            </li>
          );
        })}
      </ul>
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${id}-reason`}>{t('reasonLabel')}</Label>
        <Textarea
          ref={charsRef}
          id={`${id}-reason`}
          value={reason}
          disabled={pending}
          aria-invalid={chars.invalid || reasonError ? true : undefined}
          aria-describedby={
            chars.invalid || reasonError
              ? `${id}-reason-error ${id}-reason-hint`
              : `${id}-reason-hint`
          }
          onChange={(event) => {
            setReason(event.target.value);
            setReasonError(null);
          }}
        />
        <div
          id={`${id}-reason-hint`}
          className="text-muted-foreground flex justify-between gap-3 text-xs"
        >
          <span>{t('reasonHint')}</span>
          <span>
            {t('reasonCount', {
              count: reasonLength(reason),
              max: REASSIGN_REASON_MAX,
            })}
          </span>
        </div>
        {(chars.invalid || reasonError) && (
          <p
            id={`${id}-reason-error`}
            role="alert"
            className="text-error-text text-sm"
          >
            {chars.error ??
              (reasonError && t(reasonError, { max: REASSIGN_REASON_MAX }))}
          </p>
        )}
      </div>
      {failure && (
        <p role="alert" className="text-error-text text-sm">
          {t(failure)}
        </p>
      )}
      <Button
        type="button"
        variant="outline"
        className="h-12 sm:h-10 sm:self-end"
        disabled={pending || picked.length === 0}
        aria-busy={pending}
        onClick={submit}
      >
        {pending ? t('submitting') : t('submit')}
      </Button>
    </section>
  );
}
