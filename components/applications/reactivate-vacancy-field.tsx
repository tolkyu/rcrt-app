'use client';

import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { Combobox } from '@/components/ui/combobox';
import { filterOptions } from '@/components/ui/combobox-shared';
import { FormField } from '@/components/ui/form-field';
import { vacancyPickerQuery } from '@/lib/queries/vacancy-picker';
import { classifyVacancyPickerSearch } from './use-vacancy-picker-search';

export function ReactivateVacancyField({
  fieldId,
  verticalId,
  vacancyId,
  readOnly,
  onValueChange,
}: {
  fieldId: string;
  verticalId: string;
  vacancyId: string;
  readOnly: boolean;
  onValueChange: (vacancyId: string) => void;
}) {
  const t = useTranslations('applications.reactivate');
  const tAdd = useTranslations('applications.add');
  const queryClient = useQueryClient();
  const { hasNextPage } = useInfiniteQuery(
    vacancyPickerQuery(verticalId, null),
  );
  const search = async (query: string) => {
    const state = classifyVacancyPickerSearch(query);
    const data = await queryClient.fetchInfiniteQuery({
      ...vacancyPickerQuery(
        verticalId,
        state.kind === 'READY' ? state.q : null,
      ),
      staleTime: 0,
    });
    const options = data.pages
      .flatMap((page) => page.items)
      .map((vacancy) => ({
        value: vacancy.id,
        label: `${vacancy.number} · ${vacancy.title}`,
        ...(vacancy.teamLead
          ? {
              description: tAdd('teamLead', {
                name: vacancy.teamLead.fullName,
              }),
            }
          : {}),
      }));
    return state.kind === 'TOO_SHORT' ? filterOptions(options, query) : options;
  };
  return (
    <FormField
      id={fieldId}
      label={t('vacancy')}
      required
      hint={hasNextPage ? t('moreVacancies') : undefined}
    >
      {(control) => (
        <Combobox
          {...control}
          value={vacancyId}
          onSearch={search}
          emptyText={hasNextPage ? t('moreVacancies') : tAdd('empty')}
          readOnly={readOnly}
          onValueChange={onValueChange}
        />
      )}
    </FormField>
  );
}
