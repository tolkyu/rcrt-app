'use client';

import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import type { PipelineDialogProps } from '@/components/applications/pipeline-dialog-types';
import { PipelineError } from '@/components/applications/pipeline-error';
import { PipelineFormDialog } from '@/components/applications/pipeline-form-dialog';
import { useReasonChars } from '@/components/ui/use-reason-chars';
import { kyivInputToIso } from '@/lib/kyiv-datetime';
import { takeRefused } from '@/lib/reason-refusals';
import { toast } from '@/lib/toast';
import { useDraft, useInterviewAction } from './interview-action';
import { emptySlot, SlotFields, slotErrors, type Slot } from './slot-fields';
import { InterviewTextField } from './text-field';

const COMMENT_MAX = 500;

export function ProposeTimeDialog({
  kind,
  title,
  ...props
}: PipelineDialogProps & {
  kind: 'requestTime' | 'counterTime';
  title: string;
}) {
  const { candidate, application, onClose, onCloseAutoFocus, onDone } = props;
  const t = useTranslations('applications.pipeline');
  const slotsId = useId();
  const commentId = useId();
  const [slots, setSlots] = useState<readonly Slot[]>(() => [emptySlot()]);
  const [now, setNow] = useState(() => Date.now());
  const comment = useDraft(application.id, kind);
  const [refused, setRefused] = useState<string | null>(null);
  const [charsRef, chars] = useReasonChars(comment.text.trim(), refused);
  const { pending, failure, submit } = useInterviewAction(
    kind,
    props,
    () => {
      onDone();
      toast.success(
        t(
          kind === 'requestTime'
            ? 'interview.requested'
            : 'interview.countered',
        ),
      );
    },
    comment.clear,
    (texts) => takeRefused(texts.comment, setRefused),
  );
  const errors = slotErrors(slots, now);
  const wrong = slots.findIndex((_, index) => errors[index] !== null);
  const shown = slots.findIndex(
    (slot, index) =>
      errors[index] !== null && (errors[index] !== 'empty' || slot.left),
  );
  const length = comment.text.trim().length;
  const blocker =
    wrong >= 0 && shown < 0
      ? t('slots.needTime')
      : length === 0
        ? t('decline.needComment')
        : length > COMMENT_MAX
          ? t('decline.commentTooLong', { max: COMMENT_MAX })
          : null;
  return (
    <PipelineFormDialog
      title={title}
      description={candidate.fullName}
      consequence={[t('interview.requestConsequence')]}
      confirmLabel={title}
      pending={pending}
      error={failure ? <PipelineError failure={failure} /> : null}
      confirmBlocked={!chars.invalid && (blocker !== null || wrong >= 0)}
      blockedReason={chars.invalid ? null : blocker}
      blockedBy={
        shown >= 0 ? `${slotsId}-${slots[shown]!.key}-error` : undefined
      }
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      onConfirm={() => {
        if (chars.focusIfInvalid()) return;
        const at = Date.now();
        setNow(at);
        if (slotErrors(slots, at).some((error) => error !== null)) return;
        submit({
          expectedVersion: application.version,
          slots: slots.map(({ value }) => ({
            startsAt: kyivInputToIso(value)!,
          })),
          comment: comment.text.trim(),
        });
      }}
    >
      <SlotFields
        id={slotsId}
        slots={slots}
        now={now}
        readOnly={pending}
        onChange={(next) => {
          setNow(Date.now());
          setSlots(next);
        }}
      />
      <InterviewTextField
        id={commentId}
        label={t('decline.comment')}
        value={comment.text}
        max={COMMENT_MAX}
        error={
          length > COMMENT_MAX
            ? t('decline.commentTooLong', { max: COMMENT_MAX })
            : null
        }
        readOnly={pending}
        charsError={chars.error}
        inputRef={charsRef}
        onChange={comment.setText}
      />
    </PipelineFormDialog>
  );
}
