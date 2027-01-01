'use client';
import { useId } from 'react';
import { useTranslations } from 'next-intl';
import { formatBonusMoney } from '@/lib/bonus-amount';
import type { ApplicationBonus } from '@/lib/schemas/bonus-parts';
import { isoDay } from './bonus-day';
const dateFormat = new Intl.DateTimeFormat('uk-UA', {
  timeZone: 'Europe/Kyiv',
});
export function ApplicationBonusContent({
  bonus,
}: {
  bonus: ApplicationBonus;
}) {
  const t = useTranslations('candidates.bonus');
  const heading = useId();
  if (!bonus.terms && bonus.parts.length === 0) return null;
  const inactive = ` (${t('inactive')})`;
  const amount = (minor: string) =>
    `${formatBonusMoney(minor)} ${t('currency')}`;
  return (
    <section
      aria-labelledby={heading}
      className="bg-surface rounded-xl border p-4"
    >
      <h2 id={heading} className="text-base font-semibold">
        {t('title')}
      </h2>
      {bonus.terms && (
        <div className="mt-3">
          <p className="text-muted-foreground text-xs">{t('fixed')}</p>
          <p className="font-semibold tabular-nums">
            {amount(bonus.terms.amountMinor)}
          </p>
          <p className="text-muted-foreground text-sm">
            {t(`scheme.${bonus.terms.scheme}`)}
          </p>
        </div>
      )}
      {bonus.parts.length > 0 && (
        <ul className="mt-4 space-y-3">
          {bonus.parts.map((part) => (
            <li key={part.id} className="border-border border-t pt-3 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <p className="font-medium">{t(`part.${part.kind}`)}</p>
                <p className="font-semibold tabular-nums">
                  {amount(part.amountMinor)}
                </p>
              </div>
              <p className="text-muted-foreground mt-1">
                {t(`state.${part.state}`)}
              </p>
              <dl className="mt-2 space-y-1">
                <div className="flex flex-wrap gap-x-2">
                  <dt className="text-muted-foreground">
                    {t(part.earnedOn ? 'earned' : 'expected')}
                  </dt>
                  <dd className="tabular-nums">
                    {dateFormat.format(
                      isoDay(part.earnedOn ?? part.expectedOn),
                    )}
                  </dd>
                </div>
                <div className="flex flex-wrap gap-x-2">
                  <dt className="text-muted-foreground">{t('recipient')}</dt>
                  <dd>
                    {part.recruiter.fullName}
                    {!part.recruiter.isActive && (
                      <span className="text-muted-foreground">{inactive}</span>
                    )}
                  </dd>
                </div>
                {part.payoutMonth && (
                  <div className="flex flex-wrap gap-x-2">
                    <dt className="text-muted-foreground">{t('paid')}</dt>
                    <dd>{part.payoutMonth}</dd>
                  </div>
                )}
              </dl>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
