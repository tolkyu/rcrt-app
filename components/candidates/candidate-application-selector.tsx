'use client';

import { useId } from 'react';
import { useTranslations } from 'next-intl';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import {
  MAX_SELECTABLE_APPLICATIONS,
  selectApplication,
} from '@/lib/candidate-card-view';
import type { CandidateCard } from '@/lib/schemas/candidate-card';

export function CandidateApplicationSelector({
  applications,
  requested,
  onSelect,
}: {
  applications: CandidateCard['applications'];
  requested?: string | readonly string[] | null;
  onSelect: (applicationId: string) => void;
}) {
  const t = useTranslations('candidates');
  const id = useId();
  const visible = applications.slice(0, MAX_SELECTABLE_APPLICATIONS);
  const selected = selectApplication(visible, requested);
  if (visible.length < 2 || !selected) return null;
  return (
    <div className="flex w-full min-w-0 flex-col gap-1.5 sm:max-w-md">
      <Label htmlFor={id}>{t('card.application')}</Label>
      <NativeSelect
        id={id}
        refocus={false}
        value={selected.id}
        onValueChange={onSelect}
        options={visible.map((application) => ({
          value: application.id,
          label: t('card.applicationWithStage', {
            number: application.vacancy.number,
            title: application.vacancy.title,
            stage: application.passedOn
              ? t('card.passedOn')
              : t(`stages.${application.stage}`),
          }),
        }))}
      />
    </div>
  );
}
