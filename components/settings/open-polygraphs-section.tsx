'use client';

import {
  useMutation,
  useQueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { selectClass } from '@/components/ui/filter-select';
import { Label } from '@/components/ui/label';
import { ApiError } from '@/lib/api-client';
import { createAttemptKeys } from '@/lib/attempt-keys';
import {
  handOverPolygraphRequest,
  useRefreshUserCard,
  userReassignMutationKey,
} from '@/lib/queries/user-detail';
import { queryKeys } from '@/lib/query-keys';
import type { OpenPolygraphs } from '@/lib/schemas/open-applications';
import { toast } from '@/lib/toast';

type Failure = 'stale' | 'notEligible' | 'rateLimited' | 'failed';

function failureOf(error: unknown): Failure {
  if (!(error instanceof ApiError)) return 'failed';
  if (error.fieldErrors.some(({ code }) => code === 'not_eligible'))
    return 'notEligible';
  if (error.status === 429) return 'rateLimited';
  if (error.status === 409 || error.status === 404) return 'stale';
  return 'failed';
}

export function OpenPolygraphsSection({
  userId,
  query,
}: {
  userId: string;
  query: UseQueryResult<OpenPolygraphs>;
}) {
  const t = useTranslations('settings.users.drawer.openPolygraphs');
  const tShared = useTranslations('settings.users.drawer.openApplications');
  const queryClient = useQueryClient();
  const refresh = useRefreshUserCard(userId);
  const id = useId();
  const [chosen, setChosen] = useState<Readonly<Record<string, string>>>({});
  const [failure, setFailure] = useState<Failure | null>(null);
  const [attempts] = useState(() => createAttemptKeys());
  const sending = useRef(false);
  const mutation = useMutation({
    mutationKey: userReassignMutationKey(userId),
    mutationFn: async (
      items: readonly {
        applicationId: string;
        expectedVersion: number;
        hrUserId: string;
      }[],
    ) => {
      for (const { applicationId, ...item } of items) {
        const body = { ...item, handover: true as const };
        await handOverPolygraphRequest(
          applicationId,
          body,
          attempts.keyFor({ applicationId, ...body }),
        );
      }
      return items.length;
    },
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
          {tShared('retry')}
        </Button>
      </div>
    );
  const data = query.data;
  if (!data || data.total === 0) return null;

  const assigneesFor = (verticalId: string) =>
    data.assignees.filter((person) => person.verticalId === verticalId);
  const picked = data.items.flatMap((item) => {
    const hrUserId = chosen[item.applicationId];
    return hrUserId &&
      assigneesFor(item.verticalId).some((person) => person.userId === hrUserId)
      ? [
          {
            applicationId: item.applicationId,
            hrUserId,
            expectedVersion: item.version,
          },
        ]
      : [];
  });
  const pending = mutation.isPending;
  const submit = () => {
    if (sending.current || picked.length === 0) return;
    sending.current = true;
    setFailure(null);
    mutation.mutate(picked, {
      onSuccess: (count) => {
        toast.success(t('toast', { count }));
        setChosen({});
      },
      onError: (error) => {
        if (
          error instanceof ApiError &&
          error.code === 'IDEMPOTENCY_KEY_REUSED'
        )
          attempts.reset();
        setFailure(failureOf(error));
      },
    });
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
          {tShared('shown', { shown: data.items.length, total: data.total })}
        </p>
      )}
      <ul className="flex flex-col gap-3">
        {data.items.map((item) => {
          const selectId = `${id}-${item.applicationId}`;
          const people = assigneesFor(item.verticalId);
          const name = item.candidateName ?? tShared('candidateUnavailable');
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
                {tShared('vacancy', {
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
                  aria-label={t('replacementLabel', { name })}
                  className={selectClass}
                  disabled={pending}
                  value={chosen[item.applicationId] ?? ''}
                  onChange={(event) => {
                    const hrUserId = event.target.value;
                    setChosen((current) => ({
                      ...current,
                      [item.applicationId]: hrUserId,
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
      {failure && (
        <p role="alert" className="text-error-text text-sm">
          {failure === 'stale' ? tShared(failure) : t(failure)}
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
        {pending ? tShared('submitting') : tShared('submit')}
      </Button>
    </section>
  );
}
