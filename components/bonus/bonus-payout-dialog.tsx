'use client';
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { MfaRequiredAlert } from '@/components/states/mfa-required-alert';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiError } from '@/lib/api-client';
import { formatBonusMoney } from '@/lib/bonus-amount';
import {
  payoutMonths,
  payoutTotal,
  type PayoutPart,
} from '@/lib/bonus-payout-selection';
import { queryKeys } from '@/lib/query-keys';
import {
  requestBonusPayout,
  type PayoutCommand,
} from '@/lib/queries/bonus-payout';
export function BonusPayoutDialog({
  parts,
  kind,
  currentMonth,
  onClose,
  onSettled,
  onFocus,
}: {
  parts: readonly PayoutPart[];
  kind: PayoutCommand['kind'];
  currentMonth: string;
  onClose: () => void;
  onSettled: (changed: boolean) => void;
  onFocus: (event: Event) => void;
}) {
  const t = useTranslations('bonusParts.payout');
  const client = useQueryClient();
  const range = payoutMonths(parts, currentMonth);
  const [month, setMonth] = useState(range.initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mfa, setMfa] = useState(false);
  const lock = useRef(false);
  const receipt = useRef<{ body: string; key: string } | null>(null);
  const refresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: queryKeys.bonusAll() }),
      client.invalidateQueries({ queryKey: queryKeys.candidateAll() }),
    ]);
  const submit = async (reason: string) => {
    if (lock.current || mfa) return;
    lock.current = true;
    setPending(true);
    setError(null);
    const command: PayoutCommand =
      kind === 'mark-paid'
        ? {
            kind,
            body: { partIds: parts.map((part) => part.id), payoutMonth: month },
          }
        : { kind, body: { partIds: parts.map((part) => part.id), reason } };
    const body = JSON.stringify(command);
    if (receipt.current?.body !== body)
      receipt.current = { body, key: crypto.randomUUID() };
    try {
      await requestBonusPayout(command, receipt.current.key);
      await refresh();
      onSettled(false);
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === 'MFA_REQUIRED')
        setMfa(true);
      else if (
        failure instanceof ApiError &&
        [403, 404, 409].includes(failure.status)
      ) {
        await refresh();
        onSettled(true);
      } else setError(t('error'));
    } finally {
      lock.current = false;
      setPending(false);
    }
  };
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open && !lock.current) onClose();
      }}
      title={t(kind === 'mark-paid' ? 'mark' : 'undo')}
      description={t('summary', {
        count: parts.length,
        amount: formatBonusMoney(payoutTotal(parts)),
      })}
      confirmLabel={t('confirm')}
      pending={pending}
      confirmBlocked={
        mfa ||
        (kind === 'mark-paid' &&
          (!/^\d{4}-\d{2}$/.test(month) ||
            month < range.min ||
            month > range.max))
      }
      error={error}
      reason={
        kind === 'undo-paid'
          ? { label: t('reason'), maxLength: 500 }
          : undefined
      }
      onConfirm={(reason) => {
        submit(reason).catch(() => setError(t('error')));
      }}
      onCloseAutoFocus={onFocus}
    >
      {kind === 'mark-paid' && (
        <div className="space-y-1">
          <Label htmlFor="payout-month">{t('month')}</Label>
          <Input
            id="payout-month"
            type="month"
            value={month}
            min={range.min}
            max={range.max}
            disabled={pending || mfa}
            onChange={(event) => setMonth(event.target.value)}
          />
          <p className="text-muted-foreground text-sm">
            {t('range', { min: range.min, max: range.max })}
          </p>
        </div>
      )}
      {mfa && (
        <MfaRequiredAlert message={t('mfa')} next="/statistics/bonuses" />
      )}
    </ConfirmDialog>
  );
}
