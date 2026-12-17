import { ExternalLink } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { safeWebUrl } from '@/lib/candidate-card-view';
import { DATE_ONLY } from '@/lib/format';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
import { cn } from '@/lib/utils';

const PHONE_TITLE_WORD_MAX = 14;

const needsFullPhoneWidth = (name: string) =>
  name.split(/[\s-]+/).some((word) => word.length > PHONE_TITLE_WORD_MAX);

export function CandidateCardHeader({
  card,
  actions,
  photo,
}: {
  card: CandidateCard;
  actions?: ReactNode;
  photo?: ReactNode;
}) {
  const t = useTranslations('candidates');
  const format = useFormatter();
  const role =
    card.currentTitle && card.currentCompany
      ? t('list.roleAtCompany', {
          title: card.currentTitle,
          company: card.currentCompany,
        })
      : (card.currentTitle ?? card.currentCompany);
  const linkedin = card.linkedinUrl ? safeWebUrl(card.linkedinUrl) : null;
  const wideTitle = needsFullPhoneWidth(card.fullName);
  return (
    <header className="grid w-full min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-4 gap-y-3 md:grid-cols-[auto_minmax(0,1fr)_auto_auto] xl:grid-cols-[auto_minmax(16rem,1fr)_minmax(0,auto)_auto]">
      {photo ?? (
        <Avatar name={card.fullName} className="size-16 text-xl sm:size-20" />
      )}
      <div
        className={cn(
          'min-w-0 space-y-3',
          wideTitle && 'max-sm:col-span-3 max-sm:row-start-2',
        )}
      >
        <div className="space-y-1">
          <h1
            tabIndex={-1}
            className="text-foreground text-2xl font-semibold tracking-tight [overflow-wrap:anywhere] outline-none sm:text-3xl"
          >
            {card.fullName}
          </h1>
          {role && (
            <p className="text-muted-foreground [overflow-wrap:anywhere]">
              {role}
            </p>
          )}
        </div>
        {(card.status || card.formerEmployee === true) && (
          <div className="flex flex-wrap items-center gap-2">
            {card.status === 'ACTIVE' && (
              <Badge tone="success">{t('card.status.active')}</Badge>
            )}
            {card.status === 'POOL' && (
              <Badge outline dashed>
                {t('card.status.pool')}
              </Badge>
            )}
            {card.formerEmployee === true && (
              <Badge outline>{t('card.formerEmployee')}</Badge>
            )}
            {card.formerEmployee === true && card.formerEmployeeLeftOn && (
              <span className="text-muted-foreground text-sm tabular-nums">
                {t('card.leftOn', {
                  date: format.dateTime(
                    new Date(card.formerEmployeeLeftOn),
                    DATE_ONLY,
                  ),
                })}
              </span>
            )}
          </div>
        )}
      </div>
      {actions && (
        <div
          className={cn(
            'col-span-3 col-start-1 row-start-2 flex flex-wrap gap-2 md:col-span-3 md:col-start-2 xl:col-span-1 xl:col-start-3 xl:row-start-1 xl:justify-end',
            wideTitle && 'max-sm:row-start-3',
          )}
        >
          {actions}
        </div>
      )}
      {linkedin && (
        <a
          href={linkedin}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t('card.linkedin')}
          className="border-input text-link hover:bg-accent focus-visible:ring-ring col-start-3 row-start-1 inline-flex size-11 shrink-0 touch-manipulation items-center justify-center rounded-lg border focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none md:col-start-4"
        >
          <ExternalLink aria-hidden="true" className="size-5" />
        </a>
      )}
    </header>
  );
}
