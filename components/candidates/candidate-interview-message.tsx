'use client';

import { useTranslations } from 'next-intl';
import type { VACANCY_WARNINGS } from '@/lib/application-actions';
import {
  candidateMessage,
  type CandidateMessageInput,
} from '@/lib/candidate-message';
import CandidateReadyMessage from './candidate-ready-message';

export type InterviewMessageProps = CandidateMessageInput & {
  canManageInterview: boolean;
  vacancyWarning?: (typeof VACANCY_WARNINGS)[number];
  telegram?: string | null;
};

export function useInterviewMessage({
  canManageInterview,
  vacancyWarning,
  telegram,
  ...input
}: InterviewMessageProps) {
  const t = useTranslations('applications.pipeline.message');
  if (!canManageInterview || vacancyWarning === 'CANCELLED') return null;
  const text = candidateMessage(t, input, new Date());
  return text ? { title: t('title'), text, telegram } : null;
}

export default function CandidateInterviewMessage(
  props: InterviewMessageProps,
) {
  const message = useInterviewMessage(props);
  return message && <CandidateReadyMessage {...message} />;
}
