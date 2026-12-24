'use client';

import { useTranslations } from 'next-intl';
import { useId, useRef, useState } from 'react';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { kyivInputToIso, nextFullHourInput } from '@/lib/kyiv-datetime';
import { startScreeningSchema } from '@/lib/schemas/application';
import { toast } from '@/lib/toast';
import { isMeetUrl, MeetLinkField } from './meet-link-field';
import { PipelineError } from './pipeline-error';
import { PipelineFormDialog } from './pipeline-form-dialog';
import type { PipelineDialogProps } from './pipeline-dialog-types';
import { usePipelineAction } from './use-pipeline-action';

const scheduledAtRule = startScreeningSchema.shape.scheduledAt;

export default function StartScreeningDialog({
  candidate,
  application,
  capture,
  retire,
  onClose,
  onCloseAutoFocus,
  onDone,
}: PipelineDialogProps) {
  const t = useTranslations('applications.pipeline.start');
  const tMeet = useTranslations('applications.pipeline.meet');
  const tError = useTranslations('applications.pipeline.error');
  const timeId = useId();
  const meetId = useId();
  const timeRef = useRef<HTMLInputElement>(null);
  const [scheduled, setScheduled] = useState(() =>
    nextFullHourInput(new Date()),
  );
  const [openedAt] = useState(() => Date.now());
  const [meetUrl, setMeetUrl] = useState('');
  const { pending, failure, submit } = usePipelineAction({
    kind: 'start',
    candidateId: candidate.id,
    applicationId: application.id,
    vacancyId: application.vacancy.id,
    capture,
    retire,
    onDone: () => {
      onDone();
      toast.success(t('done'));
    },
  });
  const iso = kyivInputToIso(scheduled);
  const timeValid = iso !== null && scheduledAtRule.safeParse(iso).success;
  const meetFilled = meetUrl.trim() !== '';
  const skipped = iso === null && scheduled !== '';
  const blocker = skipped
    ? null
    : !timeValid
      ? t('needTime')
      : meetFilled && !isMeetUrl(meetUrl)
        ? tMeet('invalid')
        : null;
  return (
    <PipelineFormDialog
      title={t('title')}
      description={candidate.fullName}
      consequence={[t('consequenceStage'), t('consequenceHistory')]}
      confirmLabel={t('confirm')}
      initialFocus={timeRef}
      pending={pending}
      error={failure ? <PipelineError failure={failure} /> : null}
      confirmBlocked={skipped || blocker !== null}
      blockedReason={blocker}
      blockedBy={skipped ? `${timeId}-error` : undefined}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      onConfirm={() => {
        if (!timeValid || iso === null) return;
        submit({
          expectedVersion: application.version,
          scheduledAt: iso,
          ...(meetFilled ? { meetUrl: meetUrl.trim() } : {}),
        });
      }}
    >
      <FormField
        id={timeId}
        label={t('scheduledAt')}
        required
        error={skipped ? tError('timeSkipped') : undefined}
        hint={
          iso !== null && Date.parse(iso) < openedAt
            ? t('pastHint')
            : t('scheduledHint')
        }
      >
        {(control) => (
          <Input
            {...control}
            ref={timeRef}
            type="datetime-local"
            value={scheduled}
            readOnly={pending}
            aria-readonly={pending || undefined}
            className="text-base md:text-sm"
            onChange={(event) => setScheduled(event.target.value)}
          />
        )}
      </FormField>
      <MeetLinkField
        id={meetId}
        label={t('meetUrl')}
        hint={t('meetHint')}
        value={meetUrl}
        readOnly={pending}
        onChange={setMeetUrl}
      />
    </PipelineFormDialog>
  );
}
