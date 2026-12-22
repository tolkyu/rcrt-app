'use client';

import { useTranslations } from 'next-intl';
import { useId, useRef, useState, type Ref } from 'react';
import { FormField } from '@/components/ui/form-field';
import { Textarea } from '@/components/ui/textarea';
import {
  APPLICATION_SCREENING_TEXT_MAX,
  APPLICATION_TL_SUMMARY_MAX,
} from '@/lib/schemas/application';
import { reasonLength } from '@/lib/reason-length';
import { toast } from '@/lib/toast';
import { hasVisibleChar } from '@/lib/visible-text';
import { isMeetUrl, MeetLinkField } from './meet-link-field';
import { PipelineError } from './pipeline-error';
import { PipelineFormDialog } from './pipeline-form-dialog';
import type { PipelineDialogProps } from './pipeline-dialog-types';
import { usePipelineAction } from './use-pipeline-action';

function TextField({
  id,
  label,
  value,
  max,
  hint,
  pending,
  inputRef,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  max: number;
  hint: string;
  pending: boolean;
  inputRef?: Ref<HTMLTextAreaElement>;
  onChange: (value: string) => void;
}) {
  const length = reasonLength(value);
  return (
    <FormField
      id={id}
      label={label}
      required
      hint={hint}
      counter={{ count: length, max, warnFrom: Math.ceil(max * 0.9) }}
    >
      {(control) => (
        <Textarea
          {...control}
          ref={inputRef}
          value={value}
          readOnly={pending}
          aria-readonly={pending || undefined}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </FormField>
  );
}

export default function SubmitToTeamLeadDialog({
  candidate,
  application,
  capture,
  retire,
  onClose,
  onCloseAutoFocus,
  onDone,
}: PipelineDialogProps) {
  const t = useTranslations('applications.pipeline.submit');
  const tMeet = useTranslations('applications.pipeline.meet');
  const meetId = useId();
  const meetRef = useRef<HTMLInputElement>(null);
  const notesRef = useRef<HTMLTextAreaElement>(null);
  const notesId = useId();
  const summaryId = useId();
  const [meetUrl, setMeetUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [summary, setSummary] = useState('');
  const { pending, failure, submit } = usePipelineAction({
    kind: 'submit',
    candidateId: candidate.id,
    applicationId: application.id,
    vacancyId: application.vacancy.id,
    capture,
    retire,
    onDone: () => {
      onDone();
      toast.success(t('done'), {
        description: t('doneDescription', { name: candidate.fullName }),
      });
    },
  });
  const meetFilled = meetUrl.trim() !== '';
  const meetNeeded = !application.meetLinkStored && !meetFilled;
  const meetInvalid = meetFilled && !isMeetUrl(meetUrl);
  const notesOver = reasonLength(notes) > APPLICATION_SCREENING_TEXT_MAX;
  const summaryOver = reasonLength(summary) > APPLICATION_TL_SUMMARY_MAX;
  const blocker = meetNeeded
    ? t('meetRequired')
    : meetInvalid
      ? tMeet('invalid')
      : !hasVisibleChar(notes)
        ? t('needNotes')
        : notesOver
          ? t('tooLong', { max: APPLICATION_SCREENING_TEXT_MAX })
          : !hasVisibleChar(summary)
            ? t('needSummary')
            : summaryOver
              ? t('tooLong', { max: APPLICATION_TL_SUMMARY_MAX })
              : null;
  const meetFirst = !application.meetLinkStored && !meetFilled;
  return (
    <PipelineFormDialog
      title={t('title')}
      description={candidate.fullName}
      consequence={[t('consequenceStage'), t('consequenceRemind')]}
      confirmLabel={t('confirm')}
      initialFocus={meetFirst ? meetRef : notesRef}
      pending={pending}
      error={
        failure && failure !== 'meetRequired' ? (
          <PipelineError failure={failure} />
        ) : null
      }
      confirmBlocked={blocker !== null}
      blockedReason={blocker}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      onConfirm={() => {
        if (blocker !== null) return;
        submit({
          expectedVersion: application.version,
          ...(meetFilled ? { meetUrl: meetUrl.trim() } : {}),
          screeningNotes: notes.trim(),
          tlSummary: summary.trim(),
        });
      }}
    >
      {application.teamLeadName && (
        <p className="text-sm">
          <span className="text-muted-foreground-strong">{t('teamLead')}</span>{' '}
          <span className="font-medium">{application.teamLeadName}</span>
        </p>
      )}
      <MeetLinkField
        id={meetId}
        label={t('meetUrl')}
        required={!application.meetLinkStored}
        hint={application.meetLinkStored ? t('meetStored') : undefined}
        value={meetUrl}
        readOnly={pending}
        inputRef={meetRef}
        serverError={failure === 'meetRequired' ? t('meetRequired') : null}
        onChange={setMeetUrl}
      />
      <TextField
        id={notesId}
        label={t('notes')}
        value={notes}
        max={APPLICATION_SCREENING_TEXT_MAX}
        hint={t('visibility')}
        pending={pending}
        inputRef={notesRef}
        onChange={setNotes}
      />
      <TextField
        id={summaryId}
        label={t('summary')}
        value={summary}
        max={APPLICATION_TL_SUMMARY_MAX}
        hint={t('visibility')}
        pending={pending}
        onChange={setSummary}
      />
    </PipelineFormDialog>
  );
}
