'use client';

import { useQuery } from '@tanstack/react-query';
import { UserPlus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { lazy, useState } from 'react';
import { Button } from '@/components/ui/button';
import { vacancyDetailQuery } from '@/lib/queries/vacancy-detail';
import { LazyDialog } from './lazy-dialog';

const VacancyPoolDialog = lazy(() => import('./vacancy-pool-dialog'));

export function VacancyPoolAction({ id }: { id: string }) {
  const t = useTranslations('vacancies.actions');
  const { data } = useQuery(vacancyDetailQuery(id));
  const [open, setOpen] = useState(false);
  if (!data?.canProposeFromPool) return null;
  const close = () => setOpen(false);
  return (
    <>
      <Button variant="outline" className="h-11" onClick={() => setOpen(true)}>
        <UserPlus aria-hidden="true" />
        {t('proposeFromPool')}
      </Button>
      <LazyDialog open={open} onFailed={close}>
        <VacancyPoolDialog
          vacancy={data}
          onClose={close}
          onCloseAutoFocus={() => undefined}
        />
      </LazyDialog>
    </>
  );
}
