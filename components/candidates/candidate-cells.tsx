import { useTranslations } from 'next-intl';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { StageChip } from '@/components/ui/stage-chip';
import type { CandidateListItem } from '@/lib/schemas/candidate';

const MAX_TAGS_SHOWN = 3;

function CandidateAvatar({ name }: { name: string }) {
  return <Avatar name={name} className="size-10" />;
}

/** The pool badge only appears when the API sends `status`; a partial-scope reader gets no status at all (ADR-021 B-2). */
export function CandidateIdentity({ item }: { item: CandidateListItem }) {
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
      <CandidateAvatar name={item.fullName} />
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span
            data-slot="candidate-name"
            className="text-foreground font-semibold [overflow-wrap:anywhere]"
          >
            {item.fullName}
          </span>
          {item.status === 'POOL' && (
            <Badge size="sm" tone="neutral" outline dashed>
              {t('badge.pool')}
            </Badge>
          )}
        </div>
        {role && (
          <p className="text-muted-foreground text-xs [overflow-wrap:anywhere]">
            {role}
          </p>
        )}
      </div>
    </div>
  );
}

function EmptyValue({ hidden }: { hidden: string }) {
  const t = useTranslations('candidates.list');
  return (
    <>
      <span aria-hidden="true">{t('emptyValue')}</span>
      <span className="sr-only">{hidden}</span>
    </>
  );
}

export function ApplicationChips({ item }: { item: CandidateListItem }) {
  const t = useTranslations('candidates');
  if (item.applications.length === 0)
    return (
      <span className="text-muted-foreground text-sm">
        <EmptyValue hidden={t('list.noApplications')} />
      </span>
    );
  return (
    <ul className="flex flex-col gap-2">
      {item.applications.map((application) => (
        <li key={application.id} className="flex flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <StageChip
              stage={application.stage}
              label={t(`stages.${application.stage}`)}
              title={
                application.stage === 'PROBATION_FAILED'
                  ? t('stageTitles.PROBATION_FAILED')
                  : undefined
              }
            />
            <span className="text-foreground text-xs [overflow-wrap:anywhere]">
              {t('list.applicationLine', {
                number: application.vacancy.number,
                title: application.vacancy.title,
              })}
            </span>
          </div>
          {application.probation && (
            <span className="text-muted-foreground text-xs">
              {t('list.probation', { count: application.probation.daysLeft })}
            </span>
          )}
        </li>
      ))}
    </ul>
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

export function TagList({ tags }: { tags: readonly string[] }) {
  const t = useTranslations('candidates.list');
  if (tags.length === 0) return <EmptyValue hidden={t('noTags')} />;
  const rest = tags.slice(MAX_TAGS_SHOWN);
  return (
    <ul className="flex flex-wrap items-center gap-1">
      {tags.slice(0, MAX_TAGS_SHOWN).map((tag, index) => (
        <li key={`${index}:${tag}`}>
          <Badge size="sm" truncate>
            {tag}
          </Badge>
        </li>
      ))}
      {rest.length > 0 && (
        <li className="text-muted-foreground text-xs">
          <span aria-hidden="true" title={rest.join(', ')}>
            {t('moreTags', { count: rest.length })}
          </span>
          <span className="sr-only">{rest.join(', ')}</span>
        </li>
      )}
    </ul>
  );
}
