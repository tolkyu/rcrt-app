'use client';

import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { PipelineFormDialog } from '@/components/applications/pipeline-form-dialog';
import {
  POLYGRAPH_RETURN_COMMENT_MAX,
  POLYGRAPH_REVIEW_COMMENT_MAX,
  type POLYGRAPH_OUTCOMES,
} from '@/lib/polygraph-options';
import { hasVisibleChar } from '@/lib/visible-text';
import { OUTCOME_DECISION } from './outcome-decision';
import {
  PolygraphCommentField,
  useCommentBlocker,
} from './polygraph-comment-field';
import type { PolygraphDialogProps } from './polygraph-dialog-props';
import { usePolygraphWrite } from './use-polygraph-write';

export type ReviewKind = 'CONFIRM' | 'NOT_CONFIRM' | 'RETURN';

const KINDS = {
  CONFIRM: {
    command: 'review',
    title: 'confirm',
    tone: 'neutral',
    max: POLYGRAPH_REVIEW_COMMENT_MAX,
    required: false,
    decision: 'CONFIRM',
  },
  NOT_CONFIRM: {
    command: 'review',
    title: 'notConfirm',
    tone: 'destructive',
    max: POLYGRAPH_REVIEW_COMMENT_MAX,
    required: true,
    decision: 'NOT_CONFIRM',
  },
  RETURN: {
    command: 'return',
    title: 'return',
    tone: 'neutral',
    max: POLYGRAPH_RETURN_COMMENT_MAX,
    required: true,
    decision: null,
  },
} as const;

export default function ReviewDialog({
  kind,
  outcome,
  candidateId,
  applicationId,
  vacancyId,
  candidateName,
  version,
  access,
  onPending,
  onClose,
  onDone,
  onStale,
  onCloseAutoFocus,
}: PolygraphDialogProps & {
  kind: ReviewKind;
  outcome: (typeof POLYGRAPH_OUTCOMES)[number] | undefined;
}) {
  const t = useTranslations('applications.polygraph');
  const pipelineError = useTranslations('applications.pipeline.error');
  const settings = KINDS[kind];
  const field = useRef<HTMLTextAreaElement>(null);
  const [expectedVersion] = useState(version);
  const [reviewed] = useState(outcome);
  const [comment, setComment] = useState('');
  const mutation = usePolygraphWrite<'onHold' | 'notOpen'>(settings.command, {
    candidateId,
    applicationId,
    vacancyId,
    access,
    onDone,
    onStale,
    onPending,
    codeFailures: {
      VACANCY_ON_HOLD: 'onHold',
      VACANCY_NOT_OPEN: 'notOpen',
    },
  });
  const blocker = useCommentBlocker(comment, settings.max, settings.required);
  const consequence =
    kind === 'RETURN'
      ? []
      : kind === 'NOT_CONFIRM'
        ? [t('confirmFail')]
        : reviewed
          ? [
              t('resultLine', {
                result: t(`decisions.${OUTCOME_DECISION[reviewed]}`),
              }),
              t(reviewed === 'PASS' ? 'confirmPass' : 'confirmFail'),
            ]
          : [];
  const failure =
    mutation.failure === 'onHold' || mutation.failure === 'notOpen'
      ? pipelineError(mutation.failure)
      : mutation.failure && t(mutation.failure);
  return (
    <PipelineFormDialog
      title={t(settings.title)}
      description={candidateName}
      consequence={consequence}
      tone={settings.tone}
      confirmLabel={t(settings.title)}
      pending={mutation.pending}
      initialFocus={field}
      error={failure}
      confirmBlocked={blocker !== null || !access.enabled()}
      blockedReason={blocker}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      onConfirm={() =>
        void mutation.submit({
          expectedVersion,
          ...(settings.decision ? { decision: settings.decision } : {}),
          ...(settings.required || hasVisibleChar(comment) ? { comment } : {}),
        })
      }
    >
      <PolygraphCommentField
        ref={field}
        value={comment}
        onChange={setComment}
        max={settings.max}
        required={settings.required}
        pending={mutation.pending}
      />
    </PipelineFormDialog>
  );
}
