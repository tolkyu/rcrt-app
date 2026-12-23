'use client';

import { LoaderCircle } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { KeyboardEvent, ReactNode } from 'react';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  cardDecisions,
  daysInStage,
  formatBoardVacancyNumber,
  isDecisionCard,
} from '@/lib/application-board';
import type { BoardCard } from '@/lib/schemas/application-board';
import { cn } from '@/lib/utils';
import BoardCardMenu from './board-card-menu';
import type { BoardActionKind, OpenBoardAction } from './board-types';

const spinner = (
  <LoaderCircle
    aria-hidden="true"
    className="animate-spin motion-reduce:animate-none"
  />
);

const NAME_CLASS =
  'text-foreground line-clamp-2 min-w-0 text-sm leading-5 font-medium [overflow-wrap:anywhere]';

const subStateKey = (card: BoardCard) => {
  if (card.stage === 'NEW') return 'new';
  if (card.stage === 'IN_WORK') return 'inWork';
  if (card.stage !== 'SUBMITTED_TO_TL') return null;
  if (card.tlDecision === 'ACCEPTED') return 'accepted';
  return isDecisionCard(card) ? 'pendingOwn' : 'pending';
};

function openMenu(root: HTMLElement) {
  const trigger = [
    ...root.querySelectorAll<HTMLElement>('[data-slot="row-actions-trigger"]'),
  ].find((item) => item.checkVisibility());
  if (!trigger) return;
  trigger.focus();
  if (trigger.getAttribute('aria-haspopup') === 'dialog') trigger.click();
  else
    trigger.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
}

export function BoardCardBody({
  card,
  now,
  title,
}: {
  card: BoardCard;
  now: Date;
  title?: ReactNode;
}) {
  const t = useTranslations('candidates.board.card');
  const tState = useTranslations('applications.pipeline.status');
  const name = card.candidate.fullName ?? t('unnamed');
  const subState = subStateKey(card);
  const days = daysInStage(card.stageEnteredAt, now);
  const vacancy = t('vacancy', {
    number: formatBoardVacancyNumber(card.vacancy.number),
    title: card.vacancy.title,
  });
  const vacancyLine = card.teamLeadName
    ? t('teamLead', { vacancy, teamLead: card.teamLeadName })
    : vacancy;
  const stateLine =
    card.stage === 'IN_WORK' && card.screeningAt
      ? t('screening', { at: new Date(card.screeningAt) })
      : subState
        ? tState(subState)
        : null;
  return (
    <>
      <span className="flex items-start gap-2 pr-10">
        <Avatar name={name} className="size-8 text-xs" />
        {title ?? <span className={NAME_CLASS}>{name}</span>}
      </span>
      <span
        title={vacancyLine}
        className="text-muted-foreground line-clamp-2 text-xs [overflow-wrap:anywhere]"
      >
        {vacancyLine}
      </span>
      {stateLine && (
        <span className="text-foreground block truncate text-xs">
          {stateLine}
        </span>
      )}
      <span className="text-muted-foreground flex items-center gap-2 text-xs">
        <Avatar
          name={card.owner.fullName}
          title={t('owner', { name: card.owner.fullName })}
          className="size-5 text-[10px]"
        />
        <span>{days > 0 ? t('inStageDays', { days }) : t('justNow')}</span>
      </span>
    </>
  );
}

export function BoardCardView({
  card,
  stageLabel,
  now,
  dragging,
  busy,
  onOpen,
}: {
  card: BoardCard;
  stageLabel: string;
  now: Date;
  dragging: boolean;
  busy: BoardActionKind | null;
  onOpen: OpenBoardAction;
}) {
  const t = useTranslations('candidates.board.card');
  const tState = useTranslations('applications.pipeline.status');
  const tActions = useTranslations('applications.pipeline.actions');
  const name = card.candidate.fullName ?? t('unnamed');
  const subState = subStateKey(card);
  const decisions = cardDecisions(card);
  const vacancy = t('vacancy', {
    number: formatBoardVacancyNumber(card.vacancy.number),
    title: card.vacancy.title,
  });
  const onKeyDown = (event: KeyboardEvent<HTMLAnchorElement>) => {
    const item = event.currentTarget.closest('li');
    if (
      item &&
      event.key.toLowerCase() === 'm' &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      event.preventDefault();
      openMenu(item);
    }
  };
  return (
    <li
      data-board-card={card.id}
      data-dragging={dragging || undefined}
      className={cn(
        'border-border bg-surface has-[[data-board-link]:hover]:bg-surface-muted relative z-0 flex min-h-24 flex-col rounded-xl border',
        dragging && 'opacity-50',
      )}
    >
      <span className="flex min-w-0 flex-1 flex-col gap-1.5 p-3">
        <BoardCardBody
          card={card}
          now={now}
          title={
            <Link
              prefetch={false}
              href={`/candidates/${card.candidate.id}?app=${card.id}`}
              data-board-link
              draggable={false}
              onKeyDown={onKeyDown}
              title={`${name}\n${vacancy}`}
              aria-label={t('link', {
                name,
                vacancy,
                stage: stageLabel,
                state: subState ? tState(subState) : stageLabel,
              })}
              className={cn(
                NAME_CLASS,
                'focus-visible:after:ring-ring outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2',
              )}
            >
              {name}
            </Link>
          }
        />
      </span>
      <span className="absolute top-2 right-2 z-10">
        <BoardCardMenu card={card} name={name} onOpen={onOpen} />
      </span>
      {decisions.length > 0 && (
        <span className="relative z-10 flex gap-2 px-3 pb-3">
          {decisions.includes('decline') && (
            <Button
              type="button"
              variant="destructive-soft"
              size="sm"
              className="flex-1 pointer-coarse:h-11"
              aria-disabled={busy !== null}
              onClick={() => onOpen({ kind: 'decline', card, ghost: false })}
            >
              {busy === 'decline' && spinner}
              {tActions('decline')}
            </Button>
          )}
          {decisions.includes('accept') && (
            <Button
              type="button"
              size="sm"
              className="flex-1 pointer-coarse:h-11"
              aria-disabled={busy !== null}
              onClick={() => onOpen({ kind: 'accept', card, ghost: false })}
            >
              {busy === 'accept' && spinner}
              {tActions('accept')}
            </Button>
          )}
        </span>
      )}
    </li>
  );
}
