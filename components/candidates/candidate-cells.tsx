import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { ProbationSummary } from '@/components/probation/probation-summary';
import { StageChip } from '@/components/ui/stage-chip';
import type { CandidateListItem } from '@/lib/schemas/candidate';
import { cn } from '@/lib/utils';

const NAME_CLASS =
  'text-foreground block font-semibold [overflow-wrap:anywhere]';
const NAME_LINK_CLASS = cn(
  NAME_CLASS,
  'outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring',
);

export function CandidateIdentity({
  item,
  href,
  chevron = false,
}: {
  item: CandidateListItem;
  href?: string;
  chevron?: boolean;
}) {
  const t = useTranslations('candidates.list');
  const role =
    item.currentTitle && item.currentCompany
      ? t('roleAtCompany', {
          title: item.currentTitle,
          company: item.currentCompany,
        })
      : (item.currentTitle ?? item.currentCompany);
  return (
    <div className="flex min-w-0 items-start gap-3">
      <Avatar name={item.fullName} className="size-10" />
      <div className="min-w-0">
        {href ? (
          <Link
            href={href}
            prefetch={false}
            data-slot="candidate-name"
            className={NAME_LINK_CLASS}
          >
            {item.fullName}
          </Link>
        ) : (
          <span data-slot="candidate-name" className={NAME_CLASS}>
            {item.fullName}
          </span>
        )}
        {role && (
          <p title={role} className="text-muted-foreground truncate text-xs">
            {role}
          </p>
        )}
      </div>
      {chevron && (
        <ChevronRight
          aria-hidden="true"
          className="text-muted-foreground ml-auto size-5 shrink-0 self-center"
        />
      )}
    </div>
  );
}

export function EmptyValue({ hidden }: { hidden: string }) {
  const t = useTranslations('candidates.list');
  return (
    <>
      <span aria-hidden="true">{t('emptyValue')}</span>
      <span className="sr-only">{hidden}</span>
    </>
  );
}

function PoolBadge({ label }: { label: string }) {
  return (
    <Badge size="sm" tone="neutral" outline dashed className="self-start">
      {label}
    </Badge>
  );
}

export function sameLabel(tag: string, label: string): boolean {
  return tag.trim().toLowerCase() === label.trim().toLowerCase();
}

export function ApplicationChips({
  item,
  cards = false,
  hidePoolBadge = false,
}: {
  item: CandidateListItem;
  cards?: boolean;
  hidePoolBadge?: boolean;
}) {
  const t = useTranslations('candidates');
  const pool = item.status === 'POOL';
  if (item.applications.length === 0) {
    if (pool)
      return hidePoolBadge ? null : <PoolBadge label={t('list.badge.pool')} />;
    return (
      <span
        className={cn('text-muted-foreground', cards ? 'text-xs' : 'text-sm')}
      >
        {t('list.noApplications')}
      </span>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {pool && !hidePoolBadge && <PoolBadge label={t('list.badge.pool')} />}
      <ul className="flex flex-col gap-2">
        {item.applications.map((application) => {
          const vacancy = t('list.applicationLine', {
            number: application.vacancy.number,
            title: application.vacancy.title,
          });
          return (
            <li key={application.id} className="flex min-w-0 flex-col gap-1">
              <StageChip
                stage={application.stage}
                label={t(`stages.${application.stage}`)}
                className="self-start"
                title={
                  application.stage === 'PROBATION_FAILED'
                    ? t('stageTitles.PROBATION_FAILED')
                    : undefined
                }
              />
              <span
                title={vacancy}
                className="text-foreground block truncate text-xs"
              >
                {vacancy}
              </span>
              {application.probation && (
                <ProbationSummary
                  progress={application.probation}
                  dayText={t('card.probation', {
                    day: application.probation.day,
                    length: application.probation.length,
                  })}
                />
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const META_SEPARATOR = '·';

export function CandidateMeta({ item }: { item: CandidateListItem }) {
  const t = useTranslations('candidates.list');
  const date = new Date(item.lastActivityAt);
  return (
    <p className="text-muted-foreground flex flex-wrap items-baseline gap-x-1.5 text-xs">
      <span>
        <span className="sr-only">{t('ownerLine')} </span>
        <OwnerName owner={item.owner} />
      </span>
      {item.sourceChannel && (
        <>
          <span aria-hidden="true">{META_SEPARATOR}</span>
          <span>
            <span className="sr-only">{t('sourceLine')} </span>
            <SourceName item={item} />
          </span>
        </>
      )}
      <span aria-hidden="true">{META_SEPARATOR}</span>
      <span className="tabular-nums">
        <span className="sr-only">{t('lastActivityLabel')} </span>
        {t('date', { at: date })}
      </span>
    </p>
  );
}

export function OwnerName({ owner }: { owner: CandidateListItem['owner'] }) {
  const t = useTranslations('candidates.list');
  return (
    <span className="[overflow-wrap:anywhere]">
      {owner.fullName}
      {!owner.isActive && (
        <span className="text-muted-foreground"> {t('inactive')}</span>
      )}
    </span>
  );
}

export function SourceName({ item }: { item: CandidateListItem }) {
  const t = useTranslations('candidates');
  return item.sourceChannel ? (
    <>{t(`sources.${item.sourceChannel}`)}</>
  ) : (
    <EmptyValue hidden={t('list.noSource')} />
  );
}

export function TagList({
  tags,
  max = 3,
}: {
  tags: readonly string[];
  max?: number;
}) {
  const t = useTranslations('candidates.list');
  if (tags.length === 0) return <EmptyValue hidden={t('noTags')} />;
  const rest = tags.slice(max);
  return (
    <ul className="flex flex-nowrap items-center gap-1">
      {tags.slice(0, max).map((tag, index) => (
        <li key={`${index}:${tag}`} className="min-w-0 shrink">
          <Badge size="sm" truncate className="max-w-full">
            {tag}
          </Badge>
        </li>
      ))}
      {rest.length > 0 && (
        <li className="text-muted-foreground shrink-0 text-xs tabular-nums">
          <span aria-hidden="true" title={rest.join(', ')}>
            {t('moreTags', { count: rest.length })}
          </span>
          <span className="sr-only">{rest.join(', ')}</span>
        </li>
      )}
    </ul>
  );
}
