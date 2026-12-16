'use client';

import { useQuery } from '@tanstack/react-query';
import { UserCheck, Users } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';
import { EmptyState } from '@/components/states/empty-state';
import { SectionError } from '@/components/states/section-error';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { applicationOwnersQuery } from '@/lib/queries/application-owners';

export function OwnerPicker({
  candidateId,
  pendingOwnerId,
  locked,
  onPick,
  onBack,
}: {
  candidateId: string;
  pendingOwnerId: string | null;
  locked: boolean;
  onPick: (ownerId: string) => void;
  onBack: () => void;
}) {
  const t = useTranslations('applications.owner');
  const heading = useRef<HTMLHeadingElement>(null);
  const owners = useQuery(applicationOwnersQuery(candidateId));
  useEffect(() => heading.current?.focus(), []);

  let body;
  if (!owners.data)
    body = owners.isError ? (
      <SectionError
        onRetry={() => void owners.refetch()}
        retrying={owners.isFetching}
      />
    ) : (
      <div role="status" className="flex flex-col gap-2">
        <span className="sr-only">{t('loading')}</span>
        <Skeleton className="h-15 w-full rounded-lg" />
        <Skeleton className="h-15 w-full rounded-lg" />
      </div>
    );
  else if (owners.data.items.length === 0)
    body = (
      <EmptyState
        icon={Users}
        title={t('empty')}
        description={t('emptyDescription')}
      />
    );
  else
    body = (
      <ul aria-label={t('listLabel')} className="flex flex-col">
        {owners.data.items.map((owner) => (
          <li
            key={owner.id}
            className="border-border flex items-center gap-3 border-b py-2 last:border-b-0"
          >
            <span className="min-w-0 flex-1 truncate text-sm font-medium">
              {owner.fullName}
            </span>
            <Button
              variant="outline"
              className="h-11 shrink-0"
              disabled={locked}
              aria-label={t('pickLabel', { name: owner.fullName })}
              onClick={() => onPick(owner.id)}
            >
              <UserCheck aria-hidden="true" />
              {pendingOwnerId === owner.id ? t('picking') : t('pick')}
            </Button>
          </li>
        ))}
      </ul>
    );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h3
          ref={heading}
          tabIndex={-1}
          className="text-sm font-semibold outline-none"
        >
          {t('title')}
        </h3>
        <p className="text-muted-foreground text-sm">{t('description')}</p>
      </div>
      {body}
      <Button
        variant="ghost"
        className="h-11 self-start"
        disabled={locked}
        onClick={onBack}
      >
        {t('back')}
      </Button>
    </div>
  );
}
