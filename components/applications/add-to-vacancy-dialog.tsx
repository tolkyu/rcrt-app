'use client';

import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { Briefcase, Search, UserPlus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useMemo, useState } from 'react';
import { EmptyState } from '@/components/states/empty-state';
import { SectionError } from '@/components/states/section-error';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { VacancyFlags, urgentRow } from '@/components/vacancies/vacancy-badges';
import {
  useAddApplication,
  type AddApplicationTexts,
} from '@/components/vacancies/use-add-application';
import { vacancyPickerQuery } from '@/lib/queries/vacancy-picker';
import { cloneSuggestionQueries, queryKeys } from '@/lib/query-keys';
import type { PendingWarnings } from '@/lib/routing-warning-errors';
import type { VacancySummary } from '@/lib/schemas/vacancy';
import { VACANCY_SEARCH_MAX } from '@/lib/vacancy-filters';
import { cn } from '@/lib/utils';
import { OwnerPicker } from './owner-picker';
import { RoutingWarnings } from './routing-warnings';
import { useVacancyPickerSearch } from './use-vacancy-picker-search';

export interface AddToVacancyCandidate {
  readonly id: string;
  readonly fullName: string;
  readonly verticalId: string;
}

function VacancyRow({
  vacancy,
  pending,
  locked,
  warnings,
  onAdd,
}: {
  vacancy: VacancySummary;
  pending: boolean;
  locked: boolean;
  warnings: PendingWarnings | null;
  onAdd: () => void;
}) {
  const t = useTranslations('applications.add');
  const warningId = useId();
  return (
    <li
      className={cn(
        'border-border flex flex-wrap items-center gap-3 border-b px-2 py-2 last:border-b-0',
        urgentRow(vacancy),
      )}
    >
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="text-muted-foreground text-xs">{vacancy.number}</span>
        <span className="truncate text-sm font-medium">{vacancy.title}</span>
        {vacancy.teamLead && (
          <span className="text-muted-foreground truncate text-xs">
            {t('teamLead', { name: vacancy.teamLead.fullName })}
          </span>
        )}
        <span className="mt-1 flex flex-wrap gap-1">
          <VacancyFlags vacancy={vacancy} />
        </span>
      </div>
      <Button
        variant="outline"
        className="h-11 shrink-0"
        aria-disabled={locked || undefined}
        aria-label={t('addLabel', {
          number: vacancy.number,
          title: vacancy.title,
        })}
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

export default function AddToVacancyDialog({
  candidate,
  onClose,
  onAdded,
  onCloseAutoFocus,
}: {
  candidate: AddToVacancyCandidate;
  onClose: () => void;
  onAdded: () => void;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const t = useTranslations('applications.add');
  const tErrors = useTranslations('applications.errors');
  const tCommon = useTranslations('common');
  const queryClient = useQueryClient();
  const [added, setAdded] = useState(false);
  const [choosing, setChoosing] = useState<VacancySummary | null>(null);
  const ownerWarningId = useId();
  const { text, setText, search } = useVacancyPickerSearch();
  const q = search.kind === 'READY' ? search.q : null;
  const browsing = search.kind !== 'TOO_SHORT';
  const list = useInfiniteQuery({
    ...vacancyPickerQuery(candidate.verticalId, q),
    enabled: browsing,
  });
  const items = useMemo(
    () => list.data?.pages.flatMap((page) => page.items),
    [list.data],
  );
  const texts: AddApplicationTexts = {
    added: t('added'),
    failure: (failure) => tErrors(failure),
  };
  const { pending, warning, clearWarning, add } = useAddApplication({
    toastId: `add-to-vacancy:${candidate.id}`,
    texts,
    refresh: ({ vacancyId }) =>
      Promise.all([
        queryClient.invalidateQueries({
          queryKey: queryKeys.vacancyApplicationsAll(vacancyId),
        }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.vacancyHistory(vacancyId),
        }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.vacancy(vacancyId),
          exact: true,
        }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.candidate(candidate.id),
        }),
        queryClient.invalidateQueries({ queryKey: queryKeys.candidatesAll() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.tasksMe() }),
        queryClient.invalidateQueries(cloneSuggestionQueries),
      ]),
  });

  const pick = async (vacancy: VacancySummary, ownerId?: string) => {
    const result = await add(
      {
        vacancyId: vacancy.id,
        candidateId: candidate.id,
        ...(ownerId ? { ownerId } : {}),
      },
      `${vacancy.number} · ${vacancy.title}`,
    );
    if (result === 'added') {
      setAdded(true);
      onAdded();
    } else if (result === 'closed') onClose();
    else if (result === 'owner') setChoosing(vacancy);
    else if (result && result !== 'warning') {
      if (result === 'refresh') setChoosing(null);
      void list.refetch();
    }
  };

  const warningsFor = (vacancyId: string) =>
    warning?.target.vacancyId === vacancyId ? warning : null;
  let body;
  if (choosing) {
    const warnings = warningsFor(choosing.id);
    body = (
      <>
        {warnings && (
          <RoutingWarnings id={ownerWarningId} warnings={warnings} />
        )}
        <OwnerPicker
          candidateId={candidate.id}
          pending={pending !== null}
          locked={added || pending !== null}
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
        <Skeleton className="h-22 w-full rounded-lg" />
        <Skeleton className="h-22 w-full rounded-lg" />
        <Skeleton className="h-22 w-full rounded-lg" />
      </div>
    );
  else if (items.length === 0)
    body = (
      <EmptyState
        icon={q ? Search : Briefcase}
        title={t(q ? 'emptySearch' : 'empty')}
        description={t(q ? 'emptySearchDescription' : 'emptyDescription')}
      />
    );
  else
    body = (
      <>
        <ul aria-label={t('listLabel')} className="flex flex-col">
          {items.map((vacancy) => (
            <VacancyRow
              key={vacancy.id}
              vacancy={vacancy}
              pending={pending?.vacancyId === vacancy.id}
              locked={added || pending !== null}
              warnings={warningsFor(vacancy.id)}
              onAdd={() => void pick(vacancy).catch(() => undefined)}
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
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && pending === null) onClose();
      }}
    >
      <DialogContent
        closeLabel={tCommon('close')}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <div className="flex flex-col gap-1">
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription className="line-clamp-2 [overflow-wrap:anywhere]">
            {t('subtitle', { name: candidate.fullName })}
          </DialogDescription>
        </div>
        <div className="-m-1 flex min-h-0 flex-col gap-4 overflow-y-auto p-1">
          {!choosing && (
            <Input
              type="search"
              value={text}
              onChange={(event) => {
                clearWarning();
                setText(event.target.value);
              }}
              aria-label={t('search')}
              placeholder={t('search')}
              autoComplete="off"
              maxLength={VACANCY_SEARCH_MAX}
            />
          )}
          {body}
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            className="h-11"
            disabled={pending !== null}
            onClick={onClose}
          >
            {tCommon('close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
