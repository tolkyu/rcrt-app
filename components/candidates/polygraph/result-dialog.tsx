'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';
import { PipelineFormDialog } from '@/components/applications/pipeline-form-dialog';
import { FormField } from '@/components/ui/form-field';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { refreshApplicationCaches } from '@/lib/application-refresh';
import {
  POLYGRAPH_OUTCOMES,
  POLYGRAPH_RESULT_COMMENT_MAX,
} from '@/lib/polygraph-options';
import type { Revision } from './attempt-result';
import { OUTCOME_DECISION } from './outcome-decision';
import { PdfField } from './pdf-field';
import {
  PolygraphCommentField,
  useCommentBlocker,
} from './polygraph-comment-field';
import type { PolygraphDialogProps } from './polygraph-dialog-props';
import { usePdfUpload } from './use-pdf-upload';
import { usePolygraphWrite } from './use-polygraph-write';

export default function ResultDialog({
  candidateId,
  applicationId,
  vacancyId,
  candidateName,
  version,
  revision,
  access,
  onPending,
  onClose,
  onDone,
  onStale,
  onCloseAutoFocus,
}: PolygraphDialogProps & { revision?: Revision | undefined }) {
  const t = useTranslations('applications.polygraph');
  const client = useQueryClient();
  const id = useId();
  const uploadButton = useRef<HTMLButtonElement>(null);
  const firstOutcome = useRef<HTMLButtonElement>(null);
  const [expectedVersion] = useState(version);
  const [previous] = useState(revision);
  const [outcome, setOutcome] = useState(previous?.outcome);
  const [comment, setComment] = useState(previous?.comment ?? '');
  const upload = usePdfUpload(
    applicationId,
    access,
    previous ? {} : null,
    () => {
      refreshApplicationCaches(client, candidateId, vacancyId);
      onStale();
    },
  );
  const mutation = usePolygraphWrite<'needFile' | 'notStarted' | 'failed'>(
    'result',
    {
      candidateId,
      applicationId,
      vacancyId,
      access,
      onDone,
      onStale,
      onPending,
      fieldFailures: { FILE_REQUIRED: 'needFile' },
      codeFailures: {
        POLYGRAPH_NOT_STARTED: 'notStarted',
        FILE_NOT_READY: 'failed',
      },
    },
  );
  const uploadedId = upload.uploaded?.fileId;
  useEffect(() => {
    if (uploadedId) firstOutcome.current?.focus();
  }, [uploadedId]);
  const commentBlocker = useCommentBlocker(
    comment,
    POLYGRAPH_RESULT_COMMENT_MAX,
    true,
  );
  const blocker =
    !upload.uploaded || upload.sending || upload.failure
      ? t('needFile')
      : !outcome
        ? t('needOutcome')
        : commentBlocker;
  return (
    <PipelineFormDialog
      title={t('recordResult')}
      description={candidateName}
      consequence={[]}
      confirmLabel={t('saveResult')}
      pending={mutation.pending}
      initialFocus={uploadButton}
      error={mutation.failure ? t(mutation.failure) : null}
      confirmBlocked={blocker !== null || !access.enabled()}
      blockedReason={blocker}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      onConfirm={() => {
        if (!outcome || !upload.uploaded || upload.failure) return;
        void mutation.submit({
          expectedVersion,
          ...(uploadedId ? { fileId: uploadedId } : {}),
          outcome,
          comment,
        });
      }}
    >
      <PdfField
        uploadRef={uploadButton}
        upload={upload}
        disabled={mutation.pending}
      />
      <FormField id={id} label={t('result')} layout="group" required>
        {(control) => (
          <RadioGroup
            {...control}
            value={outcome ?? ''}
            disabled={mutation.pending}
            onValueChange={(value) =>
              setOutcome(POLYGRAPH_OUTCOMES.find((item) => item === value))
            }
          >
            {POLYGRAPH_OUTCOMES.map((item, index) => (
              <RadioGroupItem
                key={item}
                ref={index === 0 ? firstOutcome : undefined}
                id={`${id}-${item}`}
                value={item}
                label={t(`decisions.${OUTCOME_DECISION[item]}`)}
              />
            ))}
          </RadioGroup>
        )}
      </FormField>
      <PolygraphCommentField
        value={comment}
        onChange={setComment}
        max={POLYGRAPH_RESULT_COMMENT_MAX}
        required
        pending={mutation.pending}
      />
    </PipelineFormDialog>
  );
}
