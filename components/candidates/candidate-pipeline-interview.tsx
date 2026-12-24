'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import type { InterviewKind } from '@/lib/application-pipeline';
import type { CandidateCard } from '@/lib/schemas/candidate-card';
import { cn } from '@/lib/utils';

type Application = CandidateCard['applications'][number];

const BUTTONS = [
  ['notPass', 'TL_INTERVIEW_REJECT', 'destructive-soft'],
  ['pass', 'TL_INTERVIEW_PASS', 'default'],
  ['counterTime', 'COUNTER_PROPOSE', 'outline'],
  ['requestTime', 'REQUEST_RESCHEDULE', 'outline'],
] as const;

export const hasInterviewButtons = (application: Application) =>
  BUTTONS.some(([, code]) =>
    application.actions.some((item) => item.action === code),
  );

export function InterviewButtons({
  application,
  className,
  onOpen,
}: {
  application: Application;
  className?: string | undefined;
  onOpen: (kind: InterviewKind) => void;
}) {
  const t = useTranslations('applications.pipeline.interview');
  return BUTTONS.filter(([, code]) =>
    application.actions.some((item) => item.action === code),
  ).map(([kind, , variant]) => (
    <Button
      key={kind}
      data-card-action={kind}
      type="button"
      variant={variant}
      className={cn('h-11', className)}
      onClick={() => onOpen(kind)}
    >
      {t(kind)}
    </Button>
  ));
}
