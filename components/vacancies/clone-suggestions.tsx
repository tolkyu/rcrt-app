'use client';

import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { UserPlus } from 'lucide-react';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { flushSync } from 'react-dom';
import { OwnerPicker } from '@/components/applications/owner-picker';
import { RoutingWarnings } from '@/components/applications/routing-warnings';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DisabledReason } from '@/components/ui/disabled-reason';
import { ApiError } from '@/lib/api-client';
import { refreshApplicationCaches } from '@/lib/application-refresh';
import { DATE_ONLY } from '@/lib/format';
import { cloneSuggestionsQuery } from '@/lib/queries/clone-suggestions';
import { queryKeys } from '@/lib/query-keys';
import type { PendingWarnings } from '@/lib/routing-warning-errors';
import type { CloneSuggestion } from '@/lib/schemas/clone-suggestion';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import { CloneSuggestionsSkeleton } from './clone-suggestions-section';
import { useAddApplication } from './use-add-application';

type Source = NonNullable<VacancyDetail['cloneSource']>;

const GONE_STATUSES: readonly number[] = [403, 404, 409];

function SuggestionRow({
  item,
  source,
  pending,
  locked,
  blockedReason,
  warnings,
  choosing,
  onAdd,
  onPick,
  onBack,
}: {
  item: CloneSuggestion;
  source: Source;
  pending: boolean;
  locked: boolean;
  blockedReason: string | null;
  warnings: PendingWarnings | null;
  choosing: boolean;
  onAdd: () => void;
  onPick: (ownerId: string) => void;
  onBack: () => void;
}) {
  const t = useTranslations('vacancies.cloneSuggestions');
  const tPool = useTranslations('vacancies.pool');
  const tCard = useTranslations('candidates.card');
  const format = useFormatter();
  const warningId = useId();
  const addRef = useRef<HTMLButtonElement>(null);
  const button = (
    <Button
      ref={addRef}
      variant="outline"
      className="h-11 w-full sm:w-auto"
      aria-disabled={locked || undefined}
      aria-label={tPool('addLabel', { name: item.fullName })}
      aria-describedby={warnings ? warningId : undefined}
      onClick={() => {
        if (!locked) onAdd();
      }}
    >
      <UserPlus aria-hidden="true" />
      {pending ? tPool('adding') : t('add')}
    </Button>
  );
  return (
    <li className="border-border relative flex min-w-0 flex-col gap-3 rounded-lg border p-3">
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 flex-col gap-1 [overflow-wrap:anywhere]">
          <Link
            href={`/candidates/${item.id}`}
            className="text-foreground text-sm font-medium after:absolute after:inset-0 after:rounded-lg"
          >
            {item.fullName}
          </Link>
          {item.currentTitle && (
            <span className="text-muted-foreground text-sm">
              {item.currentTitle}
            </span>
          )}
          <span className="text-sm">{item.reason}</span>
          <span className="text-muted-foreground flex flex-wrap gap-x-2 text-xs">
            <span>
              {t('rejectedOn', {
                date: format.dateTime(new Date(item.rejectedOn), {
                  ...DATE_ONLY,
                  timeZone: 'UTC',
                }),
              })}
            </span>
            {source.vacancyId ? (
              <Link
                href={`/vacancies/${source.vacancyId}`}
                className="relative z-10 underline after:absolute after:-inset-x-2 after:-inset-y-3"
              >
                {source.number}
              </Link>
            ) : (
              <span>{source.number}</span>
            )}
          </span>
          {item.formerEmployee && (
            <Badge className="self-start">{tCard('formerEmployee')}</Badge>
          )}
        </div>
        {!choosing && (
          <div className="relative z-10 flex shrink-0 flex-col sm:max-w-64 sm:items-end">
            {blockedReason ? (
              <DisabledReason
                reason={blockedReason}
                className="w-full sm:w-auto"
              >
                {button}
              </DisabledReason>
            ) : (
              button
            )}
          </div>
        )}
      </div>
      {(warnings || choosing) && (
        <div className="relative z-10 flex flex-col gap-3">
          {warnings && <RoutingWarnings id={warningId} warnings={warnings} />}
          {choosing && (
            <OwnerPicker
              candidateId={item.id}
              pending={pending}
              locked={locked}
              onPick={onPick}
              onBack={() => {
                flushSync(onBack);
                addRef.current?.focus();
              }}
            />
          )}
        </div>
      )}
    </li>
  );
}

export default function CloneSuggestions({
  vacancyId,
  status,
  source,
  headingRef,
}: {
  vacancyId: string;
  status: VacancyDetail['status'];
  source: Source;
  headingRef: RefObject<HTMLHeadingElement | null>;
}) {
  const t = useTranslations('vacancies.cloneSuggestions');
  const tPool = useTranslations('vacancies.pool');
  const queryClient = useQueryClient();
  const list = useInfiniteQuery(cloneSuggestionsQuery(vacancyId));
  const items = useMemo(
    () => list.data?.pages.flatMap((page) => page.items),
    [list.data],
  );
  const [choosing, setChoosing] = useState<string | null>(null);

  const lostAccess =
    list.error instanceof ApiError && GONE_STATUSES.includes(list.error.status);
  useEffect(() => {
    if (lostAccess)
      void queryClient.invalidateQueries({
        queryKey: queryKeys.vacancy(vacancyId),
        exact: true,
      });
  }, [lostAccess, queryClient, vacancyId]);

  const { pending, warning, clearWarning, add } = useAddApplication({
    toastId: `clone-suggestions:${vacancyId}`,
    texts: {
      added: (name) => t('added', { name }),
      failure: (failure) => {
        if (
          failure === 'inGroup' ||
          failure === 'mismatch' ||
          failure === 'gone'
        )
          return t('stale');
        return tPool(`failure.${failure}`);
      },
    },
    refresh: ({ candidateId }) => {
      refreshApplicationCaches(queryClient, candidateId, vacancyId);
      return queryClient.invalidateQueries(
        { queryKey: queryKeys.cloneSuggestions(vacancyId) },
        { cancelRefetch: false },
      );
    },
  });

  const pick = async (item: CloneSuggestion, ownerId?: string) => {
    const result = await add(
      { vacancyId, candidateId: item.id, ...(ownerId ? { ownerId } : {}) },
      item.fullName,
    );
    if (result === 'owner') setChoosing(item.id);
    else if (result && result !== 'warning' && result !== 'stay') {
      setChoosing(null);
      if (result === 'refresh') await list.refetch();
      const listed = queryClient
        .getQueryData(cloneSuggestionsQuery(vacancyId).queryKey)
        ?.pages.some((page) => page.items.some(({ id }) => id === item.id));
      if (!listed) headingRef.current?.focus();
    }
  };

  const retry = () =>
    void (list.isFetchNextPageError ? list.fetchNextPage() : list.refetch());
  const failed = list.isError && (
    <div role="alert" className="flex flex-col items-start gap-2">
      <p className="text-sm">{t('loadError')}</p>
      <Button
        variant="secondary"
        className="min-h-11"
        disabled={list.isFetching}
        onClick={retry}
      >
        {t('retry')}
      </Button>
    </div>
  );

  if (!items) return failed || <CloneSuggestionsSkeleton />;
  const blockedReason =
    status === 'DRAFT' ? t('draft') : status === 'ON_HOLD' ? t('onHold') : null;
  return (
    <>
      {items.length === 0 ? (
        !list.hasNextPage && (
          <p className="text-muted-foreground text-sm">{t('empty')}</p>
        )
      ) : (
        <ul aria-label={t('title')} className="flex flex-col gap-2">
          {items.map((item) => (
            <SuggestionRow
              key={item.id}
              item={item}
              source={source}
              pending={pending?.candidateId === item.id}
              locked={pending !== null}
              blockedReason={blockedReason}
              warnings={
                warning?.target.candidateId === item.id ? warning : null
              }
              choosing={choosing === item.id}
              onAdd={() => void pick(item).catch(() => undefined)}
              onPick={(ownerId) =>
                void pick(item, ownerId).catch(() => undefined)
              }
              onBack={() => {
                clearWarning();
                setChoosing(null);
              }}
            />
          ))}
        </ul>
      )}
      {failed}
      {list.hasNextPage && !list.isError && (
        <Button
          variant="outline"
          className="h-11 self-start"
          disabled={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          {list.isFetchingNextPage ? tPool('loadingMore') : t('loadMore')}
        </Button>
      )}
    </>
  );
}
