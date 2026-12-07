import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import {
  mailtoHref,
  safeWebUrl,
  telegramHref,
  telHref,
} from '@/lib/candidate-card-view';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
import { TagList } from './candidate-cells';

function SafeValue({
  value,
  href,
  external = false,
}: {
  value: string | null;
  href: string | null;
  external?: boolean;
}) {
  const t = useTranslations('candidates.card');
  if (!value) return <span>{t('emptyValue')}</span>;
  return href ? (
    <a
      href={href}
      target={external ? '_blank' : undefined}
      rel={external ? 'noopener noreferrer' : undefined}
      className="text-link focus-visible:ring-ring inline-flex min-h-11 max-w-full min-w-11 touch-manipulation items-center rounded-sm [overflow-wrap:anywhere] underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
    >
      {value}
    </a>
  ) : (
    <span className="[overflow-wrap:anywhere]">{value}</span>
  );
}

export function CandidateCardProfile({ card }: { card: CandidateCard }) {
  const t = useTranslations('candidates');
  const fields = [
    { label: t('history.fields.currentTitle'), value: card.currentTitle },
    { label: t('history.fields.currentCompany'), value: card.currentCompany },
    { label: t('history.fields.location'), value: card.location },
  ];
  const contacts = card.contacts && [
    {
      label: t('history.fields.email'),
      value: card.contacts.email,
      href: card.contacts.email ? mailtoHref(card.contacts.email) : null,
      external: false,
    },
    {
      label: t('history.fields.phone'),
      value: card.contacts.phone,
      href: card.contacts.phone ? telHref(card.contacts.phone) : null,
      external: false,
    },
    {
      label: t('history.fields.telegram'),
      value: card.contacts.telegram,
      href: card.contacts.telegram
        ? telegramHref(card.contacts.telegram)
        : null,
      external: true,
    },
  ];
  return (
    <section className="min-w-0 space-y-6">
      <h2 className="text-foreground text-lg font-semibold">
        {t('card.tabs.profile')}
      </h2>
      <dl className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
        {fields.map(({ label, value }) => (
          <div key={label} className="min-w-0 space-y-1">
            <dt className="text-muted-foreground text-sm">{label}</dt>
            <dd className="text-foreground text-sm [overflow-wrap:anywhere]">
              {value || t('card.emptyValue')}
            </dd>
          </div>
        ))}
      </dl>
      {contacts && (
        <section className="space-y-2">
          <h3 className="text-foreground font-medium">{t('card.contacts')}</h3>
          <dl className="grid min-w-0 grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2">
            {contacts.map(({ label, value, href, external }) => (
              <div key={label} className="min-w-0">
                <dt className="text-muted-foreground text-sm">{label}</dt>
                <dd className="min-w-0 text-sm">
                  <SafeValue value={value} href={href} external={external} />
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {card.portfolioUrls.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-foreground font-medium">{t('card.portfolio')}</h3>
          <ul className="space-y-1">
            {card.portfolioUrls.map((url, index) => (
              <li key={`${index}:${url}`} className="min-w-0 text-sm">
                <SafeValue value={url} href={safeWebUrl(url)} external />
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="space-y-2">
        <h3 className="text-foreground font-medium">{t('card.tags')}</h3>
        {card.tags.length === 0 ? (
          <TagList tags={card.tags} />
        ) : (
          <ul className="flex min-w-0 flex-wrap gap-2">
            {card.tags.map((tag, index) => (
              <li key={`${index}:${tag}`} className="max-w-full min-w-0">
                <Badge className="h-auto min-h-6 max-w-full py-1 [overflow-wrap:anywhere] whitespace-normal">
                  {tag}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}
