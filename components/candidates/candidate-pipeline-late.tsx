'use client';

import { UserCheck } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import type { CloseKind } from '@/lib/candidate-close';
import { DATE_ONLY, DAY_MONTH_TIME } from '@/lib/format';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
import { CandidateCloseActions } from './candidate-close-actions';

export default function CandidatePipelineLate({
  application,
  statusId,
  screening,
  blocked,
  menu,
  onClose,
}: {
  application: CandidateCard['applications'][number];
  statusId: string;
  screening: ReactNode;
  blocked: ReactNode;
  menu: ReactNode;
  onClose: (kind: CloseKind) => void;
}) {
  const t = useTranslations('applications.pipeline.status');
  const format = useFormatter();
  const passed = application.stage === 'POLYGRAPH';
  const { canReject, canWithdraw, interviewAt, interview } = application;
  const completedAt = passed ? interview?.completedAt : null;
  const line = passed
    ? [
        t('interviewPassed'),
        completedAt && format.dateTime(new Date(completedAt), DATE_ONLY),
      ]
        .filter(Boolean)
        .join(' · ')
    : interviewAt
      ? t('interviewAt', {
          at: format.dateTime(new Date(interviewAt), DAY_MONTH_TIME),
        })
      : null;
  return (
    <>
      {line && (
        <p
          id={statusId}
          role="status"
          className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-medium"
        >
          {line}
          {passed && interview?.recordedOnBehalf && (
            <span className="bg-info-subtle text-info-text inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium">
              <UserCheck aria-hidden="true" className="size-3.5" />
              {t('onBehalfOfLead')}
            </span>
          )}
        </p>
      )}
      {screening}
      <div className="flex flex-wrap items-center gap-2">
        {blocked}
        <CandidateCloseActions
          canReject={canReject}
          canWithdraw={canWithdraw}
          onSelect={onClose}
        />
        {menu}
      </div>
    </>
  );
}
