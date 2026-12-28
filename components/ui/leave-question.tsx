'use client';

import { useTranslations } from 'next-intl';
import { lazy, Suspense, useEffect, useRef } from 'react';
import { LoadBoundary } from './load-boundary';

const ConfirmDialog = lazy(() =>
  import('./confirm-dialog').then((module) => ({
    default: module.ConfirmDialog,
  })),
);

function NativeLeaveQuestion({
  question,
  onAnswer,
}: {
  question: string;
  onAnswer: (leave: boolean) => void;
}) {
  const answered = useRef(false);
  useEffect(() => {
    if (answered.current) return;
    answered.current = true;
    onAnswer(window.confirm(question));
  }, [question, onAnswer]);
  return null;
}

export function LeaveQuestion({
  onStay,
  onLeave,
}: {
  onStay: () => void;
  onLeave: () => void;
}) {
  const t = useTranslations('common');
  return (
    <LoadBoundary
      fallback={
        <NativeLeaveQuestion
          question={t('leaveTitle')}
          onAnswer={(leave) => (leave ? onLeave() : onStay())}
        />
      }
    >
      <Suspense fallback={null}>
        <ConfirmDialog
          open
          onOpenChange={(open) => {
            if (!open) onStay();
          }}
          tone="destructive"
          title={t('leaveTitle')}
          description={t('leaveDescription')}
          confirmLabel={t('leaveConfirm')}
          cancelLabel={t('leaveStay')}
          onConfirm={onLeave}
        />
      </Suspense>
    </LoadBoundary>
  );
}
