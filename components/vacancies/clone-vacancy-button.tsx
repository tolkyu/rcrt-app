'use client';

import { Copy } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { useCloneVacancy } from './use-clone-vacancy';

export default function CloneVacancyButton({
  vacancy,
}: {
  vacancy: { id: string; number: string };
}) {
  const t = useTranslations('vacancies.clone');
  const { pending, clone } = useCloneVacancy(vacancy);
  return (
    <Button
      size="sm"
      variant="outline"
      className="h-11 max-md:min-w-0 max-md:flex-1 md:w-36"
      aria-disabled={pending}
      aria-busy={pending || undefined}
      onClick={clone}
    >
      {pending ? (
        <span
          aria-hidden="true"
          className="border-border border-t-primary size-4 animate-spin rounded-full border-2 motion-reduce:animate-none"
        />
      ) : (
        <Copy aria-hidden="true" />
      )}
      {pending ? t('pending') : t('action')}
    </Button>
  );
}
