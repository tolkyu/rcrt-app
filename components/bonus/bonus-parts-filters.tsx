'use client';
import { useTranslations } from 'next-intl';
import { BONUS_PART_STATES } from '@/lib/bonus-options';
import type { BonusPartFilters } from '@/lib/bonus-part-filters';
import type { BonusPartOptions } from '@/lib/schemas/bonus-parts';
import { FilterSelectField } from '@/components/ui/filter-select-field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
export function BonusPartsFilters({
  filters,
  options,
  ownOnly,
  onChange,
}: {
  filters: BonusPartFilters;
  options: BonusPartOptions | undefined;
  ownOnly: boolean;
  onChange: (key: string, value: string) => void;
}) {
  const t = useTranslations('bonusParts');
  const groups = [
    {
      key: 'positionId',
      value: filters.positionId,
      items:
        options?.positions.map(({ id, name }) => ({
          value: id,
          label: name,
        })) ?? [],
    },
    ...(!ownOnly
      ? [
          {
            key: 'verticalId',
            value: filters.verticalId,
            items:
              options?.verticals.map(({ id, name }) => ({
                value: id,
                label: name,
              })) ?? [],
          },
          {
            key: 'recipientId',
            value: filters.recipientId,
            items:
              options?.recruiters.map(({ id, fullName, isActive }) => ({
                value: id,
                label: isActive ? fullName : `${fullName} (${t('inactive')})`,
              })) ?? [],
          },
        ]
      : []),
  ];
  return (
    <section
      aria-label={t('filters')}
      className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
    >
      <FilterSelectField
        id="parts-state"
        label={t('state')}
        value={filters.state ?? 'all'}
        onChange={(value) => onChange('state', value === 'all' ? '' : value)}
        options={[
          { value: 'all', label: filters.payoutMonth ? t('all') : t('unpaid') },
          ...BONUS_PART_STATES.map((value) => ({
            value,
            label: t(`states.${value}`),
          })),
        ]}
      />
      {groups.map(({ key, value, items }) => (
        <FilterSelectField
          key={key}
          id={`parts-${key}`}
          label={t(
            key === 'positionId'
              ? 'positionId'
              : key === 'verticalId'
                ? 'verticalId'
                : 'recipientId',
          )}
          value={value ?? 'all'}
          onChange={(value) => onChange(key, value === 'all' ? '' : value)}
          options={[{ value: 'all', label: t('all') }, ...items]}
        />
      ))}
      <div className="flex flex-col gap-1">
        <Label htmlFor="parts-month">{t('payoutMonth')}</Label>
        <Input
          id="parts-month"
          type="month"
          min="0001-01"
          max="9999-12"
          value={filters.payoutMonth ?? ''}
          onChange={(event) => onChange('payoutMonth', event.target.value)}
        />
      </div>
      {!ownOnly && (
        <FilterSelectField
          id="parts-sort"
          label={t('sort')}
          value={filters.sort}
          onChange={(value) => onChange('sort', value)}
          options={[
            { value: 'date', label: t('dateSort') },
            { value: 'recipient', label: t('recipientSort') },
          ]}
        />
      )}
    </section>
  );
}
