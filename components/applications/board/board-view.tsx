'use client';

import { SearchX, Users } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  lazy,
  Suspense,
  useCallback,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { CandidatesClosed } from '@/components/candidates/candidates-closed';
import { PageHeader } from '@/components/shell/page-header';
import { EmptyState } from '@/components/states/empty-state';
import { Button } from '@/components/ui/button';
import { LoadBoundary } from '@/components/ui/load-boundary';
import { denialOf, grantStamp, isTransientFailure } from '@/lib/access-denial';
import {
  boardUrlSearch,
  canConfirmFirstDay,
  canFilterMine,
  formatBoardVacancyNumber,
  parseBoardUrl,
  sortVerticals,
  visibleBoardStages,
  type BoardUrlState,
} from '@/lib/application-board';
import { loadOrReload } from '@/lib/load-or-reload';
import type { Me } from '@/lib/schemas/me';
import type { BoardStage } from '@/lib/schemas/application-board';
import { BoardClockProvider } from './board-card';
import { BoardFirstDay } from './board-first-day';
import { BoardColumnView, useColumnCount } from './board-column';
import type { VacancyChoice } from './board-filter-fields';
import { focusBoardCard } from './board-focus';
import { BoardSkeleton } from './board-skeleton';
import { BoardStageTabs } from './board-stage-tabs';
import { BoardToolbar } from './board-toolbar';
import { useBoardAccess } from './use-board-access';
import { useBoardActions } from './use-board-actions';
import { useBoardData, type LoadedMore } from './use-board-data';
import { useBoardDnd } from './use-board-dnd';

const PHONE = '(max-width: 767px)';
const BoardFilterSheet = lazy(() =>
  loadOrReload(() => import('./board-filter-sheet')),
);
const CandidatesError = lazy(() =>
  loadOrReload(() => import('@/components/candidates/candidates-error')).then(
    (module) => ({ default: module.CandidatesError }),
  ),
);

const navigate = (next: BoardUrlState) => {
  const search = boardUrlSearch(next);
  window.history.replaceState(
    null,
    '',
    search ? `?${search}` : window.location.pathname,
  );
};

export function BoardView({
  actorId,
  grants,
  verticals: allVerticals,
  defaultVerticalId,
  createAction,
  viewSwitch,
}: {
  actorId: string;
  grants: Me['grants'];
  verticals: readonly { readonly id: string; readonly name: string }[];
  defaultVerticalId: string;
  createAction?: ReactNode;
  viewSwitch: ReactNode;
}) {
  const t = useTranslations('candidates.board');
  const tList = useTranslations('candidates.list');
  const tCard = useTranslations('candidates.board.card');
  const tCommon = useTranslations('common');
  const tStages = useTranslations('candidates.stages');
  const params = useSearchParams();
  const url = parseBoardUrl(params);
  const verticals = useMemo(() => sortVerticals(allVerticals), [allVerticals]);
  const verticalId = verticals.some((item) => item.id === url.vertical)
    ? (url.vertical ?? defaultVerticalId)
    : defaultVerticalId;
  const filters = useMemo(
    () => ({
      verticalId,
      ...(url.vacancy ? { vacancyId: url.vacancy } : {}),
      mine: url.mine,
    }),
    [verticalId, url.vacancy, url.mine],
  );
  const stages = useMemo(() => visibleBoardStages(grants), [grants]);
  const mineAllowed = canFilterMine(grants);
  const confirms = canConfirmFirstDay(grants, verticalId);
  const canCreate = grants.some(
    (grant) => grant.permission === 'candidate.create',
  );
  const active: BoardStage =
    url.stage && stages.includes(url.stage) ? url.stage : (stages[0] ?? 'NEW');

  const [labels, setLabels] = useState<Record<string, string>>({});
  const [announcement, setAnnouncement] = useState('');
  const [sheet, setSheet] = useState(false);
  const onLoaded = useCallback(
    (loaded: LoadedMore) => {
      setAnnouncement(t('loadedMore', { count: loaded.count }));
      if (loaded.firstId) focusBoardCard(loaded.firstId, loaded.stage);
    },
    [t],
  );
  const access = useBoardAccess(`${actorId}:${grantStamp(grants)}`);
  const { query, pages, loadMore } = useBoardData(
    filters,
    onLoaded,
    access.closed !== null,
    access.deny,
  );
  if (!access.closed && query.error) access.deny(query.error);
  const closed = access.closed ?? denialOf(query.error);
  const board = closed ? undefined : query.data;
  const now = useMemo(
    () => new Date(query.dataUpdatedAt),
    [query.dataUpdatedAt],
  );
  const updatedAt = query.dataUpdatedAt ? now : null;
  const apply = (patch: Partial<BoardUrlState>) =>
    navigate({ ...url, vertical: verticalId, ...patch });
  const reveal = (stage: BoardStage) => {
    if (window.matchMedia(PHONE).matches) apply({ stage });
  };
  const { open, dialog, notice, ghost, pending } = useBoardActions(
    filters,
    () => setAnnouncement(t('moved')),
    reveal,
    closed !== null,
  );
  const dnd = useBoardDnd({
    board,
    stages,
    now,
    confirms,
    onDrop: (card, move) => {
      open({ kind: move.kind, card, ghost: true }).catch(() => false);
    },
  });
  const columnCount = useColumnCount();

  const vacancyId = url.vacancy;
  const vacancyCard = vacancyId
    ? board?.columns
        .flatMap((column) => column.items)
        .find((card) => card.vacancy.id === vacancyId)
    : undefined;
  const vacancy: VacancyChoice | null = vacancyId
    ? {
        id: vacancyId,
        label:
          labels[vacancyId] ??
          (vacancyCard
            ? tCard('vacancy', {
                number: formatBoardVacancyNumber(vacancyCard.vacancy.number),
                title: vacancyCard.vacancy.title,
              })
            : tList('unknownOption')),
      }
    : null;

  const setVacancy = (choice: VacancyChoice | null) => {
    if (choice)
      setLabels((current) => ({ ...current, [choice.id]: choice.label }));
    apply({ vacancy: choice?.id ?? null });
  };
  const filtered = Boolean(url.vacancy) || url.mine;
  const reset = () => apply({ vacancy: null, mine: false });
  const refresh = () => {
    query.refetch().catch(() => undefined);
  };

  if (closed)
    return (
      <>
        <PageHeader title={tList('title')} subtitle={tList('subtitle')} />
        {closed.reason === 'session' ? <BoardSkeleton /> : <CandidatesClosed />}
      </>
    );

  const columns = board?.columns.filter((column) =>
    stages.includes(column.stage),
  );
  const hasCards = columns?.some((column) => column.items.length > 0) ?? false;
  const vertical = verticals.find((item) => item.id === verticalId);

  let body: ReactNode;
  if (!board) {
    body = query.isError ? (
      <Suspense fallback={null}>
        <CandidatesError
          error={query.error}
          onRetry={refresh}
          retrying={query.isFetching}
        />
      </Suspense>
    ) : (
      <BoardSkeleton />
    );
  } else if (!hasCards) {
    body = filtered ? (
      <EmptyState
        icon={SearchX}
        title={tList('filteredEmpty.title')}
        description={tList('filteredEmpty.description')}
        action={
          <Button variant="outline" onClick={reset}>
            {tList('resetFilters')}
          </Button>
        }
      />
    ) : (
      <EmptyState
        icon={Users}
        title={t('empty.title', { vertical: vertical?.name ?? '' })}
        action={
          canCreate && (
            <Button asChild>
              <Link href="/candidates/new">{t('empty.add')}</Link>
            </Button>
          )
        }
      />
    );
  } else {
    body = (
      <BoardFirstDay value={confirms}>
        <BoardClockProvider>
          <div
            {...dnd.intent}
            data-board-root
            className="flex min-w-0 flex-col gap-3 md:-m-0.5 md:flex-row md:overflow-x-auto md:p-0.5 md:pb-4"
          >
            {columns?.map((column) => (
              <BoardColumnView
                key={column.stage}
                column={column}
                hidden={column.stage !== active}
                now={now}
                drop={dnd.dropFor(column.stage)}
                reason={dnd.reasonFor(column.stage)}
                ghost={ghost?.stage === column.stage ? ghost : null}
                draggingId={dnd.draggingId}
                pending={pending}
                page={pages[column.stage] ?? 'idle'}
                onOpen={open}
                onLoadMore={loadMore}
              />
            ))}
          </div>
        </BoardClockProvider>
      </BoardFirstDay>
    );
  }

  return (
    <>
      <PageHeader
        title={tList('title')}
        subtitle={tList('subtitle')}
        primary={createAction}
      />
      {viewSwitch}
      <BoardToolbar
        verticals={verticals}
        verticalId={verticalId}
        vacancy={vacancy}
        mine={url.mine}
        canMine={mineAllowed}
        filtered={filtered}
        activeCount={Number(Boolean(url.vacancy)) + Number(url.mine)}
        updatedAt={updatedAt}
        refreshing={query.isFetching}
        onVertical={(id) => navigate({ ...url, vertical: id, vacancy: null })}
        onVacancy={setVacancy}
        onMine={(mine) => apply({ mine })}
        onReset={reset}
        onRefresh={refresh}
        onOpenSheet={() => setSheet(true)}
      />
      {board && query.isError && isTransientFailure(query.error) && (
        <div
          role="alert"
          className="border-border bg-warning-subtle text-warning-text mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-3 text-sm"
        >
          <span>{t('staleBanner', { at: now })}</span>
          <Button variant="outline" size="sm" onClick={refresh}>
            {tCommon('retry')}
          </Button>
        </div>
      )}
      {board && columns && (
        <BoardStageTabs
          tabs={columns.map((column) => ({
            stage: column.stage,
            label: tStages(column.stage),
            count: columnCount(column),
          }))}
          active={active}
          onSelect={(stage) => apply({ stage })}
        />
      )}
      <section aria-label={t('regionLabel')} aria-busy={query.isFetching}>
        {body}
      </section>
      <p role="status" className="sr-only">
        {announcement}
      </p>
      {dialog}
      {notice}
      {dnd.layer}
      {sheet && (
        <LoadBoundary fallback={null} onError={() => setSheet(false)}>
          <Suspense fallback={null}>
            <BoardFilterSheet
              verticalId={verticalId}
              vacancy={vacancy}
              mine={url.mine}
              canMine={mineAllowed}
              onClose={() => setSheet(false)}
              onApply={(next) => {
                const choice = next.vacancy;
                if (choice)
                  setLabels((current) => ({
                    ...current,
                    [choice.id]: choice.label,
                  }));
                apply({ vacancy: choice?.id ?? null, mine: next.mine });
                setSheet(false);
              }}
            />
          </Suspense>
        </LoadBoundary>
      )}
    </>
  );
}
