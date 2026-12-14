import { ExternalLink } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { safeWebUrl } from '@/lib/candidate-card-view';
import type { CandidateCard } from '@/lib/schemas/candidate-card';

export function CandidateCardHeader({
  card,
  actions,
}: {
  card: CandidateCard;
  actions?: ReactNode;
}) {
  const t = useTranslations('candidates');
  const role =
    card.currentTitle && card.currentCompany
      ? t('list.roleAtCompany', {
          title: card.currentTitle,
          company: card.currentCompany,
        })
      : (card.currentTitle ?? card.currentCompany);
  const linkedin = card.linkedinUrl ? safeWebUrl(card.linkedinUrl) : null;
  return (
    <header className="flex w-full min-w-0 items-start gap-4">
      <Avatar name={card.fullName} className="size-16 text-xl sm:size-20" />
      <div className="min-w-0 flex-1 space-y-3">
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
          </div>
        )}
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {linkedin && (
        <a
          href={linkedin}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t('card.linkedin')}
          className="border-input text-link hover:bg-accent focus-visible:ring-ring inline-flex size-11 shrink-0 touch-manipulation items-center justify-center rounded-lg border focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          <ExternalLink aria-hidden="true" className="size-5" />
        </a>
      )}
    </header>
  );
}
