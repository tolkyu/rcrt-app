'use client';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import type { PayoutPart } from '@/lib/bonus-payout-selection';
export interface PayoutControls {
  selected: ReadonlySet<string>;
  eligible: (part: PayoutPart) => boolean;
  disabled: boolean;
  toggle: (part: PayoutPart) => void;
  canUndo: (part: PayoutPart) => boolean;
  undo: (part: PayoutPart, from: HTMLElement) => void;
}
import { useTranslations } from 'next-intl';
import type { BonusPartList } from '@/lib/schemas/bonus-parts';
import { formatBonusMoney } from '@/lib/bonus-amount';
const dateFormat = new Intl.DateTimeFormat('uk-UA', {
  timeZone: 'Europe/Kyiv',
});
export function BonusPartsRows({
  items,
  showRecipient,
  payout,
}: {
  items: BonusPartList['items'];
  showRecipient: boolean;
  payout?: PayoutControls;
}) {
  const t = useTranslations('bonusParts');
  const headings = [
    'candidate',
    'vacancy',
    'part',
    'amount',
    'state',
    'date',
    'payoutMonth',
  ] as const;
  const candidateLabel = (item: BonusPartList['items'][number]) =>
    `${item.candidate.fullName ?? t('deleted')} · ${item.candidate.number}`;
  const values = (item: BonusPartList['items'][number]) => [
    item.link ? (
      <Link
        key="candidate"
        className="text-primary underline underline-offset-4"
        href={`/candidates/${item.link.candidateId}?app=${item.link.applicationId}`}
      >
        {candidateLabel(item)}
      </Link>
    ) : (
      <span key="candidate">{candidateLabel(item)}</span>
    ),
    <span key="vacancy">
      {item.vacancyTitle}
      {item.positionName && (
        <span className="text-muted-foreground block">{item.positionName}</span>
      )}
    </span>,
    `${t(`kinds.${item.kind}`)} · ${item.share}%`,
    formatBonusMoney(item.amountMinor),
    t(`states.${item.state}`),
    dateFormat.format(
      new Date(`${item.earnedOn ?? item.expectedOn}T12:00:00Z`),
    ),
    item.payoutMonth ?? t('noMonth'),
  ];
  const control = (item: PayoutPart) =>
    payout?.eligible(item) ? (
      <label className="inline-flex min-h-11 min-w-11 items-center justify-center">
        <input
          type="checkbox"
          className="size-5"
          aria-label={t('payout.select', {
            number: item.candidate.number,
            part: t(`kinds.${item.kind}`),
          })}
          checked={payout.selected.has(item.id)}
          disabled={payout.disabled && !payout.selected.has(item.id)}
          onChange={() => payout.toggle(item)}
        />
      </label>
    ) : payout?.canUndo(item) ? (
      <Button
        variant="outline"
        onClick={(event) => payout.undo(item, event.currentTarget)}
      >
        {t('payout.undo')}
      </Button>
    ) : null;
  const recipient = (item: BonusPartList['items'][number]) =>
    `${item.recruiter.fullName}${item.recruiter.isActive ? '' : ` (${t('inactive')})`}`;
  return (
    <>
      <div className="hidden overflow-x-auto rounded-xl border sm:block">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">{t('tab')}</caption>
          <thead className="bg-muted">
            <tr>
              {payout && (
                <th scope="col" className="p-3">
                  {t('payout.actions')}
                </th>
              )}
              {showRecipient && (
                <th scope="col" className="p-3">
                  {t('recipient')}
                </th>
              )}
              {headings.map((key) => (
                <th key={key} scope="col" className="p-3">
                  {t(key)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id} className="border-t">
                {payout && <td className="p-3">{control(item)}</td>}
                {showRecipient && <td className="p-3">{recipient(item)}</td>}
                {values(item).map((value, index) => (
                  <td
                    key={headings[index]}
                    className="p-3 align-top tabular-nums"
                  >
                    {value}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="space-y-3 sm:hidden">
        {items.map((item) => (
          <li key={item.id} className="bg-surface rounded-xl border p-4">
            {payout && <div className="mb-3">{control(item)}</div>}
            {showRecipient && (
              <h2 className="mb-3 font-semibold">{recipient(item)}</h2>
            )}
            <dl className="space-y-3">
              {values(item).map((value, index) => (
                <div
                  key={headings[index]}
                  className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] gap-3"
                >
                  <dt className="text-muted-foreground text-sm">
                    {t(headings[index]!)}
                  </dt>
                  <dd className="min-w-0 text-sm break-words tabular-nums">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}
