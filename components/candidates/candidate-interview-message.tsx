'use client';

import { useTranslations } from 'next-intl';
import {
  candidateMessage,
  type CandidateMessageInput,
} from '@/lib/candidate-message';
import CandidateReadyMessage from './candidate-ready-message';

export default function CandidateInterviewMessage({
  canManageInterview,
  telegram,
  ...input
}: CandidateMessageInput & {
  canManageInterview: boolean;
  telegram?: string | null;
}) {
  const t = useTranslations('applications.pipeline.message');
  if (!canManageInterview) return null;
  const text = candidateMessage(t, input, new Date());
  if (!text) return null;
  return (
    <CandidateReadyMessage title={t('title')} text={text} telegram={telegram} />
  );
}
