'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import {
  polygraphMessage,
  type PolygraphMessageInput,
} from '@/lib/candidate-message';
import { MessageToggle } from '../candidate-screening-message';

export default function CandidatePolygraphMessage({
  message,
  telegram,
}: {
  message: PolygraphMessageInput;
  telegram?: string | null | undefined;
}) {
  const t = useTranslations('applications.pipeline.message');
  const [open, setOpen] = useState(false);
  const text = polygraphMessage(t, message, new Date());
  if (!text) return null;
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
