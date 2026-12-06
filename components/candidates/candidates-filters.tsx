'use client';

import { Search } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { FilterBar } from '@/components/ui/filter-bar';
import { FilterSelectField } from '@/components/ui/filter-select-field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { SelectOption } from '@/components/ui/select';
import {
  APPLICATION_STAGES,
  CANDIDATE_SOURCE_CHANNELS,
} from '@/lib/candidate-options';
import type {
  CandidateFilterPatch,
  CandidatePageFilters,
} from '@/lib/candidate-filters';
import {
  CANDIDATE_NAME_MIN,
  CANDIDATE_PHONE_MIN,
  CANDIDATE_SEARCH_MAX,
} from '@/lib/candidate-search';
import type { CandidateFilterOptions } from '@/lib/schemas/candidate';

/** Shared or stale scoped values must never display a misleading option label. */
function withCurrent(
  options: readonly SelectOption[],
  current: string | undefined,
  unknownLabel: string,
): SelectOption[] {
  return current && !options.some((option) => option.value === current)
    ? [...options, { value: current, label: unknownLabel }]
    : [...options];
}

export function CandidatesFilters({
  filters,
  options,
  canFilterPool,
  canSearchContacts,
  searchText,
  searchTooShort,
  onSearchText,
  onChange,
  reset,
}: {
  filters: CandidatePageFilters;
  options: CandidateFilterOptions | undefined;
  canFilterPool: boolean;
  canSearchContacts: boolean;
  searchText: string;
  searchTooShort: boolean;
  onSearchText: (value: string) => void;
  onChange: (patch: CandidateFilterPatch) => void;
  reset: ReactNode;
}) {
  const t = useTranslations('candidates');
  const all = { value: '', label: t('list.all') };
  const unknown = t('list.unknownOption');

  const stageOptions = [
    all,
    ...APPLICATION_STAGES.map((stage) => ({
      value: stage,
      label: t(`stages.${stage}`),
    })),
  ];
  const sourceOptions = [
    all,
    ...CANDIDATE_SOURCE_CHANNELS.map((channel) => ({
      value: channel,
      label: t(`sources.${channel}`),
    })),
  ];
  const vacancyOptions = withCurrent(
    [
      all,
      ...(options?.vacancies ?? []).map((vacancy) => ({
        value: vacancy.id,
        label: t('list.vacancyOption', {
          number: vacancy.number,
          title: vacancy.title,
        }),
      })),
    ],
    filters.vacancyId,
    unknown,
  );
  const ownerOptions = withCurrent(
    [
      all,
      ...(options?.owners ?? []).map((owner) => ({
        value: owner.id,
        label: owner.isActive
          ? owner.fullName
          : `${owner.fullName} ${t('list.inactive')}`,
      })),
    ],
    filters.ownerId,
    unknown,
  );
  const verticalOptions = withCurrent(
    [
      all,
      ...(options?.verticals ?? []).map((vertical) => ({
        value: vertical.id,
        label: vertical.name,
      })),
    ],
    filters.verticalId,
    unknown,
  );
  const showOwner =
    (options?.owners.length ?? 0) > 1 || Boolean(filters.ownerId);
  const showVertical =
    (options?.verticals.length ?? 0) > 1 || Boolean(filters.verticalId);

  return (
    <FilterBar label={t('list.filtersLabel')} reset={reset}>
      <div className="flex min-w-0 flex-col gap-1">
        <Label htmlFor="candidates-search" className="text-xs">
          {t('list.searchLabel')}
        </Label>
        <div className="relative">
          <Search
            className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
            aria-hidden="true"
          />
          <Input
            id="candidates-search"
            type="search"
            value={searchText}
            maxLength={CANDIDATE_SEARCH_MAX}
            autoComplete="off"
            spellCheck={false}
            placeholder={t(
              canSearchContacts
                ? 'list.searchPlaceholder'
                : 'list.searchPlaceholderName',
            )}
            aria-describedby="candidates-search-hint"
            onChange={(event) => onSearchText(event.target.value)}
            className="pl-9"
          />
        </div>
        <span
          id="candidates-search-hint"
          className={
            searchTooShort ? 'text-muted-foreground text-xs' : 'sr-only'
          }
        >
          {searchTooShort
            ? t('list.searchTooShort')
            : canSearchContacts
              ? t('list.searchHint', {
                  nameMin: CANDIDATE_NAME_MIN,
                  phoneMin: CANDIDATE_PHONE_MIN,
                })
              : t('list.searchHintName', { nameMin: CANDIDATE_NAME_MIN })}
        </span>
      </div>
      <FilterSelectField
        id="candidates-filter-stage"
        label={t('list.filterStage')}
        value={filters.stage ?? ''}
        onChange={(value) =>
          onChange({
            stage: APPLICATION_STAGES.find((stage) => stage === value),
          })
        }
        options={stageOptions}
      />
      <FilterSelectField
        id="candidates-filter-vacancy"
        label={t('list.filterVacancy')}
        value={filters.vacancyId ?? ''}
        onChange={(value) => onChange({ vacancyId: value || undefined })}
        options={vacancyOptions}
      />
      {showOwner && (
        <FilterSelectField
          id="candidates-filter-owner"
          label={t('list.filterOwner')}
          value={filters.ownerId ?? ''}
          onChange={(value) => onChange({ ownerId: value || undefined })}
          options={ownerOptions}
        />
      )}
      {showVertical && (
        <FilterSelectField
          id="candidates-filter-vertical"
          label={t('list.filterVertical')}
          value={filters.verticalId ?? ''}
          onChange={(value) => onChange({ verticalId: value || undefined })}
          options={verticalOptions}
        />
      )}
      <FilterSelectField
        id="candidates-filter-source"
        label={t('list.filterSource')}
        value={filters.source ?? ''}
        onChange={(value) =>
          onChange({
            source: CANDIDATE_SOURCE_CHANNELS.find(
              (channel) => channel === value,
            ),
          })
        }
        options={sourceOptions}
      />
      {canFilterPool && (
        <div className="flex min-h-11 items-center gap-3 md:col-span-2">
          <Checkbox
            id="candidates-filter-pool"
            checked={Boolean(filters.poolOnly)}
            onCheckedChange={(checked) =>
              onChange({ poolOnly: checked ? true : undefined })
            }
          />
          <Label htmlFor="candidates-filter-pool">{t('list.filterPool')}</Label>
        </div>
      )}
    </FilterBar>
  );
}
