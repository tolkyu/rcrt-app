'use client';

import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { PipelineFormDialog } from '@/components/applications/pipeline-form-dialog';
import { POLYGRAPH_NO_SHOW_COMMENT_MAX } from '@/lib/polygraph-options';
import type { PolygraphAccess } from './candidate-polygraph';
import {
  PolygraphCommentField,
  useCommentBlocker,
} from './polygraph-comment-field';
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
  const blocker = useCommentBlocker(
    comment,
    POLYGRAPH_NO_SHOW_COMMENT_MAX,
    true,
  );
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
      <PolygraphCommentField
        ref={field}
        value={comment}
        onChange={setComment}
        max={POLYGRAPH_NO_SHOW_COMMENT_MAX}
        required
        pending={mutation.pending}
      />
    </PipelineFormDialog>
  );
}
