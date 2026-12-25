'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';
import { OwnerPicker } from '@/components/applications/owner-picker';
import { PipelineFormDialog } from '@/components/applications/pipeline-form-dialog';
import { SectionError } from '@/components/states/section-error';
import { Badge } from '@/components/ui/badge';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api-client';
import { routingOptionsQuery } from '@/lib/queries/routing-options';
import { formatBoardVacancyNumber } from '@/lib/vacancy-number';
import { RouteNextError } from './route-next-error';
import { useRouteNext, type RouteNextTarget } from './use-route-next';

export default function RouteNextDialog({
  candidateName,
  onClose,
  onCloseAutoFocus,
  ...target
}: RouteNextTarget & {
  candidateName: string;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const t = useTranslations('applications');
  const titleId = useId();
  const firstRef = useRef<HTMLElement | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [choosingOwner, setChoosingOwner] = useState(false);
  const options = useQuery(routingOptionsQuery(target.applicationId));
  const { pending, error, submit } = useRouteNext(target);
  const gone =
    options.error instanceof ApiError && options.error.status === 409
      ? options.error
      : null;
  const data = gone ? undefined : options.data;
  const items = data?.items.filter(({ skip }) => skip === null) ?? [];
  const selected = items.find(({ vacancyId }) => vacancyId === chosen);
  const ownerNeeded = data?.owner?.defaultOwnerId === null;

  if (choosingOwner && (gone || (data && !selected))) setChoosingOwner(false);

  const ready = items.length > 0;
  useEffect(() => {
    if (ready && !choosingOwner) firstRef.current?.focus();
  }, [ready, choosingOwner]);

  const confirm = (ownerId?: string) => {
    if (!data || !selected) return;
    submit({
      expectedVersion: data.version,
      vacancyId: selected.vacancyId,
      ...(ownerId ? { ownerId } : {}),
    });
  };

  let body;
  if (gone) body = null;
  else if (!data)
    body = options.isError ? (
      <SectionError
        onRetry={() => void options.refetch()}
        retrying={options.isFetching}
        className="py-4"
      />
    ) : (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-14 w-full rounded-lg" />
        <Skeleton className="h-14 w-full rounded-lg" />
        <Skeleton className="h-14 w-full rounded-lg" />
      </div>
    );
  else if (items.length === 0)
    body = <p className="text-sm">{t('routing.noVacancy')}</p>;
  else
    body = (
      <RadioGroup
        aria-labelledby={titleId}
        value={selected?.vacancyId ?? ''}
        onValueChange={setChosen}
        disabled={pending}
      >
        {items.map((item, index) => (
          <RadioGroupItem
            key={item.vacancyId}
            ref={
              index === 0
                ? (node) => {
                    firstRef.current = node;
                  }
                : undefined
            }
            id={`${titleId}-${item.vacancyId}`}
            value={item.vacancyId}
            label={
              <span className="flex min-h-14 min-w-0 flex-col justify-center gap-1 py-1 break-words">
                <span className="flex flex-wrap items-center gap-2">
                  {item.teamLeadName}
                  <Badge size="sm">
                    {item.priority === null
                      ? t('pipeline.offer.noPriority')
                      : t('pipeline.offer.priority', {
                          priority: item.priority,
                        })}
                  </Badge>
                </span>
                <span className="text-muted-foreground text-xs">
                  {[
                    formatBoardVacancyNumber(String(item.publicNo)),
                    item.title,
                  ].join(' · ')}
                </span>
              </span>
            }
          />
        ))}
      </RadioGroup>
    );

  return (
    <PipelineFormDialog
      title={<span id={titleId}>{t('pipeline.offer.choose')}</span>}
      description={candidateName}
      consequence={[]}
      confirmLabel={t('pipeline.offer.send')}
      pending={pending}
      error={
        gone || error !== null ? <RouteNextError error={gone ?? error} /> : null
      }
      confirmBlocked={!selected}
      blockedReason={null}
      blockedBy={gone ? undefined : titleId}
      initialFocus={firstRef}
      onConfirm={() => {
        if (ownerNeeded) setChoosingOwner(true);
        else confirm();
      }}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      takeover={
        choosingOwner && data?.owner ? (
          <>
            {error !== null && (
              <p role="alert" className="text-error-text text-sm">
                <RouteNextError error={error} />
              </p>
            )}
            <OwnerPicker
              candidateId={target.candidateId}
              supplied={data.owner}
              pickLabel={t('pipeline.offer.send')}
              pending={pending}
              locked={pending}
              onPick={confirm}
              onBack={() => setChoosingOwner(false)}
            />
          </>
        ) : null
      }
    >
      {body}
    </PipelineFormDialog>
  );
}
