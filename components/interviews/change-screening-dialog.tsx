'use client';

import { useTranslations } from 'next-intl';
import { useId, useRef, useState } from 'react';
import {
  isMeetUrl,
  MeetLinkField,
} from '@/components/applications/meet-link-field';
import type { PipelineDialogProps } from '@/components/applications/pipeline-dialog-types';
import { PipelineError } from '@/components/applications/pipeline-error';
import { PipelineFormDialog } from '@/components/applications/pipeline-form-dialog';
import { usePipelineAction } from '@/components/applications/use-pipeline-action';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { kyivInputToIso, toKyivInput } from '@/lib/kyiv-datetime';

export default function ChangeScreeningDialog(props: PipelineDialogProps) {
  const { candidate, application, onClose, onCloseAutoFocus, onDone } = props;
  const t = useTranslations('applications.pipeline');
  const timeId = useId();
  const meetId = useId();
  const timeRef = useRef<HTMLInputElement>(null);
  const [initial] = useState(() =>
    application.screeningAt
      ? toKyivInput(new Date(application.screeningAt))
      : '',
  );
  const [openedAt] = useState(() => Date.now());
  const [scheduled, setScheduled] = useState(initial);
  const [meetUrl, setMeetUrl] = useState('');
  const [linkLeft, setLinkLeft] = useState(false);
  const { pending, failure, submit } = usePipelineAction({
    kind: 'changeScreening',
    candidateId: candidate.id,
    applicationId: application.id,
    vacancyId: application.vacancy.id,
    capture: props.capture,
    retire: props.retire,
    onDone: (result) => {
      onDone();
      props.onMessage?.(timeChanged ? 'moved' : 'link', result.version);
    },
  });
  const iso = kyivInputToIso(scheduled);
  const skipped = iso === null && scheduled !== '';
  const meetFilled = meetUrl.trim() !== '';
  const meetInvalid = meetFilled && !isMeetUrl(meetUrl);
  const timeChanged = iso !== null && scheduled !== initial;
  const linkShown = linkLeft && meetInvalid;
  const blocker = skipped
    ? null
    : scheduled === ''
      ? t('start.needTime')
      : meetInvalid
        ? linkShown
          ? null
          : t('meet.invalid')
        : !timeChanged && !meetFilled
          ? t('interview.unchangedScreening')
          : null;
  return (
    <PipelineFormDialog
      title={t('interview.changeScreening')}
      description={candidate.fullName}
      consequence={[]}
      confirmLabel={t('interview.changeScreening')}
      initialFocus={timeRef}
      pending={pending}
      error={failure ? <PipelineError failure={failure} /> : null}
      confirmBlocked={skipped || linkShown || blocker !== null}
      blockedReason={blocker}
      blockedBy={
        skipped ? `${timeId}-error` : linkShown ? `${meetId}-error` : undefined
      }
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      onConfirm={() =>
        submit({
          expectedVersion: application.version,
          ...(timeChanged ? { scheduledAt: iso } : {}),
          ...(meetFilled ? { meetUrl: meetUrl.trim() } : {}),
        })
      }
    >
      <FormField
        id={timeId}
        label={t('start.scheduledAt')}
        required
        error={skipped ? t('error.timeSkipped') : undefined}
        hint={
          iso !== null && Date.parse(iso) < openedAt
            ? t('start.pastHint')
            : t('start.scheduledHint')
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
      <div onBlur={() => setLinkLeft(true)}>
        <MeetLinkField
          id={meetId}
          label={t('start.meetUrl')}
          value={meetUrl}
          readOnly={pending}
          onChange={setMeetUrl}
        />
      </div>
    </PipelineFormDialog>
  );
}
