'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import { useFormatter, useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { focusByKey } from '@/components/positions/focus-key';
import { PositionsSkeleton } from '@/components/positions/positions-skeleton';
import { SectionError } from '@/components/states/section-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { bonusRequestsQuery, type BonusRequestMode } from '@/lib/queries/bonus';
import type { BonusChangeList } from '@/lib/schemas/bonus';
import type { ListLayout } from '@/lib/use-list-layout';
import type { BonusDecision } from './bonus-decision';
import { BonusDecisionHost } from './bonus-decision-host';
import { useBonusDecision } from './use-bonus-decision';
import { useBonusTerms } from './use-bonus-terms';

type Request = BonusChangeList['items'][number];

const TONES = {
  PENDING: 'warning',
  APPROVED: 'success',
  DECLINED: 'danger',
  WITHDRAWN: 'neutral',
  SUPERSEDED: 'neutral',
} as const;

const HEADING_ID = 'bonus-requests';
const HISTORY_PREVIEW = 5;

function useChangeText() {
  const t = useTranslations('bonus');
  const { money, proposed } = useBonusTerms();
  return (item: Request) => {
    const from =
      item.target.type === 'VACANCY' && !item.base.override
        ? t('vacancy.asPosition')
        : money(item.base.amountMinor);
    return `${from} → ${proposed(item)}`;
  };
}

function RequestItem({
  item,
  mode,
  onDecide,
}: {
  item: Request;
  mode: BonusRequestMode;
  onDecide: (
    action: BonusDecision['action'],
    item: Request,
    trigger: HTMLElement,
  ) => void;
}) {
  const t = useTranslations('bonus');
  const tActions = useTranslations('settings.polygraphPlaces');
  const format = useFormatter();
  const change = useChangeText()(item);
  const author = `${item.requestedByName} · ${format.dateTime(
    new Date(item.requestedAt),
    { day: '2-digit', month: '2-digit', year: 'numeric' },
  )}`;
  const comment = item.declineReason
    ? `${t('request.commentLabel')}: ${item.declineReason}`
    : null;
  const actions: readonly BonusDecision['action'][] =
    item.status !== 'PENDING'
      ? []
      : mode === 'decide'
        ? ['approve', 'decline']
        : item.own
          ? ['withdraw']
          : [];
  return (
    <li
      tabIndex={-1}
      data-focus-key={`request:${item.id}`}
      className="flex flex-col gap-2 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-foreground font-semibold [overflow-wrap:anywhere]">
          {item.targetName}
        </p>
        <Badge tone={TONES[item.status]}>
          {t(`request.status.${item.status}`)}
        </Badge>
      </div>
      <p className="text-sm font-medium tabular-nums">{change}</p>
      <p className="text-muted-foreground text-xs">{author}</p>
      <p className="text-muted-foreground text-sm [overflow-wrap:anywhere] whitespace-pre-line">
        {item.reason}
      </p>
      {comment && (
        <p className="text-sm [overflow-wrap:anywhere] whitespace-pre-line">
          {comment}
        </p>
      )}
      {actions.length > 0 && (
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          {actions.map((action) => (
            <Button
              key={action}
              variant={action === 'approve' ? 'default' : 'outline'}
              size="sm"
              className="h-11 md:h-8"
              aria-label={tActions('actionLabel', {
                action: t(`request.${action}`),
                name: item.targetName,
              })}
              data-focus-key={`${action}:${item.id}`}
              onClick={(event) => onDecide(action, item, event.currentTarget)}
            >
              {t(`request.${action}`)}
            </Button>
          ))}
        </div>
      )}
    </li>
  );
}

export function BonusRequestList({
  mode,
  layout,
  fallbackFocusId,
}: {
  mode: BonusRequestMode;
  layout: ListLayout;
  fallbackFocusId: string;
}) {
  const t = useTranslations('bonus');
  const tTasks = useTranslations('dashboard.tasks');
  const changeOf = useChangeText();
  const query = useInfiniteQuery(bonusRequestsQuery(mode));
  const headingRef = useRef<HTMLHeadingElement>(null);
  const dialog = useBonusDecision(() =>
    (headingRef.current ?? document.getElementById(fallbackFocusId))?.focus(),
  );
  const [expanded, setExpanded] = useState(false);
  const loaded = query.data?.pages.flatMap((page) => page.items) ?? [];
  const items = [
    ...loaded.filter((item) => item.status === 'PENDING'),
    ...loaded.filter((item) => item.status !== 'PENDING'),
  ];
  const shown =
    mode === 'request' && !expanded ? items.slice(0, HISTORY_PREVIEW) : items;
  const folded = items[shown.length];

  const showMore = () => {
    setExpanded(true);
    if (folded) focusByKey(`request:${folded.id}`);
    else if (!query.isFetchingNextPage) void query.fetchNextPage();
  };

  if (query.data && items.length === 0 && !dialog.decision) return null;

  const decide = (
    action: BonusDecision['action'],
    item: Request,
    trigger: HTMLElement,
  ) => {
    dialog.decide(
      {
        action,
        request: {
          id: item.id,
          summary: `${item.targetName}: ${changeOf(item)}`,
          needsScheme:
            item.target.type === 'POSITION' &&
            item.mode === 'SET' &&
            item.base.scheme === null,
          vacancyId: item.target.type === 'VACANCY' ? item.target.id : null,
        },
      },
      trigger,
    );
  };

  return (
    <section aria-labelledby={HEADING_ID} className="mb-6">
      <h2
        ref={headingRef}
        id={HEADING_ID}
        tabIndex={-1}
        className="mb-2 text-sm font-semibold focus:outline-none"
      >
        {t('request.title')}
      </h2>
      {query.data ? (
        <ul className="border-border bg-surface divide-border divide-y rounded-xl border">
          {shown.map((item) => (
            <RequestItem
              key={item.id}
              item={item}
              mode={mode}
              onDecide={decide}
            />
          ))}
        </ul>
      ) : (
        !query.isError && <PositionsSkeleton layout={layout} />
      )}
      {query.isError && (
        <SectionError
          title={t('loadError')}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      )}
      {(folded || query.hasNextPage) && (
        <Button
          variant="outline"
          className="mt-3 h-11 w-full sm:w-auto"
          aria-disabled={query.isFetchingNextPage || undefined}
          onClick={showMore}
        >
          {tTasks('showMore')}
        </Button>
      )}
      <BonusDecisionHost {...dialog} />
    </section>
  );
}
