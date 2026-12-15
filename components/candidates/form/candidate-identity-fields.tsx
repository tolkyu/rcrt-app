'use client';

import { useTranslations } from 'next-intl';
import { Controller, useWatch } from 'react-hook-form';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';
import { candidateFieldId } from '@/lib/candidate-form';
import type { SourcerOption } from '@/server/services/candidate-form';
import { useCandidateFieldError } from './candidate-form-fields';
import type { CandidateFormHandle } from './use-candidate-form';

export function CandidateIdentityFields({
  handle,
  verticals,
  sourcers,
  pending,
}: {
  handle: CandidateFormHandle;
  verticals: readonly { id: string; name: string }[];
  sourcers: Readonly<Record<string, readonly SourcerOption[]>> | null;
  pending: boolean;
}) {
  const t = useTranslations('candidates.form');
  const errorText = useCandidateFieldError();
  const {
    control,
    setValue,
    formState: { errors },
  } = handle.form;
  const verticalId = useWatch({ control, name: 'verticalId' });
  return (
    <div className="grid items-start gap-6 md:grid-cols-2">
      <FormField
        id={candidateFieldId('verticalId')}
        label={t('vertical')}
        required
        hint={verticals.length === 1 ? t('verticalSingle') : undefined}
        error={errorText(errors.verticalId?.message)}
      >
        {(field) => (
          <Controller
            control={control}
            name="verticalId"
            render={({ field: { value, onChange, onBlur } }) => (
              <Select
                {...field}
                value={value}
                onValueChange={(next) => {
                  onChange(next);
                  setValue('sourcerId', '');
                }}
                onBlur={onBlur}
                disabled={pending || verticals.length === 1}
                placeholder={t('verticalPlaceholder')}
                options={verticals.map(({ id, name }) => ({
                  value: id,
                  label: name,
                }))}
              />
            )}
          />
        )}
      </FormField>
      {sourcers && (
        <FormField
          id={candidateFieldId('sourcerId')}
          label={t('sourcer')}
          required
          hint={verticalId === '' ? t('sourcerNeedsVertical') : undefined}
          error={errorText(errors.sourcerId?.message)}
        >
          {(field) => (
            <Controller
              control={control}
              name="sourcerId"
              render={({ field: { value, onChange, onBlur } }) => (
                <Select
                  {...field}
                  value={value}
                  onValueChange={onChange}
                  onBlur={onBlur}
                  disabled={pending || verticalId === ''}
                  placeholder={t('sourcerPlaceholder')}
                  options={(sourcers[verticalId] ?? []).map(
                    ({ id, fullName }) => ({ value: id, label: fullName }),
                  )}
                />
              )}
            />
          )}
        </FormField>
      )}
    </div>
  );
}
