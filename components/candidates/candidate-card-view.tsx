'use client';

import { useRouter } from 'next/navigation';

import {
  useInfiniteQuery,
  useQueryClient,
  useQuery,
  type QueryKey,
} from '@tanstack/react-query';
import type { CandidateMessageChange } from '@/lib/candidate-message';
import { useTranslations } from 'next-intl';
import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type SyntheticEvent,
} from 'react';
import { FeedSkeleton } from '@/components/history/history-skeleton';
import { useShareLink } from '@/components/share/use-share-link';
import { LoadBoundary } from '@/components/ui/load-boundary';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Skeleton } from '@/components/ui/skeleton';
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
import { outdatedCards } from '@/lib/card-outdated';
import { cn } from '@/lib/utils';
import {
  CommentsPlaceholder,
  NotesPlaceholder,
} from './candidate-block-skeletons';
import { CandidateCardActions } from './candidate-card-actions';
import { ChunkFailed } from './chunk-failed';
import { CandidateApplicationSelector } from './candidate-application-selector';
import { CandidateCardHeader } from './candidate-card-header';
import { CandidateCardInfo } from './candidate-card-info';
import { CandidateCardPhoto } from './candidate-card-photo';
import { CandidateCardProfile } from './candidate-card-profile';
import { CandidateCardSkeleton } from './candidate-card-skeleton';
import type { PipelineOpening } from './candidate-pipeline-host';
import { CandidateCvSection } from './candidate-cv-section';
import {
  CandidateCardLoadError,
  CandidateCardUnavailable,
} from './candidate-card-states';
import { CandidateReadonlyStepper } from './candidate-readonly-stepper';
import {
  CandidateActionHistory,
  type CandidateActionOpening,
} from './candidate-action-opening';
import {
  focusTargetAfterClose,
  focusTargetAfterSuccess,
} from './candidate-card-action-focus';
import { useOfferExit } from '@/components/offer/use-offer-exit';
import { useArrivalInput } from './use-arrival-input';
import { useCandidateCardAccess } from './use-candidate-card-access';
import { PolygraphCancellationFallback } from './polygraph-cancellation-fallback';
import { usePolygraphCancellation } from './use-polygraph-cancellation';

const loadPipelinePanel = () => import('./candidate-pipeline-panel');
if (typeof window !== 'undefined') loadPipelinePanel().catch(() => undefined);
const CandidatePipelinePanel = lazy(() =>
  loadPipelinePanel().then((module) => ({
    default: module.CandidatePipelinePanel,
  })),
);
const loadHistoryFeed = () => import('./candidate-history-feed');
if (typeof window !== 'undefined') loadHistoryFeed().catch(() => undefined);
const CandidateHistoryFeed = lazy(() =>
  loadHistoryFeed().then((module) => ({
    default: module.CandidateHistoryFeed,
  })),
);
const loadComments = () => import('./candidate-comments');
const loadPrivateNotes = () => import('./candidate-private-notes');
if (typeof window !== 'undefined') {
  loadComments().catch(() => undefined);
  loadPrivateNotes().catch(() => undefined);
}
const CandidateComments = lazy(loadComments);
const CandidatePrivateNotes = lazy(loadPrivateNotes);
const CandidatePipelineHost = lazy(() => import('./candidate-pipeline-host'));
const CandidateCardMutationDialogs = lazy(
  () => import('./candidate-card-mutation-dialogs'),
);
const CandidateAttachmentsSection = lazy(
  () => import('./candidate-attachments-section'),
);

const CandidateCloseShell = lazy(() => import('./candidate-close-shell'));
const PolygraphCancellationDialog = lazy(
  () => import('./polygraph/polygraph-cancellation-dialog'),
);
const ShareLinkFallback = lazy(
  () => import('@/components/share/share-link-fallback'),
);

type CardTab = 'info' | 'comments' | 'history';
const TABS = ['info', 'comments', 'history'] as const;

function AttachmentsChunkFailed() {
  const t = useTranslations('candidates.files');
  return <ChunkFailed message={t('loadError')} />;
}

function HistoryChunkFailed() {
  const t = useTranslations('candidates.history');
  return <ChunkFailed message={t('error')} />;
}

function CommentsChunkFailed() {
  const t = useTranslations('candidates.comments');
  return <ChunkFailed message={t('loadError')} />;
}

function NotesChunkFailed() {
  const t = useTranslations('candidates.notes');
  return <ChunkFailed message={t('loadError')} />;
}

function HistoryPlaceholder() {
  return (
    <div className="min-w-0 space-y-4">
      <Skeleton className="h-7 w-44" />
      <Skeleton className="h-13.5 w-full rounded-xl md:h-12.5" />
      <FeedSkeleton />
    </div>
  );
}

function holdPress(event: SyntheticEvent) {
  const { target, currentTarget } = event;
  if (
    !(target instanceof Element) ||
    !currentTarget.contains(target) ||
    !target.closest('button') ||
    ('key' in event && !['Enter', ' ', 'ArrowDown'].includes(String(event.key)))
  )
    return;
  event.preventDefault();
  event.stopPropagation();
}

function paneClass(active: boolean) {
  return active ? undefined : 'hidden lg:block';
}

function CandidateCardBody({
  candidateId,
  grants,
  requestedApplication,
  openComments = false,
  onApplicationChange,
  onDeleted,
  onMerged,
  refresh,
  cancellation,
  offerExit,
}: CandidateCardViewProps & {
  cancellation: ReturnType<typeof usePolygraphCancellation>;
  offerExit: ReturnType<typeof useOfferExit>;
}) {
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
  const tPipelineError = useTranslations('applications.pipeline.error');
  const tClose = useTranslations('candidates.close');
  const tShare = useTranslations('candidates.share');
  const [closing, setClosing] = useState<{
    kind: CloseKind;
    reasonCode?: string | undefined;
    preselected?: string | undefined;
    applicationId: string;
    token: string;
    version: number;
  } | null>(null);
  const [pipelining, setPipelining] = useState<PipelineOpening | null>(null);
  const justClosed = useRef(false);
  const [message, setMessage] = useState<{
    applicationId: string;
    change: CandidateMessageChange;
    version: number | null;
    screening: string | null;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [routing, setRouting] = useState<string | null>(null);
  const [reactivating, setReactivating] = useState<string | null>(null);
  const routed = useRef<string | null>(null);
  const routeCompleted = useRef(false);
  const flagOpener = useRef<'former' | 'unflag'>('former');
  const [left, setLeft] = useState(false);
  const [adding, setAdding] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submitted = useRef(false);
  const [transferring, setTransferring] = useState(false);
  const openDialog = {
    position: setSubmitting,
    add: setAdding,
    transfer: setTransferring,
    former: () => openAction('set'),
    unflag: () => openAction('clear'),
    merge: () => openAction('merge'),
    delete: setDeleting,
  };
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [tab, setTab] = useState<CardTab>(openComments ? 'comments' : 'info');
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
      setSubmitting(false);
      setTransferring(false);
      disposeOpening();
      setClosing(null);
      setPipelining(null);
      setRouting(null);
      setReactivating(null);
      routed.current = null;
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
  const fetching = cardRead.isFetching;
  const outdated =
    outdatedCards.has(candidateId) &&
    (fetching ||
      !!queryClient.getQueryState(cardOptions.queryKey)?.isInvalidated);
  const hold = outdated ? holdPress : undefined;
  useEffect(() => {
    if (!outdated) outdatedCards.delete(candidateId);
  });
  const wasOutdated = useRef(outdated);
  useEffect(() => {
    if (
      wasOutdated.current &&
      !outdated &&
      document.activeElement === document.body
    )
      root.current
        ?.querySelector<HTMLElement>('[data-pipeline-status]')
        ?.focus({ preventScroll: true });
    wasOutdated.current = outdated;
  }, [outdated]);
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
  const requestedIdentity = JSON.stringify([
    requestedApplication,
    openComments,
  ]);
  const arrivalId = openComments ? requestedIdentity : null;
  const arrivalHandled = useArrivalInput(arrivalId);
  const [previousRequest, setPreviousRequest] = useState(requestedIdentity);
  if (previousRequest !== requestedIdentity) {
    setPreviousRequest(requestedIdentity);
    if (openComments) setTab('comments');
    if (chosen !== null) setChosen(null);
    if (closing !== null) setClosing(null);
    if (pipelining !== null) setPipelining(null);
    if (reactivating !== null) setReactivating(null);
    if (openingHistory !== null) {
      openingHistory.dispose();
      setOpeningHistory(null);
    }
  }
  const requested = chosen ?? requestedApplication;
  const selected = selectApplication(visible, requested);
  if (message && selected) {
    const screening =
      selected.stage === 'IN_WORK' && selected.screeningAt
        ? `${selected.screeningAt} ${selected.screeningMeetUrl}`
        : null;
    if (selected.id !== message.applicationId) setMessage(null);
    else if (message.version !== null) {
      if (selected.version > message.version) setMessage(null);
    } else if (message.screening === null) {
      if (screening) setMessage({ ...message, screening });
      else if (selected.stage !== 'NEW') setMessage(null);
    } else if (screening !== message.screening) setMessage(null);
  }
  const messageOpen =
    message !== null &&
    message.applicationId === selected?.id &&
    (message.version === null || message.version === selected.version);
  if (
    closing &&
    data &&
    !visible.some((item) => item.id === closing.applicationId)
  )
    setClosing(null);
  const pipelineApplication =
    pipelining &&
    selected?.id === pipelining.applicationId &&
    visible.find((item) => item.id === pipelining.applicationId);
  if (
    pipelining &&
    data &&
    !visible.some((item) => item.id === pipelining.applicationId)
  )
    setPipelining(null);
  useEffect(() => {
    if (!routed.current || selected?.id !== routed.current) return;
    routed.current = null;
    root.current?.querySelector<HTMLElement>('[data-pipeline-status]')?.focus();
  });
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
  const captureCancellation = (
    application: CandidateCard['applications'][number],
    leaving: boolean,
  ) => {
    setChosen(application.id);
    offerExit.capture(application);
    cancellation.capture({
      applicationId: application.id,
      version: application.version,
      scheduledAt: application.polygraph?.scheduledAt,
      telegram: data.contacts?.telegram ?? null,
      leaving,
    });
  };
  const notice =
    cancellation.notice &&
    !cancellation.notice.leaving &&
    cancellation.notice.applicationId === selected?.id &&
    selected.version <= cancellation.notice.version
      ? cancellation.notice
      : undefined;
  const offerNotice = offerExit.noticeFor(selected);
  const capped = { ...data, applications: visible };
  const select = (id: string) => {
    if (!access.enabled()) return;
    setClosing(null);
    setPipelining(null);
    disposeOpening();
    setChosen(id);
    onApplicationChange?.(id);
  };
  const reactivatingApplication = visible.find(
    (item) => item.id === reactivating,
  );
  const showRouted = (id: string) => {
    routeCompleted.current = true;
    setRouting(null);
    routed.current = id;
    select(id);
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
            capture={() => {
              captureCancellation(closingApplication, false);
              return access.capture();
            }}
            onCommitted={cancellation.commit}
            openedVersion={closing.version}
            candidate={data}
            application={closingApplication}
            kind={closing.kind}
            initialReason={closing.reasonCode ?? closing.preselected}
            onClose={() => {
              offerExit.settle();
              setClosing(null);
            }}
            onClosed={() => {
              justClosed.current = true;
              setClosing(null);
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              const target = justClosed.current
                ? focusTargetAfterSuccess(root.current, closing.reasonCode)
                : (focusTargetAfterClose(
                    root.current,
                    closing.kind,
                    closing.reasonCode,
                  ) ?? root.current?.querySelector('h1'));
              justClosed.current = false;
              target?.focus();
            }}
          />
        </LazyDialog>
      )}
      {pipelining && pipelineApplication && (
        <LazyDialog
          open
          failedMessage={tPipelineError('loadFailed')}
          onFailed={() => setPipelining(null)}
        >
          <CandidatePipelineHost
            key={`${candidateId}:${pipelining.applicationId}:${pipelining.kind}:${pipelining.token}`}
            opening={pipelining}
            candidate={data}
            application={pipelineApplication}
            capture={() => {
              if (
                pipelining.kind === 'moveBack' ||
                pipelining.kind === 'forceMove'
              )
                captureCancellation(
                  pipelineApplication,
                  pipelineApplication.actions.some(
                    (item) =>
                      item.action === 'MOVE_BACK' && item.losesAccess === true,
                  ),
                );
              return access.capture();
            }}
            onCommitted={cancellation.commit}
            onWriteFailed={cancellation.release}
            root={root}
            onClose={() => {
              offerExit.settle();
              setPipelining(null);
            }}
            onMessage={(change, version) =>
              setMessage({
                applicationId: pipelining.applicationId,
                change,
                version: version || null,
                screening: null,
              })
            }
          />
        </LazyDialog>
      )}
      <LazyDialog
        open={adding}
        failedMessage={tAdd('loadFailed')}
        onFailed={() => setAdding(false)}
      >
        <CandidateCardMutationDialogs
          kind="add"
          root={root}
          dialog={{
            candidate: data,
            onClose: () => setAdding(false),
          }}
        />
      </LazyDialog>
      {routing !== null && selected?.id === routing && (
        <LazyDialog
          open
          failedMessage={tPipelineError('loadFailed')}
          onFailed={() => setRouting(null)}
        >
          <CandidateCardMutationDialogs
            key={routing}
            kind="route"
            root={root}
            completed={routeCompleted}
            dialog={{
              candidateId,
              candidateName: data.fullName,
              applicationId: routing,
              vacancyId: selected.vacancy.id,
              capture: access.capture,
              onRouted: showRouted,
              onClose: () => setRouting(null),
            }}
          />
        </LazyDialog>
      )}
      {reactivatingApplication && (
        <LazyDialog
          open
          failedMessage={tPipelineError('loadFailed')}
          onFailed={() => setReactivating(null)}
        >
          <CandidateCardMutationDialogs
            key={reactivatingApplication.id}
            kind="reactivate"
            root={root}
            completed={routeCompleted}
            dialog={{
              candidate: data,
              application: {
                id: reactivatingApplication.id,
                version: reactivatingApplication.version,
                vacancyId: reactivatingApplication.vacancy.id,
                canReactivate: reactivatingApplication.canReactivate,
              },
              onClose: () => setReactivating(null),
              onReactivated: (applicationId) => {
                setReactivating(null);
                showRouted(applicationId);
              },
            }}
          />
        </LazyDialog>
      )}
      <LazyDialog
        open={submitting}
        failedMessage={tPipelineError('loadFailed')}
        onFailed={() => setSubmitting(false)}
      >
        <CandidateCardMutationDialogs
          kind="position"
          root={root}
          takeCompleted={() => {
            const completed = submitted.current;
            submitted.current = false;
            return completed;
          }}
          dialog={{
            candidate: data,
            onClose: () => setSubmitting(false),
            onSubmitted: (applicationId) => {
              submitted.current = true;
              setSubmitting(false);
              select(applicationId);
            },
          }}
        />
      </LazyDialog>
      <LazyDialog
        open={transferring}
        failedMessage={tTransfer('loadFailed')}
        onFailed={() => setTransferring(false)}
      >
        <CandidateCardMutationDialogs
          kind="transfer"
          root={root}
          dialog={{
            candidate: data,
            onClose: () => setTransferring(false),
            onLeft: () => {
              setLeft(true);
              onDeleted();
            },
          }}
        />
      </LazyDialog>
      {opening && opening.mode !== 'merge' && openingHistory && (
        <LazyDialog
          open
          failedMessage={tFormer('loadFailed')}
          onFailed={() => closeOpening(opening?.token)}
        >
          <CandidateCardMutationDialogs
            key={opening?.token}
            kind="former"
            root={root}
            flagOpener={flagOpener}
            dialog={{
              opening: opening,
              history: openingHistory,
              authority: access,
              candidate: data,
              onClose: () => closeOpening(opening?.token),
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
          <CandidateCardMutationDialogs
            key={opening?.token}
            kind="merge"
            root={root}
            dialog={{
              opening: opening,
              history: openingHistory,
              authority: access,
              candidate: data,
              onClose: () => closeOpening(opening?.token),
              onMergedAway: (survivorId) => {
                setLeft(true);
                onMerged(survivorId);
              },
            }}
          />
        </LazyDialog>
      )}
      <LazyDialog
        open={deleting}
        failedMessage={tDelete('loadFailed')}
        onFailed={() => setDeleting(false)}
      >
        <CandidateCardMutationDialogs
          kind="delete"
          root={root}
          dialog={{
            candidate: data,
            onClose: () => setDeleting(false),
            onDeleted: () => {
              setLeft(true);
              onDeleted();
            },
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
        <div
          className={cn(
            'contents',
            outdated &&
              '[&_button]:opacity-50 [&_button]:[transition:opacity_0s_300ms]',
          )}
          aria-busy={outdated}
          onClickCapture={hold}
          onKeyDownCapture={hold}
          onPointerDownCapture={hold}
        >
          {selected && (
            <LoadBoundary
              fallback={<ChunkFailed message={tPipelineError('loadFailed')} />}
            >
              <Suspense fallback={null}>
                <CandidatePipelinePanel
                  key={selected.id}
                  candidateName={data.fullName}
                  access={access}
                  candidateId={candidateId}
                  application={selected}
                  routing={{
                    capture: access.capture,
                    onRouted: showRouted,
                    onPick: () => {
                      if (!access.enabled()) return;
                      routeCompleted.current = false;
                      setRouting(selected.id);
                    },
                  }}
                  grants={grants}
                  telegram={data.contacts?.telegram}
                  polygraphCancellation={notice}
                  offerCancellation={offerNotice}
                  messageOpen={messageOpen}
                  messageChange={message?.change}
                  onMessageToggle={() =>
                    setMessage(
                      messageOpen
                        ? null
                        : {
                            applicationId: selected.id,
                            change: 'invite',
                            version: selected.version,
                            screening: null,
                          },
                    )
                  }
                  onReactivate={() => {
                    if (!access.enabled()) return;
                    routeCompleted.current = false;
                    setReactivating(selected.id);
                  }}
                  onPipeline={({ kind, onBehalf }) => {
                    if (!access.enabled()) return;
                    setClosing(null);
                    setPipelining({
                      kind,
                      onBehalf,
                      applicationId: selected.id,
                      version: selected.version,
                      token: crypto.randomUUID(),
                    });
                  }}
                  onClose={(kind, reasonCode) => {
                    if (!access.enabled()) return;
                    setPipelining(null);
                    setClosing({
                      reasonCode,
                      preselected:
                        kind === 'reject' && !reasonCode
                          ? offerExit.declineReason(selected.id)
                          : undefined,
                      kind,
                      applicationId: selected.id,
                      version: selected.version,
                      token: crypto.randomUUID(),
                    });
                  }}
                />
              </Suspense>
            </LoadBoundary>
          )}
        </div>
        {outdated && (cardRead.isError || !fetching) && (
          <CandidateCardLoadError
            retrying={fetching}
            onRetry={() => {
              if (!access.enabled()) return;
              void cardRead.refetch().then((result) => {
                if (!result.isError)
                  root.current
                    ?.querySelector<HTMLElement>('[data-pipeline-status]')
                    ?.focus();
              });
            }}
          />
        )}
      </div>
      <div
        className={cn(
          'flex flex-col gap-4 empty:hidden lg:empty:hidden',
          paneClass(tab === 'comments'),
        )}
      >
        {tab === 'comments' && (
          <div className="lg:hidden">
            <CandidateApplicationSelector
              applications={visible}
              requested={selected?.id}
              onSelect={select}
            />
          </div>
        )}
        <LoadBoundary fallback={<CommentsChunkFailed />}>
          <Suspense fallback={<CommentsPlaceholder />}>
            <CandidateComments
              candidateId={candidateId}
              applicationId={selected?.id}
              canWrite={grants.some(
                (grant) => grant.permission === 'comment.create',
              )}
              access={access}
              arrival={{ id: arrivalId, handled: arrivalHandled }}
            />
          </Suspense>
        </LoadBoundary>
      </div>
      <div className={cn('lg:order-last', paneClass(tab === 'info'))}>
        <div className="flex flex-col gap-6">
          <CandidateCardProfile card={capped} />
          <LoadBoundary fallback={<NotesChunkFailed />}>
            <Suspense fallback={<NotesPlaceholder />}>
              <CandidatePrivateNotes
                candidateId={candidateId}
                access={access}
              />
            </Suspense>
          </LoadBoundary>
          <CandidateCvSection candidateId={candidateId} access={access} />
          <LoadBoundary fallback={<AttachmentsChunkFailed />}>
            <Suspense fallback={null}>
              <CandidateAttachmentsSection
                candidateId={candidateId}
                access={access}
              />
            </Suspense>
          </LoadBoundary>
        </div>
      </div>
      <div className={paneClass(tab === 'history')}>
        <LoadBoundary fallback={<HistoryChunkFailed />}>
          <Suspense fallback={<HistoryPlaceholder />}>
            <CandidateHistoryFeed
              candidateId={candidateId}
              filter={filter}
              onFilterChange={setFilter}
              access={access}
            />
          </Suspense>
        </LoadBoundary>
      </div>
    </div>
  );
}

export interface CandidateCardViewProps {
  candidateId: string;
  grants: Me['grants'];
  requestedApplication?: string | readonly string[] | null;
  openComments?: boolean;
  onApplicationChange?: (applicationId: string) => void;
  onDeleted: () => void;
  onMerged: (survivorId: string) => void;
  refresh: () => void | Promise<void>;
}

function LeavingCancellation({
  scheduledAt,
  telegram,
}: {
  scheduledAt: string;
  telegram: string | null;
}) {
  const router = useRouter();
  const leave = () => router.push('/candidates');
  return (
    <LoadBoundary
      fallback={
        <PolygraphCancellationFallback
          scheduledAt={scheduledAt}
          onClose={leave}
        />
      }
    >
      <Suspense fallback={null}>
        <PolygraphCancellationDialog
          scheduledAt={scheduledAt}
          telegram={telegram}
          onClose={leave}
        />
      </Suspense>
    </LoadBoundary>
  );
}

function CandidateCardFlow(props: CandidateCardViewProps) {
  const cancellation = usePolygraphCancellation(
    props.candidateId,
    props.refresh,
  );
  const offerExit = useOfferExit(props.candidateId);
  return (
    <>
      {cancellation.notice?.leaving && (
        <LeavingCancellation
          scheduledAt={cancellation.notice.scheduledAt}
          telegram={cancellation.notice.telegram}
        />
      )}
      <CandidateCardBody
        {...props}
        refresh={cancellation.refresh}
        cancellation={cancellation}
        offerExit={offerExit}
      />
    </>
  );
}

export function CandidateCardView(props: CandidateCardViewProps) {
  return <CandidateCardFlow key={props.candidateId.toLowerCase()} {...props} />;
}
