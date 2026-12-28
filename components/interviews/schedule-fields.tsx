'use client';

import { useTranslations } from 'next-intl';
import type { Ref } from 'react';
import { MeetLinkField } from '@/components/applications/meet-link-field';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';

export function ScheduleFields({
  teamLeadName,
  time,
  duration,
  meet,
  readOnly,
}: {
  teamLeadName: string | null | undefined;
  time: {
    id: string;
    ref?: Ref<HTMLInputElement>;
    value: string;
    error: string | undefined;
    onChange: (value: string) => void;
  };
  duration: {
    id: string;
    value: string;
    invalid: boolean;
    onChange: (value: string) => void;
  };
  meet: {
    id: string;
    value: string;
    onBlur: () => void;
    onChange: (value: string) => void;
  };
  readOnly: boolean;
}) {
  const t = useTranslations('applications.pipeline');
  return (
    <>
      {teamLeadName && (
        <p className="text-sm">
          <span className="text-muted-foreground-strong">
            {t('schedule.teamLead')}
          </span>{' '}
          <span className="font-medium">{teamLeadName}</span>
        </p>
      )}
      <FormField
        id={time.id}
        label={t('schedule.scheduledAt')}
        required
        hint={t('start.scheduledHint')}
        error={time.error}
      >
        {(control) => (
          <Input
            {...control}
            ref={time.ref}
            type="datetime-local"
            value={time.value}
            readOnly={readOnly}
            aria-readonly={readOnly || undefined}
            className="text-base md:text-sm"
            onChange={(event) => time.onChange(event.target.value)}
          />
        )}
      </FormField>
      <FormField
        id={duration.id}
        label={t('schedule.duration')}
        required
        error={duration.invalid ? t('schedule.durationInvalid') : undefined}
      >
        {(control) => (
          <Input
            {...control}
            inputMode="numeric"
            autoComplete="off"
            value={duration.value}
            readOnly={readOnly}
            aria-readonly={readOnly || undefined}
            className="text-base md:text-sm"
            onChange={(event) => duration.onChange(event.target.value)}
          />
        )}
      </FormField>
      <div onBlur={meet.onBlur}>
        <MeetLinkField
          id={meet.id}
          label={t('start.meetUrl')}
          required
          value={meet.value}
          readOnly={readOnly}
          onChange={meet.onChange}
        />
      </div>
    </>
  );
}
