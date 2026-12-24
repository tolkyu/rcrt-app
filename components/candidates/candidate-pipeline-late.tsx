'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useId, type ReactNode } from 'react';
import type { CloseKind } from '@/lib/candidate-close';
import { DATE_ONLY, DAY_MONTH_TIME } from '@/lib/format';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
import { CandidateCloseActions } from './candidate-close-actions';

export default function CandidatePipelineLate({
  application,
  screening,
  blocked,
  menu,
  onClose,
}: {
  application: CandidateCard['applications'][number];
  screening: ReactNode;
  blocked: ReactNode;
  menu: ReactNode;
  onClose: (kind: CloseKind) => void;
}) {
  const t = useTranslations('applications.pipeline.status');
  const format = useFormatter();
  const statusId = useId();
  const passed = application.stage === 'POLYGRAPH';
  const { canReject, canWithdraw, interviewAt, stageEnteredAt } = application;
  const line = passed
    ? [
        t('interviewPassed'),
        format.dateTime(new Date(stageEnteredAt), DATE_ONLY),
      ].join(' · ')
    : interviewAt
      ? t('interviewAt', {
          at: format.dateTime(new Date(interviewAt), DAY_MONTH_TIME),
        })
      : null;
  if (!line && !screening && !blocked && !menu && !canReject && !canWithdraw)
    return null;
  return (
    <div
      role="group"
      data-pipeline-status=""
      tabIndex={-1}
      aria-labelledby={line ? statusId : undefined}
      className="border-border bg-surface focus-visible:ring-ring flex flex-col gap-3 rounded-xl border p-4 outline-none focus-visible:ring-2"
    >
      {line && (
        <p id={statusId} role="status" className="text-sm font-medium">
          {line}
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
    </div>
  );
}
