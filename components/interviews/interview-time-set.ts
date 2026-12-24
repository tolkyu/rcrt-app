'use client';

import { useTranslations } from 'next-intl';
import { toast } from '@/lib/toast';
import { useInterviewWhen } from './interview-action';

export interface InterviewTime {
  applicationId: string;
  scheduledAt: string;
  durationMinutes: number;
  meetUrl: string;
}

export function useInterviewTimeSet() {
  const t = useTranslations('applications.pipeline');
  const when = useInterviewWhen();
  return (change: 'scheduled' | 'changed', time: InterviewTime) => {
    toast.success(
      change === 'scheduled'
        ? t('status.interviewAt', { at: when(time.scheduledAt) })
        : t('interview.timeChanged'),
    );
  };
}
