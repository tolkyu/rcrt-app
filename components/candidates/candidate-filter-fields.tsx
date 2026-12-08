'use client';

import { useTranslations } from 'next-intl';
import { FilterSelectField } from '@/components/ui/filter-select-field';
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
import type { CandidateFilterOptions } from '@/lib/schemas/candidate';
import { cn } from '@/lib/utils';

function withCurrent(
  options: readonly SelectOption[],
  current: string | undefined,
  unknownLabel: string,
): SelectOption[] {
  return current && !options.some((option) => option.value === current)
    ? [...options, { value: current, label: unknownLabel }]
    : [...options];
}

export interface CandidateFilterLayout {
  readonly owner: boolean;
  readonly vertical: boolean;
}

export const candidateFilterLayout = (
  options: CandidateFilterOptions,
): CandidateFilterLayout => ({
  owner: options.owners.length > 1,
  vertical: options.verticals.length > 1,
});

export function CandidateFilterFields({
  idPrefix,
  filters,
  options,
  layout,
  canFilterPool,
  onChange,
  fieldClassName,
  poolClassName,
}: {
  idPrefix: string;
  filters: CandidatePageFilters;
  options: CandidateFilterOptions | undefined;
  layout: CandidateFilterLayout;
  canFilterPool: boolean;
  onChange: (patch: CandidateFilterPatch) => void;
  fieldClassName?: string;
  poolClassName?: string;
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
  const showOwner = layout.owner || Boolean(filters.ownerId);
  const showVertical = layout.vertical || Boolean(filters.verticalId);
  return (
    <>
      <FilterSelectField
        id={`${idPrefix}-stage`}
        label={t('list.filterStage')}
        className={fieldClassName}
        value={filters.stage ?? ''}
        onChange={(value) =>
          onChange({
            stage: APPLICATION_STAGES.find((stage) => stage === value),
          })
        }
        options={stageOptions}
      />
      <FilterSelectField
        id={`${idPrefix}-vacancy`}
        label={t('list.filterVacancy')}
        className={fieldClassName}
        value={filters.vacancyId ?? ''}
        onChange={(value) => onChange({ vacancyId: value || undefined })}
        options={vacancyOptions}
      />
      {showOwner && (
        <FilterSelectField
          id={`${idPrefix}-owner`}
          label={t('list.filterOwner')}
          className={fieldClassName}
          value={filters.ownerId ?? ''}
          onChange={(value) => onChange({ ownerId: value || undefined })}
          options={ownerOptions}
        />
      )}
      {showVertical && (
        <FilterSelectField
          id={`${idPrefix}-vertical`}
          label={t('list.filterVertical')}
          className={fieldClassName}
          value={filters.verticalId ?? ''}
          onChange={(value) => onChange({ verticalId: value || undefined })}
          options={verticalOptions}
        />
      )}
      <FilterSelectField
        id={`${idPrefix}-source`}
        label={t('list.filterSource')}
        className={fieldClassName}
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
        <div className={cn('flex items-center gap-2', poolClassName)}>
          <input
            id={`${idPrefix}-pool`}
            type="checkbox"
            checked={Boolean(filters.poolOnly)}
            onChange={(event) =>
              onChange({ poolOnly: event.target.checked ? true : undefined })
            }
            className="accent-primary size-5 shrink-0 md:size-4"
          />
          <Label htmlFor={`${idPrefix}-pool`} className="text-sm">
            {t('list.filterPool')}
          </Label>
        </div>
      )}
    </>
  );
}
