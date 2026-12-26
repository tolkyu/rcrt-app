'use client';

import { useTranslations } from 'next-intl';
import { useMemo } from 'react';
import { SectionError } from '@/components/states/section-error';
import { Combobox } from '@/components/ui/combobox';
import { FormField } from '@/components/ui/form-field';
import { RoutingPreviewLine } from './routing-preview-line';
import type { usePositionRouting } from './use-position-routing';

export function PositionRoutingFields({
  fieldId,
  previewId,
  positionId,
  routing: { positions, preview, taken, choice },
  readOnly,
  onValueChange,
}: {
  fieldId: string;
  previewId: string;
  positionId: string;
  routing: ReturnType<typeof usePositionRouting>;
  readOnly: boolean;
  onValueChange: (positionId: string) => void;
}) {
  const t = useTranslations('applications.submitPosition');
  const options = useMemo(
    () =>
      (positions.data?.items ?? []).map((item) => ({
        value: item.id,
        label: item.name,
      })),
    [positions.data],
  );
  return (
    <>
      <FormField id={fieldId} label={t('position')} required>
        {(control) => (
          <Combobox
            {...control}
            value={positionId}
            options={options}
            readOnly={readOnly}
            onValueChange={onValueChange}
          />
        )}
      </FormField>
      {positions.isError && (
        <SectionError
          onRetry={() => void positions.refetch()}
          retrying={positions.isFetching}
        />
      )}
      <div id={previewId}>
        {positionId &&
          (taken ? (
            <p role="status" className="text-sm">
              {t('inGroup')}
            </p>
          ) : preview.isError ? (
            <SectionError
              onRetry={() => void preview.refetch()}
              retrying={preview.isFetching}
            />
          ) : (
            <RoutingPreviewLine choice={choice} />
          ))}
      </div>
    </>
  );
}
