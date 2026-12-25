'use client';

import { useTranslations } from 'next-intl';
import { useId, type ReactNode } from 'react';
import { CommentThread } from './candidate-comment-thread';
import type { useCandidateCardAccess } from './use-candidate-card-access';
import { useCommentEditor } from './use-comment-editor';
import { useSendComment } from './use-send-comment';

type Access = Pick<
  ReturnType<typeof useCandidateCardAccess>,
  'state' | 'enabled'
>;

export default function CandidateComments({
  candidateId,
  applicationId,
  canWrite,
  access,
}: {
  candidateId: string;
  applicationId: string | undefined;
  canWrite: boolean;
  access: Access;
}) {
  const t = useTranslations('candidates.comments');
  const headingId = useId();
  const sending = useSendComment(candidateId, access.enabled);
  const editor = useCommentEditor(candidateId, access.enabled);
  if (access.state.kind === 'unavailable') return null;
  const frame = (children: ReactNode) => (
    <section aria-labelledby={headingId} className="min-w-0 space-y-3">
      <h2 id={headingId} className="text-foreground text-lg font-semibold">
        {t('title')}
      </h2>
      {children}
    </section>
  );
  if (!applicationId)
    return frame(<p className="text-muted-foreground text-sm">{t('pool')}</p>);
  return (
    <CommentThread
      key={applicationId}
      candidateId={candidateId}
      applicationId={applicationId}
      canWrite={canWrite}
      access={access}
      entry={sending.entry(applicationId)}
      onChange={(draft, picks) => sending.change(applicationId, draft, picks)}
      onSend={() => sending.send(applicationId)}
      onLost={() => {
        sending.clear(applicationId);
        editor.clear(applicationId);
      }}
      editor={editor}
      frame={frame}
    />
  );
}
