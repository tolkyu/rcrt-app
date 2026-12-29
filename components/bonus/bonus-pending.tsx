'use client';

import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { PendingBonusChange } from '@/lib/schemas/bonus';
import { useBonusTerms } from './use-bonus-terms';

export function BonusPending({
  pending,
  name,
  showReason = false,
  focusKey,
  onWithdraw,
}: {
  pending: PendingBonusChange;
  name: string;
  showReason?: boolean;
  focusKey: string;
  onWithdraw: (trigger: HTMLElement) => void;
}) {
  const t = useTranslations('bonus.request');
  const tActions = useTranslations('settings.polygraphPlaces');
  const { proposed } = useBonusTerms();
  return (
    <div className="flex flex-col items-start gap-1.5">
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <Badge tone="warning">{t('status.PENDING')}</Badge>
        <span className="tabular-nums">{proposed(pending)}</span>
      </p>
      {showReason && (
        <p className="text-muted-foreground text-sm [overflow-wrap:anywhere] whitespace-pre-line">
          {pending.reason}
        </p>
      )}
      {pending.own && (
        <Button
          variant="outline"
          size="sm"
          className="h-11 md:h-8"
          aria-label={tActions('actionLabel', {
            action: t('withdraw'),
            name,
          })}
          data-focus-key={focusKey}
          onClick={(event) => onWithdraw(event.currentTarget)}
        >
          {t('withdraw')}
        </Button>
      )}
    </div>
  );
}
