'use client';

import {
  useInfiniteQuery,
  useQuery,
  type QueryKey,
} from '@tanstack/react-query';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { lazy, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { LazyDialog } from '@/components/vacancies/lazy-dialog';
import {
  MAX_SELECTABLE_APPLICATIONS,
  selectApplication,
} from '@/lib/candidate-card-view';
import type { HistoryFilter } from '@/lib/candidate-history';
import { candidateFilesQuery } from '@/lib/queries/candidate-files';
import {
  candidateCardQuery,
  candidateHistoryQuery,
} from '@/lib/queries/candidate-card';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
import type { Me } from '@/lib/schemas/me';
import { cn } from '@/lib/utils';
import { CandidateApplicationSelector } from './candidate-application-selector';
import { CandidateCardHeader } from './candidate-card-header';
import { CandidateCardInfo } from './candidate-card-info';
import { CandidateCardPhoto } from './candidate-card-photo';
import { CandidateCardProfile } from './candidate-card-profile';
import { CandidateCardSkeleton } from './candidate-card-skeleton';
import { CandidateCvSection } from './candidate-cv-section';
import {
  CandidateCardLoadError,
  CandidateCardUnavailable,
} from './candidate-card-states';
import { CandidateHistoryFeed } from './candidate-history-feed';
import { CandidateReadonlyStepper } from './candidate-readonly-stepper';
import { useCandidateCardAccess } from './use-candidate-card-access';

const DeleteCandidateDialog = lazy(() => import('./delete-candidate-dialog'));
const TransferCandidateDialog = lazy(
  () => import('./transfer-candidate-dialog'),
);
const AddToVacancyDialog = lazy(
  () => import('@/components/applications/add-to-vacancy-dialog'),
);

type CardTab = 'info' | 'history';
const TABS = ['info', 'history'] as const;

function paneClass(active: boolean) {
  return active ? undefined : 'hidden lg:block';
}

function CandidateCardBody({
  candidateId,
  grants,
  requestedApplication,
  onApplicationChange,
  onDeleted,
  refresh,
}: CandidateCardViewProps) {
  const t = useTranslations('candidates.card');
  const tActions = useTranslations('candidates.actions');
  const tDelete = useTranslations('candidates.delete');
  const tAdd = useTranslations('applications.add');
  const tTransfer = useTranslations('candidates.transfer');
  const [deleting, setDeleting] = useState(false);
  const [left, setLeft] = useState(false);
  const [adding, setAdding] = useState(false);
  const [transferring, setTransferring] = useState(false);
  const deleteTrigger = useRef<HTMLButtonElement>(null);
  const addTrigger = useRef<HTMLButtonElement>(null);
  const transferTrigger = useRef<HTMLButtonElement>(null);
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [tab, setTab] = useState<CardTab>('info');
  const [chosen, setChosen] = useState<string | null>(null);
  const [kept, setKept] = useState<CandidateCard | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const refocus = useRef(false);
  const cardOptions = candidateCardQuery(candidateId);
  const historyOptions = candidateHistoryQuery(candidateId, filter);
  const readKeys: QueryKey[] = [
    cardOptions.queryKey,
    historyOptions.queryKey,
    candidateFilesQuery(candidateId).queryKey,
  ];
  const access = useCandidateCardAccess({
    candidateId,
    grants,
    readKeys,
    clearLocal: () => {
      setFilter('all');
      setTab('info');
      setChosen(null);
      setKept(null);
      setDeleting(false);
      setAdding(false);
      setTransferring(false);
    },
    refresh,
  });
  const closed = access.state.kind === 'unavailable' ? access.state : null;
  const subscribed = !closed;
  const cardRead = useQuery({
    ...cardOptions,
    enabled: access.enabled,
    subscribed,
  });
  useInfiniteQuery({
    ...historyOptions,
    enabled: access.enabled,
    subscribed,
  });
  const live = access.state.kind === 'readable' ? cardRead.data : undefined;
  if (live && live !== kept) setKept(live);
  if (closed && kept) setKept(null);
  const holding =
    access.state.kind === 'checking' && access.state.card === 'pending';
  const data = live ?? (holding ? (kept ?? undefined) : undefined);
  const visible = useMemo(
    () => data?.applications.slice(0, MAX_SELECTABLE_APPLICATIONS) ?? [],
    [data],
  );
  const requested = chosen ?? requestedApplication;
  const selected = selectApplication(visible, requested);
  useEffect(() => {
    if (!data || !refocus.current) return;
    refocus.current = false;
    root.current?.querySelector<HTMLElement>('h1')?.focus();
  }, [data]);

  if (left) return <CandidateCardSkeleton />;
  if (closed) return <CandidateCardUnavailable reason={closed.reason} />;
  if (!data) {
    return access.state.kind === 'checking' && access.state.card === 'error' ? (
      <CandidateCardLoadError
        retrying={cardRead.isFetching}
        onRetry={() => {
          if (!access.enabled()) return;
          refocus.current = true;
          void cardRead.refetch().then((result) => {
            if (result.isError) refocus.current = false;
          });
        }}
      />
    ) : (
      <CandidateCardSkeleton />
    );
  }

  const capped = { ...data, applications: visible };
  const select = (id: string) => {
    if (!access.enabled()) return;
    setChosen(id);
    onApplicationChange?.(id);
  };
  const changeTab = (value: string) => {
    const next = TABS.find((item) => item === value);
    if (next && access.enabled()) setTab(next);
  };

  return (
    <div ref={root} className="flex min-w-0 flex-col gap-6">
      <CandidateCardHeader
        card={capped}
        photo={<CandidateCardPhoto card={capped} enabled={access.enabled} />}
        actions={
          (data.canEdit ||
            data.canDelete ||
            data.canTransfer ||
            data.canAddToVacancy) && (
            <>
              {data.canAddToVacancy && (
                <Button
                  ref={addTrigger}
                  type="button"
                  variant="outline"
                  className="h-11"
                  onClick={() => {
                    if (access.enabled()) setAdding(true);
                  }}
                >
                  {tActions('addToVacancy')}
                </Button>
              )}
              {data.canEdit && (
                <Button asChild variant="outline" className="h-11">
                  <Link href={`/candidates/${data.id}/edit`}>
                    {tActions('edit')}
                  </Link>
                </Button>
              )}
              {data.canTransfer && (
                <Button
                  ref={transferTrigger}
                  type="button"
                  variant="outline"
                  className="h-11"
                  onClick={() => {
                    if (access.enabled()) setTransferring(true);
                  }}
                >
                  {tActions('transfer')}
                </Button>
              )}
              {data.canDelete && (
                <Button
                  ref={deleteTrigger}
                  type="button"
                  variant="destructive-soft"
                  className="h-11"
                  onClick={() => {
                    if (access.enabled()) setDeleting(true);
                  }}
                >
                  {tActions('delete')}
                </Button>
              )}
            </>
          )
        }
      />
      <LazyDialog
        open={adding}
        failedMessage={tAdd('loadFailed')}
        onFailed={() => setAdding(false)}
      >
        <AddToVacancyDialog
          candidate={data}
          onClose={() => setAdding(false)}
          onAdded={() => setAdding(false)}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            addTrigger.current?.focus();
          }}
        />
      </LazyDialog>
      <LazyDialog
        open={transferring}
        failedMessage={tTransfer('loadFailed')}
        onFailed={() => setTransferring(false)}
      >
        <TransferCandidateDialog
          candidate={data}
          onClose={() => setTransferring(false)}
          onLeft={() => {
            setLeft(true);
            onDeleted();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            transferTrigger.current?.focus();
          }}
        />
      </LazyDialog>
      <LazyDialog
        open={deleting}
        failedMessage={tDelete('loadFailed')}
        onFailed={() => setDeleting(false)}
      >
        <DeleteCandidateDialog
          candidate={data}
          onClose={() => setDeleting(false)}
          onDeleted={() => {
            setLeft(true);
            onDeleted();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            deleteTrigger.current?.focus();
          }}
        />
      </LazyDialog>
      <SegmentedControl
        aria-label={t('title')}
        className="lg:hidden"
        value={tab}
        onValueChange={changeTab}
        options={TABS.map((item) => ({
          value: item,
          label: t(`tabs.${item}`),
        }))}
      />
      <div className={cn('flex flex-col gap-4', paneClass(tab === 'info'))}>
        <CandidateCardInfo card={capped} selectedApplicationId={selected?.id} />
        <CandidateApplicationSelector
          applications={visible}
          requested={selected?.id}
          onSelect={select}
        />
        {selected && <CandidateReadonlyStepper application={selected} />}
      </div>
      <div className={cn('lg:order-last', paneClass(tab === 'info'))}>
        <div className="flex flex-col gap-6">
          <CandidateCardProfile card={capped} />
          <CandidateCvSection candidateId={candidateId} access={access} />
        </div>
      </div>
      <div className={paneClass(tab === 'history')}>
        <CandidateHistoryFeed
          candidateId={candidateId}
          filter={filter}
          onFilterChange={setFilter}
          access={access}
        />
      </div>
    </div>
  );
}

export interface CandidateCardViewProps {
  candidateId: string;
  grants: Me['grants'];
  requestedApplication?: string | readonly string[] | null;
  onApplicationChange?: (applicationId: string) => void;
  onDeleted: () => void;
  refresh: () => void | Promise<void>;
}

export function CandidateCardView(props: CandidateCardViewProps) {
  return <CandidateCardBody key={props.candidateId.toLowerCase()} {...props} />;
}
