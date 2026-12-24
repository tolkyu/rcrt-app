'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useReducer } from 'react';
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

const MAX_TIMER_MS = 2_147_483_647;

function useRenderAt(instant: string) {
  const [, rerender] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      const left = Date.parse(instant) - Date.now();
      if (!(left > 0)) return;
      timer = setTimeout(
        () => {
          rerender();
          arm();
        },
        Math.min(left, MAX_TIMER_MS),
      );
    };
    arm();
    return () => clearTimeout(timer);
  }, [instant]);
}

export function useInterviewMessage({
  canManageInterview,
  vacancyWarning,
  telegram,
  ...input
}: InterviewMessageProps) {
  const t = useTranslations('applications.pipeline.message');
  useRenderAt(input.startsAt);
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
