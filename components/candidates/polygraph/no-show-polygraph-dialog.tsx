'use client';

import { useTranslations } from 'next-intl';
import { useId, useRef, useState } from 'react';
import { PipelineFormDialog } from '@/components/applications/pipeline-form-dialog';
import { FormField } from '@/components/ui/form-field';
import { Textarea } from '@/components/ui/textarea';
import { POLYGRAPH_NO_SHOW_COMMENT_MAX } from '@/lib/polygraph-options';
import { reasonLength } from '@/lib/reason-length';
import { hasOnlyReasonChars } from '@/lib/reason-text';
import { hasVisibleChar } from '@/lib/visible-text';
import type { PolygraphAccess } from './candidate-polygraph';
import { usePolygraphWrite } from './use-polygraph-write';

export default function NoShowPolygraphDialog({
  candidateId,
  applicationId,
  vacancyId,
  candidateName,
  version,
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
  access: PolygraphAccess;
  refreshing: boolean;
  onClose: () => void;
  onDone: () => void;
  onStale: () => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const t = useTranslations('applications.polygraph');
  const interview = useTranslations('applications.pipeline.interview');
  const close = useTranslations('candidates.close');
  const form = useTranslations('candidates.form.errors');
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const [expectedVersion] = useState(version);
  const [comment, setComment] = useState('');
  const mutation = usePolygraphWrite('no-show', {
    candidateId,
    applicationId,
    vacancyId,
    access,
    onDone,
    onStale,
  });
  const length = reasonLength(comment);
  const blocker = !hasVisibleChar(comment)
    ? close('needComment')
    : !hasOnlyReasonChars(comment)
      ? form('invalidChars')
      : length > POLYGRAPH_NO_SHOW_COMMENT_MAX
        ? close('commentTooLong', { max: POLYGRAPH_NO_SHOW_COMMENT_MAX })
        : null;
  const title = interview('noShowCandidate');
  return (
    <PipelineFormDialog
      title={title}
      description={candidateName}
      consequence={[]}
      confirmLabel={title}
      pending={mutation.pending}
      initialFocus={field}
      error={mutation.failure ? t(mutation.failure) : null}
      confirmBlocked={blocker !== null || refreshing || !access.enabled()}
      blockedReason={blocker}
      onClose={onClose}
      onCloseAutoFocus={onCloseAutoFocus}
      onConfirm={() => void mutation.submit({ expectedVersion, comment })}
    >
      <FormField
        id={id}
        label={close('comment')}
        required
        counter={{
          count: length,
          max: POLYGRAPH_NO_SHOW_COMMENT_MAX,
          warnFrom: Math.ceil(POLYGRAPH_NO_SHOW_COMMENT_MAX * 0.9),
        }}
      >
        {(control) => (
          <Textarea
            {...control}
            ref={field}
            value={comment}
            readOnly={mutation.pending}
            aria-readonly={mutation.pending || undefined}
            className="text-base md:text-sm"
            onChange={(event) => setComment(event.target.value)}
          />
        )}
      </FormField>
    </PipelineFormDialog>
  );
}
