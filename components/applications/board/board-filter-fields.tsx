'use client';

import { useTranslations } from 'next-intl';
import { useMemo, useRef } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { Combobox, type ComboboxOption } from '@/components/ui/combobox';
import { FilterSelectField } from '@/components/ui/filter-select-field';
import { Label } from '@/components/ui/label';
import { searchBoardVacancies } from '@/lib/queries/application-board';
import { cn } from '@/lib/utils';

export interface VacancyChoice {
  readonly id: string;
  readonly label: string;
}

export function VerticalField({
  id,
  verticals,
  value,
  onChange,
  className,
}: {
  id: string;
  verticals: readonly { readonly id: string; readonly name: string }[];
  value: string;
  onChange: (id: string) => void;
  className?: string;
}) {
  const t = useTranslations('candidates.board');
  const only = verticals.length === 1 ? verticals[0] : undefined;
  if (only)
    return (
      <div className={cn('flex min-w-0 flex-col gap-1', className)}>
        <span className="text-xs font-medium">{t('vertical')}</span>
        <p
          data-board-vertical
          title={only.name}
          className="flex h-10 items-center text-base max-md:h-11 pointer-coarse:h-11 md:pointer-fine:text-sm"
        >
          <span className="truncate">{only.name}</span>
        </p>
      </div>
    );
  return (
    <FilterSelectField
      id={id}
      label={t('vertical')}
      className={className}
      value={value}
      onChange={onChange}
      options={verticals.map((vertical) => ({
        value: vertical.id,
        label: vertical.name,
      }))}
    />
  );
}

export function VacancyField({
  id,
  verticalId,
  value,
  onChange,
  className,
}: {
  id: string;
  verticalId: string;
  value: VacancyChoice | null;
  onChange: (choice: VacancyChoice | null) => void;
  className?: string;
}) {
  const t = useTranslations('candidates.board');
  const seen = useRef(new Map<string, string>());
  const search = useMemo(
    () =>
      async (query: string, signal: AbortSignal): Promise<ComboboxOption[]> => {
        const found = await searchBoardVacancies(verticalId, query, signal);
        for (const item of found) seen.current.set(item.id, item.label);
        return found.map((item) => ({ value: item.id, label: item.label }));
      },
    [verticalId],
  );
  return (
    <div className={cn('flex min-w-0 flex-col gap-1', className)}>
      <Label htmlFor={id} className="text-xs">
        {t('vacancy')}
      </Label>
      <Combobox
        key={verticalId}
        id={id}
        clearable
        value={value?.id ?? ''}
        placeholder={t('vacancySearch')}
        onSearch={search}
        {...(value
          ? { selectedOption: { value: value.id, label: value.label } }
          : {})}
        onValueChange={(next) =>
          onChange(
            next
              ? {
                  id: next,
                  label: seen.current.get(next) ?? value?.label ?? '',
                }
              : null,
          )
        }
      />
    </div>
  );
}

export function MineField({
  id,
  checked,
  onChange,
  className,
}: {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  className?: string;
}) {
  const t = useTranslations('candidates.board');
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <Checkbox
        id={id}
        checked={checked}
        onCheckedChange={onChange}
        aria-labelledby={`${id}-label`}
      />
      <Label id={`${id}-label`} htmlFor={id} className="text-sm">
        {t('mine')}
      </Label>
    </div>
  );
}
