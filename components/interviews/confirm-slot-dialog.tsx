'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import {
  isMeetUrl,
  MeetLinkField,
} from '@/components/applications/meet-link-field';
import type { PipelineDialogProps } from '@/components/applications/pipeline-dialog-types';
import { PipelineError } from '@/components/applications/pipeline-error';
import { PipelineFormDialog } from '@/components/applications/pipeline-form-dialog';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { SLOT_AT, useInterviewAction } from './interview-action';
import { useInterviewTimeSet } from './interview-time-set';

export default function ConfirmSlotDialog({
  kind,
  ...props
}: PipelineDialogProps & { kind: 'confirmTime' | 'acceptCounter' }) {
  const { candidate, application, onClose, onCloseAutoFocus, onDone } = props;
  const t = useTranslations('applications.pipeline');
  const format = useFormatter();
  const listId = useId();
  const meetId = useId();
  const request = application.interview?.reschedule;
  const slots =
    (kind === 'confirmTime' ? request?.slots : request?.counterSlots) ?? [];
  const storedLink = application.interview?.meetUrl ?? '';
  const [chosen, setChosen] = useState<string | null>(null);
  const [meetUrl, setMeetUrl] = useState(storedLink);
  const [now, setNow] = useState(() => Date.now());
  const timeSet = useInterviewTimeSet();
  const { pending, failure, submit } = useInterviewAction(kind, props, () => {
    onDone();
    if (index === null) return;
    timeSet('changed', {
      applicationId: application.id,
      scheduledAt: slots[index]!,
      durationMinutes: application.interview!.durationMinutes,
      meetUrl: meetUrl.trim(),
    });
  });
  const past = (iso: string) => Date.parse(iso) <= now;
  const index = chosen === null ? null : Number(chosen);
  const allPast = slots.length > 0 && slots.every(past);
  const linkChanged = meetUrl.trim() !== storedLink && meetUrl.trim() !== '';
  const blocker = allPast
    ? t('error.timeInPast')
    : index === null || past(slots[index]!)
      ? t('slots.needTime')
      : linkChanged && !isMeetUrl(meetUrl)
        ? t('meet.invalid')
        : null;
  return (
    <PipelineFormDialog
      title={t('interview.confirmTime')}
      description={candidate.fullName}
      consequence={[]}
      confirmLabel={t('interview.confirmTime')}
      pending={pending}
      error={failure ? <PipelineError failure={failure} /> : null}
      confirmBlocked={blocker !== null}
      blockedReason={blocker}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      onConfirm={() => {
        const at = Date.now();
        setNow(at);
        if (index === null || Date.parse(slots[index]!) <= at) return;
        submit({
          expectedVersion: application.version,
          slotIndex: index,
          ...(kind === 'confirmTime' && linkChanged
            ? { meetUrl: meetUrl.trim() }
            : {}),
        });
      }}
    >
      {request?.comment && (
        <p className="text-sm break-words whitespace-pre-line">
          <span className="text-muted-foreground block text-xs">
            {t('decline.comment')}
          </span>
          {request.comment}
        </p>
      )}
      <RadioGroup
        aria-label={t('interview.confirmTime')}
        value={chosen ?? ''}
        onValueChange={setChosen}
        disabled={pending}
        className="gap-1"
      >
        {slots.map((slot, position) => (
          <RadioGroupItem
            key={slot}
            id={`${listId}-${position}`}
            value={String(position)}
            disabled={past(slot)}
            label={
              <span className="flex min-h-12 flex-col justify-center">
                <span>{format.dateTime(new Date(slot), SLOT_AT)}</span>
                {past(slot) && (
                  <span className="text-muted-foreground text-xs">
                    {t('error.timeInPast')}
                  </span>
                )}
              </span>
            }
          />
        ))}
      </RadioGroup>
      {kind === 'confirmTime' && (
        <MeetLinkField
          id={meetId}
          label={t('start.meetUrl')}
          value={meetUrl}
          readOnly={pending}
          onChange={setMeetUrl}
        />
      )}
    </PipelineFormDialog>
  );
}
