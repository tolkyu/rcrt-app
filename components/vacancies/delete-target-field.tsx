'use client';

import { useTranslations } from 'next-intl';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';
import type { VacancyDeletePreview } from '@/lib/schemas/vacancy-delete';

export function DeleteTargetField({
  id,
  value,
  targets,
  disabled,
  onChange,
}: {
  id: string;
  value: string;
  targets: VacancyDeletePreview['moveTargets'];
  disabled: boolean;
  onChange: (targetVacancyId: string) => void;
}) {
  const t = useTranslations('vacancies.deleteDialog');
  const options = targets.map(({ id: targetId, number, title, teamLead }) => ({
    value: targetId,
    label: teamLead
      ? t('targetOption', { number, title, name: teamLead.fullName })
      : t('targetOptionNoLead', { number, title }),
  }));
  const selected = options.find((option) => option.value === value);
  if (options.length === 0) return null;
  return (
    <FormField id={id} label={t('targetLabel')} required>
      {(control) => (
        <>
          <Select
            {...control}
            value={value}
            disabled={disabled}
            placeholder={t('targetPlaceholder')}
            options={options}
            onValueChange={onChange}
          />
          {selected && (
            <p className="text-muted-foreground-strong text-sm [overflow-wrap:anywhere]">
              {selected.label}
            </p>
          )}
        </>
      )}
    </FormField>
  );
}
