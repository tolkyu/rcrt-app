'use client';

import {
  useInfiniteQuery,
  useQueryClient,
  useQuery,
  type QueryKey,
} from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import {
  lazy,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useShareLink } from '@/components/share/use-share-link';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { LazyDialog } from '@/components/vacancies/lazy-dialog';
import type { CloseKind } from '@/lib/candidate-close';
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
import {
  CandidateCardActions,
  focusCardAction,
} from './candidate-card-actions';
import { CandidateApplicationSelector } from './candidate-application-selector';
import { CandidateCardHeader } from './candidate-card-header';
import { CandidateCardInfo } from './candidate-card-info';
import { CandidateCardPhoto } from './candidate-card-photo';
import { CandidateCardProfile } from './candidate-card-profile';
import { CandidateCardSkeleton } from './candidate-card-skeleton';
import { CandidateCloseActions } from './candidate-close-actions';
import { CandidateCvSection } from './candidate-cv-section';
import {
  CandidateCardLoadError,
  CandidateCardUnavailable,
} from './candidate-card-states';
import { CandidateHistoryFeed } from './candidate-history-feed';
import { CandidateReadonlyStepper } from './candidate-readonly-stepper';
import {
  CandidateActionHistory,
  type CandidateActionOpening,
} from './candidate-action-opening';
import { useCandidateCardAccess } from './use-candidate-card-access';

const DeleteCandidateDialog = lazy(() => import('./delete-candidate-dialog'));
const TransferCandidateDialog = lazy(
  () => import('./transfer-candidate-dialog'),
);
const FormerEmployeeDialog = lazy(() => import('./former-employee-dialog'));
const MergeCandidateDialog = lazy(() => import('./merge-candidate-dialog'));
const AddToVacancyDialog = lazy(
  () => import('@/components/applications/add-to-vacancy-dialog'),
);

const CandidateCloseShell = lazy(() => import('./candidate-close-shell'));
const ShareLinkFallback = lazy(
  () => import('@/components/share/share-link-fallback'),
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
  onMerged,
  refresh,
}: CandidateCardViewProps) {
  const t = useTranslations('candidates.card');
  const tDelete = useTranslations('candidates.delete');
  const tAdd = useTranslations('applications.add');
  const tTransfer = useTranslations('candidates.transfer');
  const tFormer = useTranslations('candidates.former');
  const tMerge = useTranslations('candidates.merge');
  const queryClient = useQueryClient();
  const historyRef = useRef<CandidateActionHistory | null>(null);
  const disposeOpening = () => {
    historyRef.current?.dispose();
    historyRef.current = null;
    setOpeningHistory(null);
  };
  const closeOpening = (token: string | undefined) => {
    if (token && historyRef.current?.opening.token === token) disposeOpening();
  };
  useLayoutEffect(
    () => () => {
      historyRef.current?.dispose();
      historyRef.current = null;
    },
    [],
  );
  const [openingHistory, setOpeningHistory] =
    useState<CandidateActionHistory | null>(null);
  const opening = openingHistory?.opening ?? null;
  const tClose = useTranslations('candidates.close');
  const tShare = useTranslations('candidates.share');
  const [closing, setClosing] = useState<{
    kind: CloseKind;
    applicationId: string;
    token: string;
    version: number;
  } | null>(null);
  const justClosed = useRef(false);
  const [deleting, setDeleting] = useState(false);
  const flagOpener = useRef<'former' | 'unflag'>('former');
  const [left, setLeft] = useState(false);
  const [adding, setAdding] = useState(false);
  const [transferring, setTransferring] = useState(false);
  const openDialog = {
    add: setAdding,
    transfer: setTransferring,
    former: () => openAction('set'),
    unflag: () => openAction('clear'),
    merge: () => openAction('merge'),
    delete: setDeleting,
  };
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
      disposeOpening();
      setClosing(null);
      retireShare();
    },
    refresh,
  });
  const {
    shareRef,
    copying,
    failedUrl,
    copy,
    dismiss,
    retire: retireShare,
  } = useShareLink(
    `/candidates/${candidateId}`,
    tShare('copied'),
    access.capture,
  );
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
  const requestedIdentity = JSON.stringify(requestedApplication);
  const [previousRequest, setPreviousRequest] = useState(requestedIdentity);
  if (previousRequest !== requestedIdentity) {
    setPreviousRequest(requestedIdentity);
    if (chosen !== null) setChosen(null);
    if (closing !== null) setClosing(null);
    if (openingHistory !== null) {
      openingHistory.dispose();
      setOpeningHistory(null);
    }
  }
  const requested = chosen ?? requestedApplication;
  const selected = selectApplication(visible, requested);
  if (
    closing &&
    data &&
    !visible.some((item) => item.id === closing.applicationId)
  )
    setClosing(null);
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

  const openAction = (mode: CandidateActionOpening['mode']) => {
    const allowed =
      mode === 'merge'
        ? data.canMerge
        : mode === 'set'
          ? data.canSetFormerEmployee
          : data.canClearFormerEmployee;
    if (!access.enabled() || !allowed) return;
    if (mode !== 'merge')
      flagOpener.current = mode === 'set' ? 'former' : 'unflag';
    const facts: CandidateActionOpening = {
      candidateId: data.id,
      version: data.version,
      mode,
      allowed,
      formerEmployee: data.formerEmployee,
      ...(mode === 'merge' ? { createdAt: data.createdAt } : {}),
      token: crypto.randomUUID(),
    };
    historyRef.current?.dispose();
    historyRef.current = new CandidateActionHistory(queryClient, facts);
    setOpeningHistory(historyRef.current);
  };
  const capped = { ...data, applications: visible };
  const select = (id: string) => {
    if (!access.enabled()) return;
    setClosing(null);
    disposeOpening();
    setChosen(id);
    onApplicationChange?.(id);
  };
  const closingApplication =
    closing &&
    selected?.id === closing.applicationId &&
    visible.find((item) => item.id === closing.applicationId);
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
          <CandidateCardActions
            card={data}
            onOpen={(dialog) => {
              if (access.enabled()) openDialog[dialog](true);
            }}
            shareRef={shareRef}
            sharing={copying}
            onShare={() => {
              if (access.enabled()) void copy();
            }}
          />
        }
      />
      <LazyDialog
        open={failedUrl !== null}
        failedMessage={tShare('failed')}
        onFailed={dismiss}
      >
        <ShareLinkFallback
          url={failedUrl ?? ''}
          message={tShare('failed')}
          label={tShare('linkLabel')}
          onClose={dismiss}
        />
      </LazyDialog>
      {closing && closingApplication && (
        <LazyDialog
          open
          failedMessage={tClose('loadFailed')}
          onFailed={() => setClosing(null)}
        >
          <CandidateCloseShell
            key={`${candidateId}:${closing.applicationId}:${closing.kind}:${closing.token}`}
            capture={access.capture}
            openedVersion={closing.version}
            candidate={data}
            application={closingApplication}
            kind={closing.kind}
            onClose={() => setClosing(null)}
            onClosed={() => {
              justClosed.current = true;
              setClosing(null);
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              const trigger = justClosed.current
                ? null
                : root.current?.querySelector<HTMLElement>(
                    `[data-close-action="${closing.kind}"]`,
                  );
              justClosed.current = false;
              (trigger ?? root.current?.querySelector('h1'))?.focus();
            }}
          />
        </LazyDialog>
      )}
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
            focusCardAction(root.current, 'add');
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
            focusCardAction(root.current, 'transfer');
          }}
        />
      </LazyDialog>
      {opening && opening.mode !== 'merge' && openingHistory && (
        <LazyDialog
          open
          failedMessage={tFormer('loadFailed')}
          onFailed={() => closeOpening(opening?.token)}
        >
          <FormerEmployeeDialog
            key={opening?.token}
            opening={opening}
            history={openingHistory}
            authority={access}
            mode={opening?.mode === 'clear' ? 'clear' : 'set'}
            candidate={data}
            onClose={() => closeOpening(opening?.token)}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              focusCardAction(root.current, flagOpener.current);
            }}
          />
        </LazyDialog>
      )}
      {opening?.mode === 'merge' && openingHistory && (
        <LazyDialog
          open
          failedMessage={tMerge('loadFailed')}
          onFailed={() => closeOpening(opening?.token)}
        >
          <MergeCandidateDialog
            key={opening?.token}
            opening={opening}
            history={openingHistory}
            authority={access}
            candidate={data}
            onClose={() => closeOpening(opening?.token)}
            onMergedAway={(survivorId) => {
              setLeft(true);
              onMerged(survivorId);
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              focusCardAction(root.current, 'merge');
            }}
          />
        </LazyDialog>
      )}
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
            focusCardAction(root.current, 'delete');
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
        {selected && (
          <CandidateCloseActions
            canReject={selected.canReject}
            canWithdraw={selected.canWithdraw}
            onSelect={(kind) => {
              if (!access.enabled()) return;
              setClosing({
                kind,
                applicationId: selected.id,
                version: selected.version,
                token: crypto.randomUUID(),
              });
            }}
          />
        )}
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
  onMerged: (survivorId: string) => void;
  refresh: () => void | Promise<void>;
}

export function CandidateCardView(props: CandidateCardViewProps) {
  return <CandidateCardBody key={props.candidateId.toLowerCase()} {...props} />;
}
