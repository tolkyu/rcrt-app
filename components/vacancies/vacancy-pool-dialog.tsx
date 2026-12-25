'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import { Search, UserPlus, Users } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useMemo, useState } from 'react';
import { OwnerPicker } from '@/components/applications/owner-picker';
import { RoutingWarnings } from '@/components/applications/routing-warnings';
import { useCandidateSearch } from '@/components/candidates/use-candidate-search';
import { EmptyState } from '@/components/states/empty-state';
import { SectionError } from '@/components/states/section-error';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { CANDIDATE_SEARCH_MAX } from '@/lib/candidate-search';
import { vacancyPoolQuery } from '@/lib/queries/vacancy-pool';
import type { PendingWarnings } from '@/lib/routing-warning-errors';
import type { VacancyDetail } from '@/lib/schemas/vacancy';
import type { VacancyPoolItem } from '@/lib/schemas/vacancy-pool';
import { TeamDialogShell } from './team-dialog-shell';
import { useAddFromPool } from './use-add-from-pool';
import type { TeamDialogProps } from './use-team-write';

function PoolRow({
  item,
  pending,
  locked,
  warnings,
  onAdd,
}: {
  item: VacancyPoolItem;
  pending: boolean;
  locked: boolean;
  warnings: PendingWarnings | null;
  onAdd: () => void;
}) {
  const t = useTranslations('vacancies.pool');
  const warningId = useId();
  const subtitle = [item.currentTitle, item.currentCompany]
    .filter(Boolean)
    .join(' · ');
  return (
    <li className="border-border flex flex-wrap items-center gap-3 border-b py-2 last:border-b-0">
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium">{item.fullName}</span>
        {subtitle && (
          <span className="text-muted-foreground truncate text-sm">
            {subtitle}
          </span>
        )}
        <span className="text-muted-foreground truncate text-xs">
          {t('owner', { name: item.owner.fullName })}
          {!item.owner.isActive && ` · ${t('inactive')}`}
        </span>
      </div>
      <Button
        variant="outline"
        className="h-11 shrink-0"
        aria-disabled={locked || undefined}
        aria-label={t('addLabel', { name: item.fullName })}
        aria-describedby={warnings ? warningId : undefined}
        onClick={() => {
          if (!locked) onAdd();
        }}
      >
        <UserPlus aria-hidden="true" />
        {pending ? t('adding') : t('add')}
      </Button>
      {warnings && <RoutingWarnings id={warningId} warnings={warnings} />}
    </li>
  );
}

export default function VacancyPoolDialog({
  vacancy,
  onClose,
  onCloseAutoFocus,
}: TeamDialogProps & {
  vacancy: Pick<VacancyDetail, 'id' | 'number' | 'title' | 'vertical'>;
}) {
  const t = useTranslations('vacancies.pool');
  const tCommon = useTranslations('common');
  const search = useCandidateSearch();
  const q = search.input.kind === 'READY' ? search.input.q : null;
  const browsing =
    search.input.kind === 'NONE' || search.input.kind === 'READY';
  const list = useInfiniteQuery({
    ...vacancyPoolQuery(vacancy.id, q),
    enabled: browsing,
  });
  const { pendingId, warning, clearWarning, add } = useAddFromPool(vacancy.id);
  const warningsFor = (candidateId: string) =>
    warning?.target.candidateId === candidateId ? warning : null;
  const [choosing, setChoosing] = useState<VacancyPoolItem | null>(null);
  const ownerWarningId = useId();
  const items = useMemo(
    () => list.data?.pages.flatMap((page) => page.items),
    [list.data],
  );

  const pick = async (item: VacancyPoolItem, ownerId?: string) => {
    const result = await add(item.id, item.fullName, ownerId);
    if (result === 'closed') onClose('closed');
    else if (result === 'owner') setChoosing(item);
    else if (result && result !== 'warning') {
      if (result !== 'stay') setChoosing(null);
      void list.refetch();
    }
  };

  let body;
  if (choosing) {
    const warnings = warningsFor(choosing.id);
    body = (
      <>
        {warnings && (
          <RoutingWarnings id={ownerWarningId} warnings={warnings} />
        )}
        <OwnerPicker
          candidateId={choosing.id}
          pending={pendingId !== null}
          locked={pendingId !== null}
          onPick={(ownerId) =>
            void pick(choosing, ownerId).catch(() => undefined)
          }
          onBack={() => {
            clearWarning();
            setChoosing(null);
          }}
        />
      </>
    );
  } else if (!browsing)
    body = (
      <p role="status" className="text-muted-foreground text-sm">
        {t('hint')}
      </p>
    );
  else if (!items)
    body = list.isError ? (
      <SectionError
        onRetry={() => void list.refetch()}
        retrying={list.isFetching}
      />
    ) : (
      <div role="status" className="flex flex-col gap-2">
        <span className="sr-only">{t('loading')}</span>
        <Skeleton className="h-18 w-full rounded-lg" />
        <Skeleton className="h-18 w-full rounded-lg" />
        <Skeleton className="h-18 w-full rounded-lg" />
      </div>
    );
  else if (items.length === 0)
    body = (
      <EmptyState
        icon={q ? Search : Users}
        title={t(q ? 'emptySearch' : 'empty')}
        description={t(q ? 'emptySearchDescription' : 'emptyDescription')}
      />
    );
  else
    body = (
      <>
        <ul aria-label={t('listLabel')} className="flex flex-col">
          {items.map((item) => (
            <PoolRow
              key={item.id}
              item={item}
              pending={pendingId === item.id}
              locked={pendingId !== null}
              warnings={warningsFor(item.id)}
              onAdd={() => void pick(item).catch(() => undefined)}
            />
          ))}
        </ul>
        {list.isError && (
          <SectionError
            onRetry={() =>
              void (list.isFetchNextPageError
                ? list.fetchNextPage()
                : list.refetch())
            }
            retrying={list.isFetching}
          />
        )}
        {list.hasNextPage && !list.isError && (
          <Button
            variant="outline"
            className="h-11 self-start"
            disabled={list.isFetchingNextPage}
            onClick={() => void list.fetchNextPage()}
          >
            {list.isFetchingNextPage ? t('loadingMore') : t('loadMore')}
          </Button>
        )}
      </>
    );

  return (
    <TeamDialogShell
      title={t('title')}
      vacancy={vacancy}
      pending={pendingId !== null}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      footer={
        <Button
          variant="outline"
          className="h-11"
          disabled={pendingId !== null}
          onClick={() => onClose(null)}
        >
          {tCommon('close')}
        </Button>
      }
    >
      {choosing ? (
        <p className="text-sm font-medium">{choosing.fullName}</p>
      ) : (
        <Input
          type="search"
          value={search.text}
          onChange={(event) => {
            clearWarning();
            search.setText(event.target.value);
          }}
          aria-label={t('searchLabel')}
          placeholder={t('searchPlaceholder')}
          autoComplete="off"
          maxLength={CANDIDATE_SEARCH_MAX}
        />
      )}
      {body}
    </TeamDialogShell>
  );
}
