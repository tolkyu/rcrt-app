'use client';

import { useTranslations } from 'next-intl';
import { useId } from 'react';
import { SectionError } from '@/components/states/section-error';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Skeleton } from '@/components/ui/skeleton';
import type { useHrPicker } from './use-hr-picker';

export function HrPicker({
  picker: { people, items, selected, chosen, setChosen, first },
  disabled,
  id: given,
}: {
  picker: ReturnType<typeof useHrPicker>;
  disabled: boolean;
  id?: string;
}) {
  const t = useTranslations('applications.polygraph');
  const generated = useId();
  const id = given ?? generated;
  if (people.isError)
    return (
      <SectionError
        onRetry={() => void people.refetch()}
        retrying={people.isFetching}
        className="py-4"
      />
    );
  if (people.isPending)
    return (
      <div className="flex flex-col gap-2">
        {[0, 1, 2].map((row) => (
          <Skeleton key={row} className="h-11 w-full rounded-lg" />
        ))}
      </div>
    );
  if (items.length === 0)
    return (
      <p role="status" className="text-muted-foreground text-sm">
        {t('noAssignees')}
      </p>
    );
  return (
    <div className="flex flex-col gap-2">
      <p id={id} className="text-sm font-medium">
        {t('assignee')}
      </p>
      <RadioGroup
        aria-labelledby={id}
        value={selected?.id ?? ''}
        onValueChange={setChosen}
        disabled={disabled}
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
  );
}
