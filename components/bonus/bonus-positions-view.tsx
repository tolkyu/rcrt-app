'use client';

import { useQuery } from '@tanstack/react-query';
import { ListChecks } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { lazy, Suspense, useRef, useState, type ReactNode } from 'react';
import { focusByKey } from '@/components/positions/focus-key';
import { PositionsSkeleton } from '@/components/positions/positions-skeleton';
import { PageHeader } from '@/components/shell/page-header';
import { EmptyState } from '@/components/states/empty-state';
import { MfaRequiredAlert } from '@/components/states/mfa-required-alert';
import { SectionError } from '@/components/states/section-error';
import { Button } from '@/components/ui/button';
import { FilterSelectField } from '@/components/ui/filter-select-field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { LoadBoundary } from '@/components/ui/load-boundary';
import { ApiError } from '@/lib/api-client';
import {
  groupPositions,
  parsePositionsSearch,
  positionsSearch,
  resolvePositionsVertical,
  type PositionVertical,
} from '@/lib/position-list';
import { positionNameKey } from '@/lib/position-name';
import {
  bonusPositionsQuery,
  type BonusRequestMode,
} from '@/lib/queries/bonus';
import { toast } from '@/lib/toast';
import { useListLayout, type ListLayout } from '@/lib/use-list-layout';
import { ALL_VERTICALS } from '@/lib/vertical-filter';
import {
  BonusCards,
  BonusTable,
  type BonusPosition,
} from './bonus-position-rows';
import { BonusLaunch } from './bonus-launch';
import { BonusDecisionHost } from './bonus-decision-host';
import { BonusRequestList } from './bonus-request-list';
import { useBonusDecision } from './use-bonus-decision';
import { useBonusTerms } from './use-bonus-terms';

const BonusPositionDialog = lazy(() =>
  import('./bonus-position-dialog').then((module) => ({
    default: module.BonusPositionDialog,
  })),
);

export function BonusPositionsView({
  managedVerticals,
  defaultVertical,
  initialLayout,
  canEdit,
  requestMode,
}: {
  managedVerticals: readonly PositionVertical[];
  defaultVertical: string;
  initialLayout: ListLayout;
  canEdit: boolean;
  requestMode: BonusRequestMode | null;
}) {
  const t = useTranslations('bonus');
  const tPositions = useTranslations('positions');
  const tSettings = useTranslations('settings');
  const tSearch = useTranslations('vacancies.team.assignDialog');
  const tCommon = useTranslations('common');
  const tStates = useTranslations('states');
  const layout = useListLayout(initialLayout);
  const params = useSearchParams();
  const url = parsePositionsSearch(new URLSearchParams(params.toString()));
  const vertical = resolvePositionsVertical(
    url.vertical,
    defaultVertical,
    managedVerticals,
  );
  const query = useQuery(bonusPositionsQuery());
  const [search, setSearch] = useState('');
  const [target, setTarget] = useState<BonusPosition | null>(null);
  const focusAfterClose = useRef('');
  const withdrawal = useBonusDecision(() =>
    focusByKey(focusAfterClose.current),
  );
  const { proposed } = useBonusTerms();

  const navigate = (next: { vertical?: string; inactive?: boolean }) => {
    const value = positionsSearch({
      vertical: next.vertical ?? url.vertical,
      inactive: next.inactive ?? url.inactive,
    });
    window.history.replaceState(
      null,
      '',
      value ? `?${value}` : window.location.pathname,
    );
  };

  const mfaLost =
    query.error instanceof ApiError && query.error.code === 'MFA_REQUIRED';
  const data = mfaLost ? undefined : query.data;
  const groups = groupPositions(
    data?.items ?? [],
    managedVerticals,
    vertical,
    url.inactive,
  );
  const scoped = groups.reduce((sum, group) => sum + group.total, 0);
  const listed = groups.reduce((sum, group) => sum + group.items.length, 0);
  const key = positionNameKey(search);
  const matched = groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) =>
        positionNameKey(item.name).includes(key),
      ),
    }))
    .filter((group) => group.items.length > 0);
  const visibleCount = matched.reduce(
    (sum, group) => sum + group.items.length,
    0,
  );
  const grouped = vertical === ALL_VERTICALS && managedVerticals.length > 1;

  const openDialog = (position: BonusPosition) => {
    focusAfterClose.current = `${canEdit ? 'edit' : 'propose'}:${position.id}`;
    setTarget(position);
  };

  const withdraw = (
    { id, name, pendingChange }: BonusPosition,
    trigger: HTMLElement,
  ) => {
    if (!pendingChange) return;
    focusAfterClose.current = `propose:${id}`;
    withdrawal.decide(
      {
        action: 'withdraw',
        request: {
          id: pendingChange.id,
          summary: `${name}: ${proposed(pendingChange)}`,
          needsScheme: false,
          vacancyId: null,
        },
      },
      trigger,
    );
  };

  let body: ReactNode;
  let hasRows = false;
  if (!data) {
    body = query.isError ? (
      <SectionError
        title={t('loadError')}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    ) : (
      <PositionsSkeleton layout={layout} />
    );
  } else if (scoped === 0) {
    body = <EmptyState icon={ListChecks} title={tPositions('empty.title')} />;
  } else if (listed === 0) {
    body = (
      <EmptyState
        icon={ListChecks}
        title={tPositions('emptyActive.title')}
        action={
          <Button
            variant="outline"
            onClick={() => navigate({ inactive: true })}
          >
            {tPositions('emptyActive.action')}
          </Button>
        }
      />
    );
  } else if (visibleCount === 0) {
    body = <EmptyState icon={ListChecks} title={tCommon('comboboxEmpty')} />;
  } else {
    hasRows = true;
    const List = layout === 'table' ? BonusTable : BonusCards;
    body = (
      <List
        groups={matched}
        grouped={grouped}
        onEdit={canEdit ? openDialog : null}
        onPropose={openDialog}
        onWithdraw={withdraw}
      />
    );
  }

  return (
    <div className="max-w-5xl">
      <PageHeader title={t('title')} />
      {mfaLost ? (
        <MfaRequiredAlert
          message={tSettings('mfaRequired')}
          next="/settings/bonuses"
        />
      ) : (
        <>
          {canEdit && <BonusLaunch />}
          {requestMode && (
            <BonusRequestList
              mode={requestMode}
              layout={layout}
              fallbackFocusId="bonus-search"
            />
          )}
          <section
            aria-label={tPositions('filtersLabel')}
            className="mb-4 flex flex-wrap items-end gap-x-6 gap-y-2"
          >
            {managedVerticals.length > 1 && (
              <div className="w-full sm:w-64">
                <FilterSelectField
                  id="bonus-vertical-filter"
                  label={tPositions('filterVertical')}
                  value={vertical}
                  onChange={(value) => navigate({ vertical: value })}
                  options={[
                    {
                      value: ALL_VERTICALS,
                      label: tPositions('allVerticals'),
                    },
                    ...managedVerticals.map((entry) => ({
                      value: entry.id,
                      label: entry.name,
                    })),
                  ]}
                />
              </div>
            )}
            <div className="flex w-full flex-col gap-1 sm:w-64">
              <Label htmlFor="bonus-search" className="text-xs">
                {tSearch('search')}
              </Label>
              <Input
                id="bonus-search"
                type="search"
                autoComplete="off"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={url.inactive}
                onChange={(event) =>
                  navigate({ inactive: event.target.checked })
                }
                className="accent-primary size-5"
              />
              {tPositions('showInactive')}
            </label>
          </section>
          <section
            aria-label={tPositions('listLabel')}
            className={
              hasRows && layout === 'cards'
                ? undefined
                : 'border-border bg-surface overflow-hidden rounded-xl border'
            }
          >
            {body}
          </section>
          {query.isError && data && (
            <SectionError
              title={t('loadError')}
              onRetry={() => void query.refetch()}
              retrying={query.isFetching}
            />
          )}
          <p role="status" className="text-muted-foreground mt-4 text-sm">
            {visibleCount > 0
              ? tPositions('shown', { count: visibleCount })
              : null}
          </p>
        </>
      )}
      <BonusDecisionHost {...withdrawal} />
      {target && (
        <LoadBoundary
          key={target.id}
          fallback={null}
          onError={() => {
            toast.error(tStates('errorTitle'));
            setTarget(null);
          }}
        >
          <Suspense fallback={null}>
            <BonusPositionDialog
              target={target}
              request={!canEdit}
              onClose={() => setTarget(null)}
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                focusByKey(focusAfterClose.current);
              }}
            />
          </Suspense>
        </LoadBoundary>
      )}
    </div>
  );
}
