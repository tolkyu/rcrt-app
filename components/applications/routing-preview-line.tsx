'use client';

import { useTranslations } from 'next-intl';
import { Skeleton } from '@/components/ui/skeleton';
import type { RoutingPreview } from '@/lib/schemas/routing-submit';

export function RoutingPreviewLine({
  choice,
}: {
  choice: RoutingPreview['choice'] | undefined;
}) {
  const t = useTranslations('applications.submitPosition');
  const tRouting = useTranslations('applications.routing');
  return (
    <div aria-live="polite" className="min-h-10 text-sm">
      {choice === undefined ? (
        <Skeleton className="h-10 w-full rounded-lg" />
      ) : (
        <p className="[overflow-wrap:anywhere]">
          {choice
            ? t('preview', {
                number: choice.number,
                title: choice.title,
                name: choice.teamLeadName,
              })
            : tRouting('noVacancy')}
        </p>
      )}
    </div>
  );
}
