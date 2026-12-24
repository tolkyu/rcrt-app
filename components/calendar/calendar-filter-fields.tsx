'use client';

import { useTranslations } from 'next-intl';
import { FilterSelectField } from '@/components/ui/filter-select-field';
import { INTERVIEW_KINDS } from '@/lib/interview-options';
import type { CalendarFilters, Option } from './calendar-model';

const ALL = 'all';

export function CalendarFilterFields({
  idPrefix,
  filters,
  verticals,
  participants,
  onChange,
  className,
}: {
  idPrefix: string;
  filters: CalendarFilters;
  verticals: readonly Option[];
  participants: readonly Option[];
  onChange: (patch: CalendarFilters) => void;
  className?: string;
}) {
  const t = useTranslations('calendar');
  const options = (all: string, items: readonly Option[]) => [
    { value: ALL, label: all },
    ...items.map((item) => ({ value: item.id, label: item.name })),
  ];
  const chosen = (value: string) => (value === ALL ? undefined : value);
  return (
    <>
      <FilterSelectField
        id={`${idPrefix}-type`}
        label={t('type')}
        value={filters.type ?? ALL}
        onChange={(value) =>
          onChange({ type: INTERVIEW_KINDS.find((kind) => kind === value) })
        }
        options={options(
          t('allTypes'),
          INTERVIEW_KINDS.map((kind) => ({
            id: kind,
            name: t(`kind.${kind}`),
          })),
        )}
        className={className}
      />
      {verticals.length > 1 && (
        <FilterSelectField
          id={`${idPrefix}-vertical`}
          label={t('vertical')}
          value={filters.vertical ?? ALL}
          onChange={(value) => onChange({ vertical: chosen(value) })}
          options={options(t('allVerticals'), verticals)}
          className={className}
        />
      )}
      <FilterSelectField
        id={`${idPrefix}-participant`}
        label={t('participant')}
        value={filters.participant ?? ALL}
        onChange={(value) => onChange({ participant: chosen(value) })}
        options={options(t('allParticipants'), participants)}
        className={className}
      />
    </>
  );
}
