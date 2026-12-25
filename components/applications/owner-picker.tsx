'use client';

import { useQuery } from '@tanstack/react-query';
import { LoaderCircle, UserPlus, Users } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';
import { EmptyState } from '@/components/states/empty-state';
import { SectionError } from '@/components/states/section-error';
import { Button } from '@/components/ui/button';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Skeleton } from '@/components/ui/skeleton';
import { applicationOwnersQuery } from '@/lib/queries/application-owners';
import type { ApplicationOwners } from '@/lib/schemas/application';

export function OwnerPicker({
  candidateId,
  pending,
  locked,
  onPick,
  onBack,
  pickLabel,
  supplied,
}: {
  candidateId: string;
  pickLabel?: string;
  supplied?: ApplicationOwners;
  pending: boolean;
  locked: boolean;
  onPick: (ownerId: string) => void;
  onBack: () => void;
}) {
  const t = useTranslations('applications.owner');
  const heading = useRef<HTMLHeadingElement>(null);
  const owners = useQuery({
    ...applicationOwnersQuery(candidateId),
    enabled: supplied === undefined,
  });
  const data = supplied ?? owners.data;
  useEffect(() => heading.current?.focus(), []);
  const idPrefix = useId();
  const [chosen, setChosen] = useState<string | null>(null);
  const eligible = (id: string | null) =>
    data?.items.some((owner) => owner.id === id) ? id : null;
  const selected = eligible(chosen) ?? eligible(data?.defaultOwnerId ?? null);

  let body;
  if (!data)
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
  else if (data.items.length === 0)
    body = (
      <EmptyState
        icon={Users}
        title={t('empty')}
        description={t('emptyDescription')}
      />
    );
  else
    body = (
      <>
        <RadioGroup
          aria-label={t('listLabel')}
          value={selected ?? ''}
          onValueChange={setChosen}
          disabled={locked}
        >
          {data.items.map((owner) => (
            <RadioGroupItem
              key={owner.id}
              id={`${idPrefix}-${owner.id}`}
              value={owner.id}
              label={owner.fullName}
            />
          ))}
        </RadioGroup>
        <Button
          className="h-11 self-stretch"
          disabled={locked || selected === null}
          onClick={() => {
            if (selected) onPick(selected);
          }}
        >
          {pending ? (
            <LoaderCircle
              aria-hidden="true"
              className="animate-[spin_600ms_linear_infinite]"
            />
          ) : (
            <UserPlus aria-hidden="true" />
          )}
          {pickLabel ?? (pending ? t('picking') : t('pick'))}
        </Button>
      </>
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
