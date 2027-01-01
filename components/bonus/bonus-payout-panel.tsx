'use client';
import { lazy, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { LazyDialog } from '@/components/vacancies/lazy-dialog';
import {
  payoutEligible,
  payoutTotal,
  PAYOUT_LIMIT,
  type PayoutPart,
} from '@/lib/bonus-payout-selection';
import { formatBonusMoney } from '@/lib/bonus-amount';
import { BonusPartsRows } from './bonus-parts-rows';
const createDialog = () =>
  lazy(() =>
    import('./bonus-payout-dialog').then((module) => ({
      default: module.BonusPayoutDialog,
    })),
  );
export function BonusPayoutPanel({
  items,
  userId,
  currentMonth,
  showRecipient,
}: {
  items: PayoutPart[];
  userId: string;
  currentMonth: string;
  showRecipient: boolean;
}) {
  const t = useTranslations('bonusParts.payout');
  const [Dialog, setDialogComponent] = useState(createDialog);
  const [ids, setIds] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<{
    kind: 'mark-paid' | 'undo-paid';
    parts: PayoutPart[];
  } | null>(null);
  const [changed, setChanged] = useState(false);
  const trigger = useRef<HTMLElement | null>(null);
  const toolbar = useRef<HTMLButtonElement>(null);
  const eligible = items.filter((part) =>
    payoutEligible(part, userId, 'EARNED'),
  );
  const selected = eligible.filter((part) => ids.has(part.id));
  const open = (
    kind: 'mark-paid' | 'undo-paid',
    parts: PayoutPart[],
    from: HTMLElement,
  ) => {
    trigger.current = from;
    setDialog({ kind, parts });
  };
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2 [&_button]:min-h-11">
        <Button
          ref={toolbar}
          variant="outline"
          onClick={() =>
            setIds(
              new Set(eligible.slice(0, PAYOUT_LIMIT).map((part) => part.id)),
            )
          }
        >
          {t('loaded')}
        </Button>
        <Button
          variant="outline"
          disabled={selected.length === 0}
          onClick={() => setIds(new Set())}
        >
          {t('clear')}
        </Button>
        <p role="status" className="text-sm tabular-nums">
          {t('summary', {
            count: selected.length,
            amount: formatBonusMoney(payoutTotal(selected)),
          })}
        </p>
        <Button
          disabled={selected.length === 0 || selected.length > PAYOUT_LIMIT}
          onClick={(event) => open('mark-paid', selected, event.currentTarget)}
        >
          {t('mark')}
        </Button>
        <p className="text-muted-foreground text-xs">
          {t('limit', { max: PAYOUT_LIMIT })}
        </p>
      </div>
      {changed && (
        <p role="status" className="mb-3 text-sm">
          {t('changed')}
        </p>
      )}
      <BonusPartsRows
        items={items}
        showRecipient={showRecipient}
        payout={{
          selected: new Set(selected.map((part) => part.id)),
          eligible: (part) => payoutEligible(part, userId, 'EARNED'),
          disabled: dialog !== null || selected.length >= PAYOUT_LIMIT,
          toggle: (part) => {
            setChanged(false);
            setIds((previous) => {
              const next = new Set(
                [...previous].filter((id) =>
                  eligible.some((part) => part.id === id),
                ),
              );
              if (next.has(part.id)) next.delete(part.id);
              else if (next.size < PAYOUT_LIMIT) next.add(part.id);
              return next;
            });
          },
          undo: (part, from) => open('undo-paid', [part], from),
          canUndo: (part) => payoutEligible(part, userId, 'PAID'),
        }}
      />
      {dialog && (
        <LazyDialog
          open
          failedMessage={t('error')}
          onFailed={() => {
            setDialogComponent(createDialog());
            setDialog(null);
          }}
        >
          <Dialog
            {...dialog}
            currentMonth={currentMonth}
            onClose={() => setDialog(null)}
            onSettled={(stale) => {
              setIds(new Set());
              setChanged(stale);
              setDialog(null);
            }}
            onFocus={(event) => {
              event.preventDefault();
              if (
                trigger.current?.isConnected &&
                !(
                  trigger.current instanceof HTMLButtonElement &&
                  trigger.current.disabled
                )
              )
                trigger.current.focus();
              else if (toolbar.current?.isConnected) toolbar.current.focus();
              else document.getElementById('parts-state')?.focus();
            }}
          />
        </LazyDialog>
      )}
    </>
  );
}
