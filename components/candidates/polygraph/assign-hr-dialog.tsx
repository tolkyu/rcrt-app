'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';
import { PipelineFormDialog } from '@/components/applications/pipeline-form-dialog';
import { SectionError } from '@/components/states/section-error';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Skeleton } from '@/components/ui/skeleton';
import { candidatePolygraphAssigneesQuery } from '@/lib/queries/candidate-polygraph';
import type { PolygraphAccess } from './candidate-polygraph';
import { useTakePolygraph } from './use-take-polygraph';

export default function AssignHrDialog({
  candidateId,
  applicationId,
  vacancyId,
  candidateName,
  version,
  hrUserId,
  access,
  refreshing,
  onClose,
  onDone,
  onStale,
  onCloseAutoFocus,
}: {
  candidateId: string;
  applicationId: string;
  vacancyId: string;
  candidateName: string;
  version: number;
  hrUserId: string | null;
  access: PolygraphAccess;
  refreshing: boolean;
  onClose: () => void;
  onDone: () => void;
  onStale: () => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const t = useTranslations('applications.polygraph');
  const id = useId();
  const first = useRef<HTMLButtonElement | null>(null);
  const [chosen, setChosen] = useState(hrUserId ?? '');
  const [expectedVersion] = useState(version);
  const people = useQuery({
    ...candidatePolygraphAssigneesQuery(candidateId, applicationId),
    enabled: access.enabled,
  });
  const mutation = useTakePolygraph(
    candidateId,
    applicationId,
    vacancyId,
    access,
    onDone,
    onStale,
  );
  const items = people.isError ? [] : (people.data?.items ?? []);
  const selected = items.find(({ id }) => id === chosen);
  const ready = items.length > 0;
  useEffect(() => {
    if (ready) first.current?.focus();
  }, [ready]);
  return (
    <PipelineFormDialog
      title={t('assign')}
      description={candidateName}
      consequence={[]}
      confirmLabel={t('assign')}
      pending={mutation.pending}
      error={mutation.failure ? t(mutation.failure) : null}
      confirmBlocked={
        !selected ||
        chosen === hrUserId ||
        people.isFetching ||
        refreshing ||
        !access.enabled()
      }
      blockedReason={null}
      blockedBy={id}
      initialFocus={first}
      onConfirm={() => {
        if (selected && !people.isFetching && !refreshing)
          void mutation.submit(expectedVersion, selected.id);
      }}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      {people.isError ? (
        <SectionError
          onRetry={() => void people.refetch()}
          retrying={people.isFetching}
          className="py-4"
        />
      ) : people.isPending ? (
        <div className="flex flex-col gap-2">
          {[0, 1, 2].map((row) => (
            <Skeleton key={row} className="h-11 w-full rounded-lg" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <p role="status" className="text-muted-foreground text-sm">
          {t('noAssignees')}
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          <p id={id} className="text-sm font-medium">
            {t('assignee')}
          </p>
          <RadioGroup
            aria-labelledby={id}
            value={selected?.id ?? ''}
            onValueChange={setChosen}
            disabled={mutation.pending}
          >
            {items.map((person, index) => (
              <RadioGroupItem
                key={person.id}
                ref={
                  person.id === chosen || (!selected && index === 0)
                    ? first
                    : undefined
                }
                id={`${id}-${person.id}`}
                value={person.id}
                label={
                  <span className="[overflow-wrap:anywhere]">
                    {person.fullName}
                  </span>
                }
              />
            ))}
          </RadioGroup>
        </div>
      )}
    </PipelineFormDialog>
  );
}
