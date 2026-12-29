'use client';

import { Pencil } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { GroupTitle } from '@/components/positions/position-rows';
import { PositionStatusChip } from '@/components/positions/position-status-chip';
import { Button } from '@/components/ui/button';
import { formatBonusDollars } from '@/lib/bonus-amount';
import type { PositionGroup } from '@/lib/position-list';
import type { BonusPositionList } from '@/lib/schemas/bonus';

export type BonusPosition = BonusPositionList['items'][number];

interface ListProps {
  readonly groups: readonly PositionGroup<BonusPosition>[];
  readonly grouped: boolean;
  readonly onEdit: ((position: BonusPosition) => void) | null;
}

export function BonusValue({
  position,
}: {
  position: Pick<BonusPosition, 'amountMinor' | 'scheme'>;
}) {
  const t = useTranslations('bonus');
  if (position.amountMinor === null || position.scheme === null)
    return t('none');
  return t('value', {
    amount: formatBonusDollars(position.amountMinor),
    scheme: t(`schemeShort.${position.scheme}`),
  });
}

function EditButton({
  position,
  onEdit,
  card,
}: {
  position: BonusPosition;
  onEdit: (position: BonusPosition) => void;
  card: boolean;
}) {
  const t = useTranslations('settings.polygraphPlaces');
  return (
    <Button
      variant={card ? 'outline' : 'ghost'}
      size="sm"
      className={card ? 'mt-3 min-h-11 w-full' : 'h-8 pointer-coarse:min-w-11'}
      aria-label={t('actionLabel', {
        action: t('edit'),
        name: position.name,
      })}
      data-focus-key={`edit:${position.id}`}
      onClick={() => onEdit(position)}
    >
      <Pencil aria-hidden="true" />
      {t('edit')}
    </Button>
  );
}

export function BonusTable({ groups, grouped, onEdit }: ListProps) {
  const t = useTranslations('bonus.columns');
  const tPositions = useTranslations('positions.columns');
  const columns = onEdit ? 3 : 2;
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-border text-muted-foreground border-b text-left text-xs">
          <th scope="col" className="px-4 py-3 font-medium">
            {t('position')}
          </th>
          <th scope="col" className="px-4 py-3 font-medium">
            {t('bonus')}
          </th>
          {onEdit && (
            <th scope="col" className="px-4 py-3 text-right font-medium">
              <span className="sr-only">{tPositions('actions')}</span>
            </th>
          )}
        </tr>
      </thead>
      {groups.map((group) => (
        <tbody key={group.vertical.id}>
          {grouped && (
            <tr className="border-border bg-surface-muted border-b">
              <td colSpan={columns} className="px-4 py-2">
                <GroupTitle group={group} />
              </td>
            </tr>
          )}
          {group.items.map((position) => (
            <tr
              key={position.id}
              className="border-border h-12 border-b last:border-0"
            >
              <th
                scope="row"
                className="text-foreground px-4 py-2 text-left font-semibold [overflow-wrap:anywhere]"
              >
                <span className="mr-2">{position.name}</span>
                {!position.isActive && <PositionStatusChip active={false} />}
              </th>
              <td className="text-muted-foreground px-4 py-2 tabular-nums">
                <BonusValue position={position} />
              </td>
              {onEdit && (
                <td className="px-4 py-2 text-right">
                  <EditButton
                    position={position}
                    onEdit={onEdit}
                    card={false}
                  />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  );
}

export function BonusCards({ groups, grouped, onEdit }: ListProps) {
  return (
    <div className="flex flex-col gap-3">
      {groups.map((group) => (
        <div key={group.vertical.id} className="flex flex-col gap-2">
          {grouped && (
            <GroupTitle
              group={group}
              className="bg-background py-2 [overflow-wrap:anywhere]"
            />
          )}
          <ul className="flex flex-col gap-2">
            {group.items.map((position) => (
              <li
                key={position.id}
                className="border-border bg-surface rounded-xl border p-4"
              >
                <p className="text-foreground text-base font-semibold [overflow-wrap:anywhere]">
                  {position.name}
                </p>
                {!position.isActive && (
                  <div className="mt-2">
                    <PositionStatusChip active={false} />
                  </div>
                )}
                <p className="text-muted-foreground mt-2 text-sm tabular-nums">
                  <BonusValue position={position} />
                </p>
                {onEdit && (
                  <EditButton position={position} onEdit={onEdit} card />
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
