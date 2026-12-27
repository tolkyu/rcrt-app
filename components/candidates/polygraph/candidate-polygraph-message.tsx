'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import {
  polygraphMessage,
  type PolygraphMessageInput,
} from '@/lib/candidate-message';
import CandidateReadyMessage from '../candidate-ready-message';
import { MessageToggle } from '../candidate-screening-message';

export default function CandidatePolygraphMessage({
  message,
  telegram,
  hideTitle = false,
}: {
  message: PolygraphMessageInput;
  telegram?: string | null | undefined;
  hideTitle?: boolean;
}) {
  const t = useTranslations('applications.pipeline.message');
  const cancellation = useTranslations('applications.pipeline.cancellation');
  const [open, setOpen] = useState(false);
  const text = polygraphMessage(t, message, new Date());
  if (!text) return null;
  if (message.kind === 'CANCELLED')
    return (
      <CandidateReadyMessage
        title={cancellation('title')}
        text={text}
        telegram={telegram ?? null}
        hideTitle={hideTitle}
      />
    );
  return (
    <div className="flex flex-wrap items-start gap-2">
      <MessageToggle
        message={{ title: t('title'), text, telegram: telegram ?? null }}
        open={open}
        onToggle={() => setOpen((value) => !value)}
      />
    </div>
  );
}
