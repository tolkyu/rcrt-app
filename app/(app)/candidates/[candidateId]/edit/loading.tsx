import { getTranslations } from 'next-intl/server';
import { FormSkeleton } from '@/components/ui/form-skeleton';
import { FORM_COLUMN_WIDTH } from '@/components/ui/form-rail';

export default async function EditCandidateLoading() {
  const t = await getTranslations('candidates');
  return (
    <div className={FORM_COLUMN_WIDTH}>
      <FormSkeleton
        title={t('edit.title')}
        back={{ href: '/candidates', label: t('card.back') }}
        fields={[
          'group',
          'input',
          ['input', 'input'],
          'group',
          ['input', 'input'],
          ['input', 'input'],
          'textarea',
          'group',
          ['input', 'input'],
          'input',
          ['input', 'input'],
          'group',
          'richText',
        ]}
        buttons={[
          { message: 'candidates.form.leave', variant: 'outline' },
          { message: 'candidates.edit.submit', variant: 'primary' },
        ]}
      />
    </div>
  );
}
